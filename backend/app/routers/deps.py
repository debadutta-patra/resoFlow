"""Shared FastAPI dependencies for ownership and per-user path authorization."""

from __future__ import annotations

import os
import uuid
from typing import Iterable, List, Optional, Union

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .. import database, models, security
from ..features import is_multi_user_path_scoping
from ..services.path_auth import (
    AuthorizedPath,
    PathAuthContext,
    PathAuthError,
    PathCapability,
    assert_tree_confined,
    authorize_existing_path,
    authorize_path,
    build_path_auth_context,
)


def raise_for_path_error(exc: PathAuthError) -> None:
    """Translate a domain PathAuthError into a neutral FastAPI HTTPException."""
    raise HTTPException(status_code=exc.status_code, detail=exc.user_message)


def get_path_auth_context(
    request: Request,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
) -> PathAuthContext:
    """Build a fresh, stateless PathAuthContext for this HTTP request."""
    corr_id = request.headers.get("x-request-id") or uuid.uuid4().hex
    return build_path_auth_context(db, current_user, correlation_id=corr_id)


def bind_auth_context(obj, ctx: PathAuthContext):
    """Attach the request-scoped PathAuthContext to ORM objects for safe property serialization."""
    if obj is None:
        return obj
    if isinstance(obj, models.Project):
        setattr(obj, "_path_auth_ctx", ctx)
        for s in obj.__dict__.get("spectra") or ():
            setattr(s, "_path_auth_ctx", ctx)
        for a in obj.__dict__.get("analyses") or ():
            setattr(a, "_path_auth_ctx", ctx)
    elif isinstance(obj, models.Spectrum):
        setattr(obj, "_path_auth_ctx", ctx)
        if obj.__dict__.get("project") is not None:
            setattr(obj.project, "_path_auth_ctx", ctx)
    elif isinstance(obj, models.Analysis):
        setattr(obj, "_path_auth_ctx", ctx)
        if obj.__dict__.get("project") is not None:
            setattr(obj.project, "_path_auth_ctx", ctx)
        for s in obj.__dict__.get("spectra") or ():
            setattr(s, "_path_auth_ctx", ctx)
    return obj


def authorize_or_http(
    ctx: PathAuthContext,
    raw_path: Union[str, "os.PathLike[str]"],
    capability: PathCapability,
    *,
    require_project_root: bool = False,
    must_exist: bool = False,
    base_dir: Optional[str] = None,
    db: Optional[Session] = None,
) -> AuthorizedPath:
    """Authorize a path operation, raising a neutral HTTPException on failure."""
    try:
        return authorize_path(
            ctx,
            raw_path,
            capability,
            require_project_root=require_project_root,
            must_exist=must_exist,
            base_dir=base_dir,
            db=db,
        )
    except PathAuthError as exc:
        raise_for_path_error(exc)


def authorize_existing_or_http(
    ctx: PathAuthContext,
    raw_path: Optional[str],
    capability: PathCapability,
    *,
    base_dir: Optional[str] = None,
    db: Optional[Session] = None,
) -> Optional[AuthorizedPath]:
    """Resolve and authorize an existing path, raising a neutral HTTPException on denial."""
    try:
        return authorize_existing_path(
            ctx,
            raw_path,
            capability,
            base_dir=base_dir,
            db=db,
        )
    except PathAuthError as exc:
        raise_for_path_error(exc)


def require_project_dir(
    project: models.Project,
    ctx: PathAuthContext,
    capability: PathCapability,
    *,
    db: Optional[Session] = None,
    must_exist: bool = False,
) -> AuthorizedPath:
    """Verify the current user holds ``capability`` on ``project.local_directory_path``."""
    if not project.local_directory_path:
        raise HTTPException(status_code=400, detail="Project has no local directory configured")
    return authorize_or_http(
        ctx,
        project.local_directory_path,
        capability,
        must_exist=must_exist,
        db=db,
    )


def authorized_run_dir(
    analysis: models.Analysis,
    folder: str,
    capability: PathCapability = PathCapability.READ,
    *,
    create: bool = False,
    db: Optional[Session] = None,
) -> str:
    """``<project>/<folder>/<analysis_uuid>``, authorized and free of symlinks leading outside."""
    project = analysis.project
    run_dir = os.path.join(project.local_directory_path or "", folder, analysis.analysis_uuid)
    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        project_dir = require_project_dir(project, ctx, capability, db=db)
        authorized = authorize_or_http(ctx, run_dir, capability, db=db)
        if ctx.is_multi_user:
            run_dir = authorized.str_path
            if os.path.isdir(run_dir):
                assert_tree_confined(run_dir, project_dir.canonical_path)
    if create:
        os.makedirs(run_dir, exist_ok=True)
    return run_dir


def get_project_spectra_or_400(
    db: Session,
    project_id: int,
    spectrum_ids: Iterable[int],
) -> List[models.Spectrum]:
    """Fetch spectra strictly scoped to ``project_id``; reject foreign or missing IDs."""
    requested = list(dict.fromkeys(int(sid) for sid in spectrum_ids))
    if not requested:
        return []
    spectra = (
        db.query(models.Spectrum)
        .filter(
            models.Spectrum.project_id == project_id,
            models.Spectrum.id.in_(requested),
        )
        .all()
    )
    if len(spectra) != len(requested):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One or more requested spectra do not belong to this project",
        )
    return spectra


def get_project(
    project_uuid: str,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
) -> models.Project:
    """Dependency to fetch a project and verify ownership.

    In multi-user mode, superusers have NO dataplane bypass: only the project
    owner may access project resources.
    """
    project = db.query(models.Project).filter(models.Project.project_uuid == project_uuid).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if is_multi_user_path_scoping():
        if project.user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Not enough permissions")
    else:
        if project.user_id != current_user.id and not current_user.is_superuser:
            raise HTTPException(status_code=403, detail="Not enough permissions")
    ctx = build_path_auth_context(db, current_user)
    bind_auth_context(project, ctx)
    return project


def get_spectrum(
    project_uuid: str,
    spectrum_uuid: str,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
) -> models.Spectrum:
    """Dependency to fetch a spectrum within a project and verify permissions."""
    project = get_project(project_uuid, current_user, db)

    spectrum = db.query(models.Spectrum).filter(
        models.Spectrum.spectrum_uuid == spectrum_uuid,
        models.Spectrum.project_id == project.id,
    ).first()

    if not spectrum:
        raise HTTPException(status_code=404, detail="Spectrum not found in this project")
    ctx = getattr(project, "_path_auth_ctx", None) or build_path_auth_context(db, current_user)
    bind_auth_context(spectrum, ctx)
    return spectrum


def get_analysis(
    project_uuid: str,
    analysis_uuid: str,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
) -> models.Analysis:
    """Dependency to fetch an analysis within a project and verify permissions."""
    project = get_project(project_uuid, current_user, db)

    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid,
        models.Analysis.project_id == project.id,
    ).first()

    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found in this project")
    ctx = getattr(project, "_path_auth_ctx", None) or build_path_auth_context(db, current_user)
    bind_auth_context(analysis, ctx)
    return analysis


def get_processing_run(
    run_uuid: str,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
) -> models.ProcessingRun:
    """Fetch a processing run of a project the caller owns."""
    run = (
        db.query(models.ProcessingRun)
        .filter(
            models.ProcessingRun.run_uuid == run_uuid,
            models.ProcessingRun.project_id == project.id,
        )
        .first()
    )
    if run is None:
        raise HTTPException(status_code=404, detail="Processing run not found")
    return run
