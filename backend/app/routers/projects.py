from fastapi import APIRouter, Depends, HTTPException, status, Query, Body
from sqlalchemy.orm import Session
import json
import logging
import os
import uuid
import re

logger = logging.getLogger(__name__)
from typing import List
from .. import models, schemas, database, security
from ..services.json_sync import sync_project_to_json, load_project_from_json
from ..services.project_settings import (
    ProjectSettings,
    ProjectSettingsUpdate,
    UserPreferences,
    UserPreferencesUpdate,
    load_project_settings,
    load_user_preferences,
    merge_project_settings,
    merge_user_preferences,
)
from ..services.path_auth import (
    PathAuthContext,
    PathAuthError,
    PathCapability,
    authorize_path,
    build_path_auth_context,
    safe_mkdir,
)
from ..services.path_utils import to_container_path, resolve_existing_path
from ..services.cleanup import delete_directory_safely, cleanup_spectrum_files
from .deps import (
    authorize_existing_or_http,
    authorize_or_http,
    bind_auth_context,
    get_project,
    get_spectrum,
    raise_for_path_error,
    require_project_dir,
)
from ..services.spectrum import plotting
from ..services.fitting.io import BrukerUC

router = APIRouter(prefix="/api/projects", tags=["projects"])
users_router = APIRouter(prefix="/api/users", tags=["users"])

def extract_b0(file_path: str):
    """Extract B0 (magnetic field) from FT2 or Bruker file using nmrglue."""
    if not file_path or not os.path.exists(file_path):
        return None
    try:
        import nmrglue as ng
        if os.path.isdir(file_path):
            # Potential Bruker pdata directory
            # Try to read pdata, then get SFO1 from acqus
            dic, _ = ng.bruker.read_pdata(file_path)
            b0 = dic.get('acqus', {}).get('SFO1')
            if b0 is not None:
                return float(b0)
        else:
            dic, _ = ng.pipe.read(file_path)
            # FDF2OBS is the usual location for spectrometer frequency (B0 in MHz)
            b0 = dic.get('FDF2OBS')
            if b0 is not None:
                return float(b0)
    except Exception as e:
        print(f"Error extracting B0 from {file_path}: {e}")
    return None

# Removed local estimate_noise_mad in favor of plotting.estimate_noise_mad

SPECTRUM_READ_PATH_FIELDS = (
    "file_path",
    "peaklist_path",
    "list_path",
    "vclist_path",
    "vdlist_path",
    "f3list_path",
    "results_json_path",
    "peaktable_json_path",
)


def _authorize_spectrum_path_fields(
    ctx: PathAuthContext,
    data: dict,
    *,
    base_dir: str | None = None,
    db: Session | None = None,
) -> None:
    """Validate and canonicalize all spectrum path fields against the user's grants."""
    for field in SPECTRUM_READ_PATH_FIELDS:
        if field not in data:
            continue
        raw = data[field]
        if raw is None or not str(raw).strip():
            continue
        auth = authorize_or_http(
            ctx,
            str(raw),
            PathCapability.READ,
            base_dir=base_dir,
            db=db,
        )
        data[field] = auth.str_path


@router.get("", response_model=List[schemas.Project])
def list_projects(current_user: models.User = Depends(security.get_current_user), db: Session = Depends(database.get_db)):
    ctx = build_path_auth_context(db, current_user)
    projects = db.query(models.Project).filter(models.Project.user_id == current_user.id).all()
    for proj in projects:
        bind_auth_context(proj, ctx)
    return projects

@router.post("", response_model=schemas.Project)
def create_project(project: schemas.ProjectCreate, current_user: models.User = Depends(security.get_current_user), db: Session = Depends(database.get_db)):
    ctx = build_path_auth_context(db, current_user)
    base_auth = authorize_or_http(
        ctx,
        project.local_directory_path,
        PathCapability.CREATE,
        require_project_root=True,
        must_exist=True,
        db=db,
    )
    authorize_or_http(
        ctx,
        base_auth.str_path,
        PathCapability.WRITE,
        require_project_root=True,
        db=db,
    )
    container_base_dir = base_auth.str_path
    if not os.path.isdir(container_base_dir):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Directory not found on host machine"
        )

    # Sanitize project name for folder name
    sanitized_name = re.sub(r'[^\w\s-]', '', project.name).strip().lower()
    sanitized_name = re.sub(r'[-\s]+', '_', sanitized_name)
    if not sanitized_name or sanitized_name in (".", ".."):
        sanitized_name = f"project_{uuid.uuid4().hex[:8]}"

    # Create the project subfolder via descriptor-relative safe_mkdir
    folder_name = sanitized_name
    if os.path.exists(os.path.join(container_base_dir, folder_name)):
        folder_name = f"{sanitized_name}_{uuid.uuid4().hex[:8]}"

    try:
        created_dir = safe_mkdir(
            ctx,
            container_base_dir,
            folder_name,
            require_project_root=True,
            db=db,
        )
        project_folder_path = str(created_dir)
    except PathAuthError as exc:
        raise_for_path_error(exc)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create project folder: {str(e)}"
        )

    db_project = models.Project(
        name=project.name,
        local_directory_path=project_folder_path,
        user_id=current_user.id
    )
    db.add(db_project)
    db.commit()
    db.refresh(db_project)
    bind_auth_context(db_project, ctx)

    # Sync to JSON
    sync_project_to_json(db, db_project, auth_ctx=ctx)

    return db_project

@router.get("/{project_uuid}", response_model=schemas.Project)
def get_project_details(project: models.Project = Depends(get_project)):
    return project

@router.put("/{project_uuid}", response_model=schemas.Project)
def update_project(project_update: schemas.ProjectUpdate, project: models.Project = Depends(get_project), db: Session = Depends(database.get_db)):
    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None and project.local_directory_path:
        require_project_dir(project, ctx, PathCapability.WRITE, db=db)

    update_data = project_update.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(project, key, value)

    db.commit()
    db.refresh(project)
    if ctx is not None:
        bind_auth_context(project, ctx)

    # Sync to JSON
    sync_project_to_json(db, project, auth_ctx=ctx)

    return project

@users_router.get("/me/preferences", response_model=UserPreferences)
def get_user_preferences(current_user: models.User = Depends(security.get_current_user)):
    """User-level resoFlow preferences (e.g. method templates shown in every project)."""
    return load_user_preferences(current_user.preferences)


@users_router.patch("/me/preferences", response_model=UserPreferences)
def update_user_preferences(
    update: UserPreferencesUpdate,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    merged = merge_user_preferences(current_user.preferences, update)
    current_user.preferences = merged.model_dump()
    db.commit()
    return merged


@router.get("/{project_uuid}/settings", response_model=ProjectSettings)
def get_project_settings(project: models.Project = Depends(get_project)):
    """resoFlow-only Methods-page metadata shared by every viewer of the project."""
    return load_project_settings(project.settings)


@router.patch("/{project_uuid}/settings", response_model=ProjectSettings)
def update_project_settings(
    update: ProjectSettingsUpdate,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Partial update: each top-level key given replaces only that key."""
    merged = merge_project_settings(project.settings, update)
    project.settings = merged.model_dump()
    db.commit()
    db.refresh(project)
    sync_project_to_json(db, project)
    return merged


@router.post("/{project_uuid}/spectra", response_model=schemas.Spectrum)
def add_spectrum_to_project(spectrum: schemas.SpectrumCreate, project: models.Project = Depends(get_project), db: Session = Depends(database.get_db)):
    ctx = getattr(project, "_path_auth_ctx", None)
    payload = spectrum.model_dump()
    if ctx is not None:
        if project.local_directory_path:
            require_project_dir(project, ctx, PathCapability.WRITE, db=db)
        _authorize_spectrum_path_fields(ctx, payload, base_dir=project.local_directory_path, db=db)

    db_spectrum = models.Spectrum(
        **payload,
        project_id=project.id,
    )

    # Auto-extract B0 if not provided
    if db_spectrum.b0 is None:
        db_spectrum.b0 = extract_b0(db_spectrum.file_path)

    db.add(db_spectrum)
    db.commit()
    db.refresh(db_spectrum)
    if ctx is not None:
        bind_auth_context(db_spectrum, ctx)

    # Sync to JSON
    sync_project_to_json(db, project, auth_ctx=ctx)

    return db_spectrum

@router.delete("/{project_uuid}/spectra/{spectrum_uuid}")
def remove_spectrum_from_project(spectrum: models.Spectrum = Depends(get_spectrum), db: Session = Depends(database.get_db)):
    project = spectrum.project
    ctx = getattr(spectrum, "_path_auth_ctx", None) or getattr(project, "_path_auth_ctx", None)

    # Clean up files before deleting from DB
    if project.local_directory_path:
        if ctx is not None:
            require_project_dir(project, ctx, PathCapability.DELETE, db=db)
        try:
            cleanup_spectrum_files(spectrum, project.local_directory_path, auth_ctx=ctx)
        except PathAuthError as exc:
            raise_for_path_error(exc)

    db.delete(spectrum)
    db.commit()

    # Sync project JSON to remove the spectrum from index
    sync_project_to_json(db, project, auth_ctx=ctx)

    return {"detail": "Spectrum removed successfully"}

@router.put("/{project_uuid}/spectra/{spectrum_uuid}", response_model=schemas.Spectrum)
def update_spectrum_in_project(spectrum_update: schemas.SpectrumUpdate, spectrum: models.Spectrum = Depends(get_spectrum), db: Session = Depends(database.get_db)):
    project = spectrum.project
    ctx = getattr(spectrum, "_path_auth_ctx", None) or getattr(project, "_path_auth_ctx", None)

    if ctx is not None and project.local_directory_path:
        require_project_dir(project, ctx, PathCapability.WRITE, db=db)

    update_data = spectrum_update.model_dump(exclude_unset=True)

    # Authorize all incoming path updates before resolving or mutating state
    if ctx is not None:
        _authorize_spectrum_path_fields(ctx, update_data, base_dir=project.local_directory_path, db=db)

    # Handle file_path update
    if "file_path" in update_data:
        raw_fp = update_data["file_path"]
        if raw_fp:
            if ctx is not None:
                found = authorize_existing_or_http(ctx, raw_fp, PathCapability.READ, db=db)
                resolved_fp = found.str_path if found else raw_fp
            else:
                from ..services.path_utils import find_existing_path
                resolved_fp = find_existing_path(raw_fp) or raw_fp
            update_data["file_path"] = resolved_fp
            if "name" not in update_data:
                old_base = os.path.basename(spectrum.file_path) if spectrum.file_path else ""
                if not spectrum.name or spectrum.name == old_base:
                    update_data["name"] = os.path.basename(resolved_fp)
        else:
            update_data["file_path"] = ""

    # Handle results_json_path and is_fitted
    if "results_json_path" in update_data:
        raw_rjp = update_data["results_json_path"]
        if raw_rjp:
            if ctx is not None:
                found_rjp = authorize_existing_or_http(
                    ctx, raw_rjp, PathCapability.READ, base_dir=project.local_directory_path, db=db
                )
                resolved_rjp = found_rjp.str_path if found_rjp else raw_rjp
            else:
                from ..services.path_utils import find_existing_path
                resolved_rjp = find_existing_path(raw_rjp, project.local_directory_path) or raw_rjp
            update_data["results_json_path"] = resolved_rjp
            if "is_fitted" not in update_data:
                update_data["is_fitted"] = os.path.exists(resolved_rjp)
        else:
            update_data["results_json_path"] = None
            if "is_fitted" not in update_data:
                update_data["is_fitted"] = False

    if update_data.get("is_fitted") is False:
        update_data["results_json_path"] = None

    for key, value in update_data.items():
        setattr(spectrum, key, value)

    # If file_path was updated but b0 was not, try to re-extract
    if "file_path" in update_data and "b0" not in update_data:
        spectrum.b0 = extract_b0(spectrum.file_path)

    db.commit()
    db.refresh(spectrum)
    if ctx is not None:
        bind_auth_context(spectrum, ctx)

    # Sync to JSON
    sync_project_to_json(db, project, auth_ctx=ctx)

    return spectrum

@router.get("/{project_uuid}/spectra/{spectrum_uuid}/relaxation-times")
def get_spectrum_relaxation_times(
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Delay times of a pseudo-3D spectrum, one per plane, for the relaxation UI."""
    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is not None:
        base_dir = spectrum.project.local_directory_path if spectrum.project else None
        for list_field in ("vdlist_path", "vclist_path"):
            val = getattr(spectrum, list_field, None)
            if val:
                authorize_or_http(ctx, val, PathCapability.READ, base_dir=base_dir, db=db)

    from ..services.fitting.relaxation import get_relaxation_times

    times = get_relaxation_times(spectrum)
    if times is None:
        raise HTTPException(
            status_code=400,
            detail="This spectrum has no relaxation delay list (VD/VC), so it has no planes to filter.",
        )
    return {"times": [float(t) for t in times], "count": int(len(times))}


@router.get("/{project_uuid}/spectra/{spectrum_uuid}/data", response_model=schemas.SpectrumDataResponse)
def get_spectrum_data(
    base_level: float = Query(0.0),
    multiplier: float = Query(1.8),
    number_contours: int = Query(10),
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if not spectrum.file_path:
        raise HTTPException(
            status_code=404,
            detail="Spectrum file does not exist on disk: No path specified",
        )
    if ctx is not None:
        auth = authorize_or_http(ctx, spectrum.file_path, PathCapability.READ, must_exist=True, db=db)
        resolved = auth.str_path if auth.canonical_path.exists() else None
    else:
        from ..services.path_utils import find_existing_path
        resolved = find_existing_path(spectrum.file_path)

    if resolved and resolved != spectrum.file_path:
        spectrum.file_path = resolved
        db.commit()
        sync_project_to_json(db, spectrum.project, auth_ctx=ctx)

    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(
            status_code=404,
            detail=f"Spectrum file does not exist on disk: {spectrum.file_path or 'No path specified'}"
        )
        
    try:
        import nmrglue as ng
        import numpy as np
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        from matplotlib.path import Path
        
        # Handle different formats
        if os.path.isdir(spectrum.file_path):
            # Bruker processed data
            dic, data = ng.bruker.read_pdata(spectrum.file_path)
            
            if data.ndim == 3:
                # Drop planes where max intensity is very small (near 0)
                mask = np.array([np.max(np.abs(data[i])) > 1e-6 for i in range(data.shape[0])])
                if not np.all(mask):
                    data = data[mask]
            
            uc_f2 = BrukerUC.from_dic(dic, 'f2')
            uc_f1 = BrukerUC.from_dic(dic, 'f1')
            
            x0, x1 = uc_f2.ppm_limits()
            y0, y1 = uc_f1.ppm_limits()
            
            xlabel = str(dic.get('procs', {}).get('AXNNAME', 'F2 (ppm)'))
            ylabel = str(dic.get('proc2s', {}).get('AXNNAME', 'F1 (ppm)'))
            
            # Bruker pdata usually (F1, F2). If Pseudo3D, (Planes, F1, F2)
            # data[0] if 3D, else data if 2D
        else:
            # Load the ft2 file
            dic, data = ng.pipe.read(spectrum.file_path)
            
            # Extract the limits
            uc_f2 = ng.pipe.make_uc(dic, data, 1)
            uc_f1 = ng.pipe.make_uc(dic, data, 2)
            x0, x1 = uc_f1.ppm_limits()
            y0, y1 = uc_f2.ppm_limits()
            
            xlabel = str(dic.get('FDF2LABEL', 'F1 (ppm)'))
            ylabel = str(dic.get('FDF1LABEL', 'F2 (ppm)'))

        # We only want to plot the first plane of pseudo-3d
        plane = data[0] if data.ndim >= 3 else data
        
        # Ensure no NaNs or Infs in data
        plane = np.nan_to_num(plane)
        
        # Estimate noise
        estimated_noise = float(plotting.estimate_noise_mad(plane))
        
        # If base_level is 0 or too low, use auto-threshold
        if base_level <= 0:
            base_level = plotting.auto_base_level(estimated_noise)

        # Build coordinate arrays
        rows, cols = plane.shape
        x_axis = np.linspace(x0, x1, cols)
        y_axis = np.linspace(y0, y1, rows)
        
        # Delegate contour generation to service
        contours = plotting.generate_contours(
            x_axis, y_axis, plane, base_level, multiplier, number_contours
        )
        
        xlabel = str(dic.get('FDF2LABEL', 'F2 (ppm)'))
        ylabel = str(dic.get('FDF1LABEL', 'F1 (ppm)'))

        return {
            **contours,
            "xlabel": "F1 (ppm)",
            "ylabel": "F2 (ppm)",
            "estimated_noise": estimated_noise,
            "base_level": base_level,
            "auto_base_level_sigma": plotting.AUTO_BASE_LEVEL_SIGMA,
        }
    except Exception:
        logger.exception("Failed to process spectrum contours for %s", spectrum.spectrum_uuid)
        raise HTTPException(status_code=500, detail="Failed to process spectrum contours. Please check server logs.")
@router.delete("/{project_uuid}")
def delete_project(
    delete_files: bool = True,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db)
):
    """Delete a project and all its associated spectra."""
    ctx = getattr(project, "_path_auth_ctx", None)
    # Clean up project directory if requested
    if delete_files and project.local_directory_path:
        if ctx is not None:
            require_project_dir(project, ctx, PathCapability.DELETE, db=db)
        try:
            delete_directory_safely(project.local_directory_path, auth_ctx=ctx)
        except PathAuthError as exc:
            raise_for_path_error(exc)

    db.delete(project)
    db.commit()
    return {"detail": "Project deleted successfully"}


@router.post("/import", response_model=schemas.Project)
def import_project(
    request: schemas.ProjectImportRequest,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db)
):
    """
    Import a project from a local directory by reading its JSON files.
    """
    ctx = build_path_auth_context(db, current_user)
    # Authorize directory for READ + WRITE + project root eligibility before touching disk
    dir_auth = authorize_or_http(
        ctx,
        request.directory_path,
        PathCapability.READ,
        require_project_root=True,
        must_exist=True,
        db=db,
    )
    authorize_or_http(
        ctx,
        dir_auth.str_path,
        PathCapability.WRITE,
        require_project_root=True,
        db=db,
    )

    # 1. Load and validate all referenced paths from JSON
    try:
        project_data = load_project_from_json(dir_auth.str_path, auth_ctx=ctx, db=db)
    except PathAuthError as exc:
        raise_for_path_error(exc)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to load project from JSON: {str(e)}")

    local_dir = dir_auth.str_path

    # 2. Check if project already exists in DB for this user
    p_uuid = project_data.get("project_uuid")
    existing_project = None

    if p_uuid:
        existing_project = db.query(models.Project).filter(
            models.Project.project_uuid == p_uuid,
            models.Project.user_id == current_user.id
        ).first()
        # Prevent cross-tenant UUID collision if another user owns this project_uuid
        if not existing_project:
            foreign_project = db.query(models.Project).filter(
                models.Project.project_uuid == p_uuid
            ).first()
            if foreign_project:
                p_uuid = uuid.uuid4().hex

    if not existing_project:
        existing_project = db.query(models.Project).filter(
            models.Project.name == project_data["name"],
            models.Project.local_directory_path == local_dir,
            models.Project.user_id == current_user.id
        ).first()

    if existing_project:
        existing_project.name = project_data["name"]
        existing_project.local_directory_path = local_dir
        existing_project.protein_sequence = project_data.get("protein_sequence")
        existing_project.molecular_weight = project_data.get("molecular_weight")
        existing_project.experiments = project_data.get("experiments")
        if isinstance(project_data.get("settings"), dict):
            existing_project.settings = load_project_settings(project_data["settings"]).model_dump()
        if p_uuid and not existing_project.project_uuid:
            existing_project.project_uuid = p_uuid
        db_project = existing_project
    else:
        db_project = models.Project(
            project_uuid=p_uuid or uuid.uuid4().hex,
            name=project_data["name"],
            local_directory_path=local_dir,
            protein_sequence=project_data.get("protein_sequence"),
            molecular_weight=project_data.get("molecular_weight"),
            experiments=project_data.get("experiments"),
            settings=load_project_settings(project_data["settings"]).model_dump() if isinstance(project_data.get("settings"), dict) else None,
            user_id=current_user.id
        )
        db.add(db_project)

    db.commit()
    db.refresh(db_project)

    # 3. Import spectra (strictly scoped to current_user's own projects; never hijack foreign UUIDs)
    for s_data in project_data.get("spectra", []):
        s_uuid = s_data.get("spectrum_uuid")
        existing_spectrum = None

        if s_uuid:
            existing_spectrum = (
                db.query(models.Spectrum)
                .join(models.Project)
                .filter(
                    models.Spectrum.spectrum_uuid == s_uuid,
                    models.Project.user_id == current_user.id,
                )
                .first()
            )
            if not existing_spectrum:
                foreign_spec = db.query(models.Spectrum).filter(
                    models.Spectrum.spectrum_uuid == s_uuid
                ).first()
                if foreign_spec:
                    s_uuid = uuid.uuid4().hex

        if not existing_spectrum:
            existing_spectrum = db.query(models.Spectrum).filter(
                models.Spectrum.project_id == db_project.id,
                models.Spectrum.name == s_data["name"]
            ).first()

        if existing_spectrum:
            existing_spectrum.project_id = db_project.id
            existing_spectrum.name = s_data["name"]
            existing_spectrum.file_path = s_data.get("file_path", "")
            existing_spectrum.experiment_type = s_data.get("experiment_type")
            existing_spectrum.peaklist_path = s_data.get("peaklist_path")
            existing_spectrum.list_path = s_data.get("list_path")
            existing_spectrum.vclist_path = s_data.get("vclist_path")
            existing_spectrum.vdlist_path = s_data.get("vdlist_path")
            existing_spectrum.f3list_path = s_data.get("f3list_path")
            existing_spectrum.delay = s_data.get("delay")
            existing_spectrum.t_relax = s_data.get("t_relax")
            existing_spectrum.b1 = s_data.get("b1")
            existing_spectrum.hetnoe_mode = s_data.get("hetnoe_mode")
            existing_spectrum.is_fitted = s_data.get("is_fitted", False)
            existing_spectrum.results_json_path = s_data.get("results_json_path")
            existing_spectrum.peaktable_json_path = s_data.get("peaktable_json_path")
            existing_spectrum.b0 = s_data.get("b0")
            existing_spectrum.temperature = s_data.get("temperature")
            existing_spectrum.carrier = s_data.get("carrier")
            existing_spectrum.excluded_residues = s_data.get("excluded_residues") or []
            existing_spectrum.x_shift_offset = s_data.get("x_shift_offset") or 0.0
            existing_spectrum.y_shift_offset = s_data.get("y_shift_offset") or 0.0
            if s_uuid and not existing_spectrum.spectrum_uuid:
                existing_spectrum.spectrum_uuid = s_uuid
        else:
            db_spectrum = models.Spectrum(
                spectrum_uuid=s_uuid or uuid.uuid4().hex,
                name=s_data["name"],
                file_path=s_data.get("file_path", ""),
                experiment_type=s_data.get("experiment_type"),
                peaklist_path=s_data.get("peaklist_path"),
                list_path=s_data.get("list_path"),
                vclist_path=s_data.get("vclist_path"),
                vdlist_path=s_data.get("vdlist_path"),
                f3list_path=s_data.get("f3list_path"),
                delay=s_data.get("delay"),
                t_relax=s_data.get("t_relax"),
                b1=s_data.get("b1"),
                hetnoe_mode=s_data.get("hetnoe_mode"),
                project_id=db_project.id,
                is_fitted=s_data.get("is_fitted", False),
                results_json_path=s_data.get("results_json_path"),
                peaktable_json_path=s_data.get("peaktable_json_path"),
                b0=s_data.get("b0"),
                temperature=s_data.get("temperature"),
                carrier=s_data.get("carrier"),
                excluded_residues=s_data.get("excluded_residues") or [],
                x_shift_offset=s_data.get("x_shift_offset") or 0.0,
                y_shift_offset=s_data.get("y_shift_offset") or 0.0,
            )
            db.add(db_spectrum)

    db.commit()
    db.refresh(db_project)

    # 4. Import / restore analyses (strictly scoped to current_user's own projects)
    for a_data in project_data.get("analyses", []):
        a_uuid = a_data.get("analysis_uuid")
        if not a_uuid:
            continue

        # Up to 2026.12.0 an analysis that was never run was saved as waiting in the queue.
        if a_data.get("status") == "PENDING" and not (a_data.get("log_path") or a_data.get("results_path")):
            a_data = {**a_data, "status": "NOT_STARTED"}

        existing_analysis = (
            db.query(models.Analysis)
            .join(models.Project)
            .filter(
                models.Analysis.analysis_uuid == a_uuid,
                models.Project.user_id == current_user.id,
            )
            .first()
        )
        if not existing_analysis:
            foreign_analysis = db.query(models.Analysis).filter(
                models.Analysis.analysis_uuid == a_uuid
            ).first()
            if foreign_analysis:
                a_uuid = uuid.uuid4().hex

        if existing_analysis:
            existing_analysis.project_id = db_project.id
            if a_data.get("name"):
                existing_analysis.name = a_data["name"]
            if a_data.get("analysis_type"):
                existing_analysis.analysis_type = a_data["analysis_type"]
            if a_data.get("status"):
                existing_analysis.status = a_data["status"]
            if a_data.get("parameters"):
                existing_analysis.parameters = a_data["parameters"]
            if a_data.get("results_path"):
                existing_analysis.results_path = a_data["results_path"]
            if a_data.get("log_path"):
                existing_analysis.log_path = a_data["log_path"]
        else:
            db_analysis = models.Analysis(
                analysis_uuid=a_uuid,
                name=a_data.get("name", f"analysis_{a_uuid[:8]}"),
                analysis_type=a_data.get("analysis_type", "CEST"),
                status=a_data.get("status", "NOT_STARTED"),
                parameters=a_data.get("parameters"),
                use_height=a_data.get("use_height", False),
                project_id=db_project.id,
                results_path=a_data.get("results_path"),
                log_path=a_data.get("log_path")
            )
            db.add(db_analysis)

    db.commit()
    db.refresh(db_project)

    # 5. Link spectra to analyses
    for a in db_project.analyses:
        if not a.spectra:
            if a.analysis_type in ["R1", "T1"]:
                matched = [s for s in db_project.spectra if (s.experiment_type or "").upper() in ["T1", "R1"]]
                if matched:
                    a.spectra = matched
            elif a.analysis_type in ["R2", "T2"]:
                matched = [s for s in db_project.spectra if (s.experiment_type or "").upper() in ["T2", "R2"]]
                if matched:
                    a.spectra = matched
            elif a.analysis_type in ["15N-CEST", "CEST"]:
                matched = [s for s in db_project.spectra if "CEST" in (s.experiment_type or "").upper()]
                if matched:
                    a.spectra = matched
            elif a.analysis_type == "CPMG":
                matched = [s for s in db_project.spectra if "CPMG" in (s.experiment_type or "").upper()]
                if matched:
                    a.spectra = matched

            if not a.spectra and db_project.spectra:
                a.spectra = list(db_project.spectra)

    db.commit()
    db.refresh(db_project)
    bind_auth_context(db_project, ctx)

    # Sync back to JSON to ensure referencing is correct
    sync_project_to_json(db, db_project, auth_ctx=ctx)

    return db_project
