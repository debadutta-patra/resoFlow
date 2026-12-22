from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import Callable, List, Optional
import logging
import os
from pathlib import Path
from pydantic import BaseModel

from .. import database, models, security
from ..services.path_auth import (
    EffectiveRoot,
    NEUTRAL_DENIED_MESSAGE,
    PathAuthContext,
    PathAuthError,
    PathCapability,
    SENSITIVE_PATTERNS,
    authorize_existing_path,
    authorize_path,
    build_path_auth_context,
    is_sensitive_path,
    is_within_effective_roots,
    safe_mkdir,
    safe_open_read,
)
from ..services.path_utils import (
    get_container_data_root,
    get_host_data_root,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/fs", tags=["filesystem"])

# Cap for /read. The previews this serves are small text files (ChemEx method
# TOML, peak lists); without a limit, aiming the endpoint at a multi-gigabyte
# spectrum would pull the whole file into the API process.
MAX_READ_BYTES = 5 * 1024 * 1024


def _is_sensitive_path(path_str: str) -> bool:
    """Backwards-compatible alias for path_auth.is_sensitive_path."""
    return is_sensitive_path(path_str)


def _allowed_roots(ctx: Optional[PathAuthContext] = None) -> List[Path]:
    """Permitted directories for the given context (or legacy single-user roots)."""
    active_ctx = ctx or build_path_auth_context(None, None)
    return [r.path for r in active_ctx.effective_roots if r.capabilities.browse]


def _is_within_allowed_roots(resolved_path: str, ctx: Optional[PathAuthContext] = None) -> bool:
    """Whether an already-resolved absolute path sits inside a permitted root."""
    active_ctx = ctx or build_path_auth_context(None, None)
    return is_within_effective_roots(active_ctx, resolved_path)


def _sanitize_path(
    path: str,
    *,
    ctx: Optional[PathAuthContext] = None,
    capability: PathCapability = PathCapability.BROWSE,
    db: Optional[Session] = None,
) -> str:
    """Resolve and authorize a path for the given context."""
    active_ctx = ctx or build_path_auth_context(None, None)
    try:
        auth = authorize_path(
            active_ctx,
            path,
            capability,
            db=db,
            enforce_roots_in_single_user=True,
        )
        return auth.str_path
    except PathAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.user_message)


def _display_path_mapper() -> Callable[[str], str]:
    """Build a container -> host path rewriter for one listing."""
    host_root = get_host_data_root()
    container_root = get_container_data_root()
    if not host_root or not container_root:
        return lambda p: p

    try:
        host_str = str(Path(host_root).resolve())
        container_str = str(Path(container_root).resolve())
    except OSError:
        return lambda p: p

    prefix = container_str.rstrip(os.sep) + os.sep

    def mapper(p: str) -> str:
        if p == container_str:
            return host_str
        if p.startswith(prefix):
            return host_str.rstrip(os.sep) + os.sep + p[len(prefix):]
        return p

    return mapper


class FileItem(BaseModel):
    name: str
    path: str
    display_path: str
    is_dir: bool
    is_symlink: bool = False
    size: Optional[int] = None
    modified: Optional[float] = None


class RootInfo(BaseModel):
    """A directory the explorer is permitted to serve for the signed-in user."""

    name: str
    path: str
    display_path: str
    root_kind: str = "shared"
    is_default_workspace: bool = False
    can_create: bool = True
    can_write: bool = True
    allow_project_root: bool = True


def _root_info(root: EffectiveRoot, to_display: Callable[[str], str]) -> RootInfo:
    display = to_display(str(root.path))
    label = root.display_name or Path(display).name or display
    return RootInfo(
        name=label,
        path=str(root.path),
        display_path=display,
        root_kind=root.root_kind,
        is_default_workspace=root.is_default_workspace,
        can_create=root.capabilities.create,
        can_write=root.capabilities.write,
        allow_project_root=root.can_host_projects,
    )


class BrowseResponse(BaseModel):
    path: str
    display_path: str
    items: List[FileItem]
    roots: List[RootInfo] = []
    can_create_here: bool = True
    can_create_project_here: bool = True


def _resolve_db_session(db) -> Optional[Session]:
    """Allow unit tests calling route functions directly without injecting Depends(get_db)."""
    return db if isinstance(db, Session) else None


@router.get("/browse", response_model=BrowseResponse)
def browse_filesystem(
    path: Optional[str] = Query(None, description="Directory path to browse"),
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    session = _resolve_db_session(db)
    ctx = build_path_auth_context(session, current_user)
    to_display = _display_path_mapper()

    visible_roots = [
        r
        for r in ctx.effective_roots
        if r.capabilities.browse and r.path.is_dir() and os.access(r.path, os.R_OK | os.X_OK)
    ]

    if path:
        try:
            auth = authorize_path(
                ctx,
                path,
                PathCapability.BROWSE,
                must_exist=True,
                db=session,
                enforce_roots_in_single_user=True,
            )
        except PathAuthError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
        target_path = auth.str_path
        matched_root = auth.matched_root
    else:
        default_root = ctx.default_browse_root()
        if default_root is None:
            if ctx.is_multi_user:
                return BrowseResponse(
                    path="",
                    display_path="",
                    items=[],
                    roots=[],
                    can_create_here=False,
                    can_create_project_here=False,
                )
            # single_user fallback
            try:
                auth = authorize_path(ctx, "~", PathCapability.BROWSE, must_exist=True, db=session)
            except PathAuthError as exc:
                raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
            target_path = auth.str_path
            matched_root = auth.matched_root
        else:
            target_path = str(default_root.path)
            matched_root = default_root

    if not os.path.exists(target_path) or not os.path.isdir(target_path):
        if ctx.is_multi_user:
            raise HTTPException(status_code=403, detail=NEUTRAL_DENIED_MESSAGE)
        raise HTTPException(status_code=400, detail="Invalid directory path")

    items: List[FileItem] = []

    parent_path = os.path.dirname(target_path)
    if parent_path and parent_path != target_path and _is_within_allowed_roots(parent_path, ctx):
        items.append(
            FileItem(
                name="..",
                path=parent_path,
                display_path=to_display(parent_path),
                is_dir=True,
            )
        )

    try:
        dir_items: List[FileItem] = []
        file_items: List[FileItem] = []

        with os.scandir(target_path) as scanner:
            for entry in scanner:
                if entry.name.startswith("."):
                    continue

                is_symlink = entry.is_symlink()
                # In multi-user mode, never expose symlinks that resolve outside
                # the user's effective roots or to sensitive system paths.
                if is_symlink and ctx.is_multi_user:
                    try:
                        resolved_target = Path(entry.path).resolve(strict=False)
                        if is_sensitive_path(str(resolved_target)) or not is_within_effective_roots(
                            ctx, resolved_target
                        ):
                            continue
                    except OSError:
                        continue

                if is_sensitive_path(entry.path):
                    continue

                try:
                    is_dir = entry.is_dir()
                except OSError:
                    is_dir = False

                try:
                    stat_result = entry.stat()
                    size = None if is_dir else stat_result.st_size
                    modified = stat_result.st_mtime
                except OSError:
                    size = None
                    modified = None

                item = FileItem(
                    name=entry.name,
                    path=entry.path,
                    display_path=to_display(entry.path),
                    is_dir=is_dir,
                    is_symlink=is_symlink,
                    size=size,
                    modified=modified,
                )

                if is_dir:
                    dir_items.append(item)
                else:
                    file_items.append(item)

        dir_items.sort(key=lambda x: x.name.lower())
        file_items.sort(key=lambda x: x.name.lower())

        items.extend(dir_items)
        items.extend(file_items)

        return BrowseResponse(
            path=target_path,
            display_path=to_display(target_path),
            items=items,
            roots=[_root_info(root, to_display) for root in visible_roots],
            can_create_here=matched_root.capabilities.create,
            can_create_project_here=matched_root.can_host_projects,
        )
    except PermissionError:
        raise HTTPException(
            status_code=403,
            detail=NEUTRAL_DENIED_MESSAGE if ctx.is_multi_user else "Permission denied to access this directory",
        )
    except OSError:
        logger.exception("Failed to list directory %s", target_path)
        raise HTTPException(status_code=500, detail="Failed to list directory")


@router.get("/read")
def read_file_content(
    path: str = Query(..., description="Full path to the file to read"),
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Read the content of a text file at the specified path."""
    session = _resolve_db_session(db)
    ctx = build_path_auth_context(session, current_user)

    try:
        auth = authorize_path(
            ctx,
            path,
            PathCapability.READ,
            must_exist=True,
            db=session,
            enforce_roots_in_single_user=True,
        )
    except PathAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.user_message)

    target_path = auth.str_path

    if not os.path.exists(target_path) or not os.path.isfile(target_path):
        raise HTTPException(
            status_code=403 if ctx.is_multi_user else 404,
            detail=NEUTRAL_DENIED_MESSAGE if ctx.is_multi_user else "File not found",
        )

    try:
        if os.path.getsize(target_path) > MAX_READ_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File is too large to preview (limit {MAX_READ_BYTES // (1024 * 1024)} MB)",
            )
        with safe_open_read(
            ctx,
            target_path,
            binary=True,
            db=session,
            enforce_roots_in_single_user=True,
        ) as f:
            raw = f.read(MAX_READ_BYTES)
        if b"\0" in raw[:8192]:
            raise HTTPException(status_code=415, detail="File is not a text file")
        return {"content": raw.decode("utf-8", errors="replace"), "path": target_path}
    except HTTPException:
        raise
    except PathAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
    except PermissionError:
        raise HTTPException(
            status_code=403,
            detail=NEUTRAL_DENIED_MESSAGE if ctx.is_multi_user else "Permission denied to read this file",
        )
    except OSError:
        logger.exception("Failed to read file %s", target_path)
        raise HTTPException(status_code=500, detail="Failed to read file")


class MkdirRequest(BaseModel):
    path: str
    name: str


@router.post("/mkdir")
def create_directory(
    request: MkdirRequest,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Create a new directory inside an authorized writable directory."""
    session = _resolve_db_session(db)
    ctx = build_path_auth_context(session, current_user)

    try:
        created = safe_mkdir(
            ctx,
            request.path,
            request.name,
            db=session,
            enforce_roots_in_single_user=True,
        )
        return {"detail": "Directory created successfully", "path": str(created)}
    except FileExistsError:
        raise HTTPException(status_code=400, detail="Directory or file already exists")
    except PathAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
    except PermissionError:
        raise HTTPException(
            status_code=403,
            detail=NEUTRAL_DENIED_MESSAGE if ctx.is_multi_user else "Permission denied to create directory",
        )
    except OSError:
        logger.exception("Failed to create directory %s/%s", request.path, request.name)
        raise HTTPException(status_code=500, detail="Failed to create directory")


class ValidatePathRequest(BaseModel):
    path: str


class ValidatePathResponse(BaseModel):
    path: str
    exists: bool
    resolved_path: Optional[str] = None
    is_file: bool = False
    is_dir: bool = False


@router.post("/validate-path", response_model=ValidatePathResponse)
def validate_path(
    request: ValidatePathRequest,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Check existence of a path strictly within the signed-in user's granted roots.

    Returns an identical ``exists=False`` response for denied and nonexistent
    paths so this endpoint cannot be used as a cross-user existence oracle.
    """
    session = _resolve_db_session(db)
    ctx = build_path_auth_context(session, current_user)
    raw_path = request.path.strip() if request.path else ""
    if not raw_path:
        return ValidatePathResponse(path="", exists=False)

    try:
        auth = authorize_existing_path(
            ctx,
            raw_path,
            PathCapability.BROWSE,
            db=session,
            audit_denial=ctx.is_multi_user,
        )
    except PathAuthError:
        auth = None

    if auth is not None and auth.canonical_path.exists():
        resolved = auth.str_path
        return ValidatePathResponse(
            path=raw_path,
            exists=True,
            resolved_path=resolved,
            is_file=auth.canonical_path.is_file(),
            is_dir=auth.canonical_path.is_dir(),
        )
    return ValidatePathResponse(
        path=raw_path,
        exists=False,
        resolved_path=None,
        is_file=False,
        is_dir=False,
    )
