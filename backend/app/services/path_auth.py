"""Server-side per-user filesystem path authorization and safe I/O service.

Framework-independent (no FastAPI imports) so FastAPI routers, service helpers,
Celery workers, and admin CLI commands enforce the exact same policy.

Design invariants:
- Stateless helpers: every check takes an explicit immutable ``PathAuthContext``.
  No user identity, root list, or grant set is ever stored in module globals.
- Two separate checks on every path operation:
  1. Canonical containment inside an effective root for this user (no symlink escape).
  2. Capability check (browse/read/create/write/delete/project_root) on the
     most specific matching root grant, plus OS-level accessibility.
- Superuser has NO dataplane bypass: ``is_superuser`` governs control-plane
  administration (/api/admin/*) only.
- Neutral error reporting: denied, ungranted, sensitive, cross-user, and
  OS-inaccessible paths all present the same neutral message so callers cannot
  probe whether another user's paths exist.
"""

from __future__ import annotations

import errno
import fcntl
import logging
import os
import re
import shutil
import stat
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any, IO, Iterable, Literal, Optional, Sequence, Union

from sqlalchemy import or_
from sqlalchemy.orm import Session

from .. import models
from ..features import path_scoping_mode
from .path_utils import (
    find_existing_path,
    to_container_path,
    translate_host_to_container_strict,
)

logger = logging.getLogger(__name__)

NEUTRAL_DENIED_MESSAGE = "Path is not available to this account"

# Block access to known sensitive system, credential, and application-secret paths
# regardless of any configured or granted root.
SENSITIVE_PATTERNS = [
    # System auth databases
    re.compile(r"^/etc/(shadow|gshadow|sudoers|master\.passwd)"),
    re.compile(r"^/proc/"),
    re.compile(r"^/sys/"),
    # This application's own secrets / source
    re.compile(r"resoflow\.env$"),
    re.compile(r"/\.config/resoflow/"),
    re.compile(r"(^|/)app/security\.py$"),
    # Generic env / dotenv files (".env", "app.env", ".env.production", ...)
    re.compile(r"\.env(\.[\w-]+)?$"),
    # SSH keys and known_hosts/config
    re.compile(r"/\.ssh(/|$)"),
    re.compile(r"id_rsa|id_ecdsa|id_ed25519|id_dsa"),
    # Cloud / tool credential files
    re.compile(r"/\.aws/credentials$"),
    re.compile(r"/\.netrc$"),
    re.compile(r"/\.pgpass$"),
    re.compile(r"/\.docker/config\.json$"),
    re.compile(r"/\.kube/config$"),
    re.compile(r"/\.npmrc$"),
    re.compile(r"/\.pypirc$"),
    # GPG keyrings
    re.compile(r"/\.gnupg(/|$)"),
    # Browser/password-manager credential stores
    re.compile(r"/\.mozilla/.*/(logins|key)[\w.]*\.(json|db)$"),
    re.compile(r"/\.config/google-chrome/.*/Login Data$"),
]


class PathCapability(str, Enum):
    BROWSE = "browse"
    READ = "read"
    CREATE = "create"
    WRITE = "write"
    DELETE = "delete"


class RootKind(str, Enum):
    WORKSPACE = "workspace"
    HOME = "home"
    ARCHIVE = "archive"
    SCRATCH = "scratch"
    SHARED = "shared"
    PUBLIC = "public"


VALID_ROOT_KINDS = frozenset(k.value for k in RootKind)
NON_PROJECT_ROOT_KINDS = frozenset({RootKind.SCRATCH.value, RootKind.PUBLIC.value})

_ROOT_KIND_SORT_ORDER = {
    RootKind.WORKSPACE.value: 0,
    RootKind.HOME.value: 1,
    RootKind.ARCHIVE.value: 2,
    RootKind.SHARED.value: 3,
    RootKind.PUBLIC.value: 4,
    RootKind.SCRATCH.value: 5,
}


class PathAuthError(Exception):
    """Base error raised by path authorization checks."""

    def __init__(
        self,
        user_message: str = NEUTRAL_DENIED_MESSAGE,
        *,
        internal_reason: str = "",
        status_code: int = 403,
    ):
        super().__init__(user_message)
        self.user_message = user_message
        self.internal_reason = internal_reason or user_message
        self.status_code = status_code


class PathInvalidError(PathAuthError):
    """Malformed path input (empty, NUL byte, invalid component)."""

    def __init__(self, user_message: str = "Invalid path", *, internal_reason: str = ""):
        super().__init__(user_message, internal_reason=internal_reason, status_code=400)


class PathAccessDeniedError(PathAuthError):
    """Path is outside allowed roots, lacks capability, or touches sensitive data."""

    def __init__(self, *, internal_reason: str = "access_denied"):
        super().__init__(NEUTRAL_DENIED_MESSAGE, internal_reason=internal_reason, status_code=403)


class PathUnavailableError(PathAuthError):
    """Path is granted in app policy but inaccessible to the service OS account."""

    def __init__(self, *, internal_reason: str = "os_unavailable"):
        super().__init__(NEUTRAL_DENIED_MESSAGE, internal_reason=internal_reason, status_code=403)


@dataclass(frozen=True)
class CapabilitySet:
    browse: bool = False
    read: bool = False
    create: bool = False
    write: bool = False
    delete: bool = False
    allow_project_root: bool = False

    def allows(self, capability: PathCapability) -> bool:
        if capability == PathCapability.BROWSE:
            return self.browse
        if capability == PathCapability.READ:
            return self.read
        if capability == PathCapability.CREATE:
            return self.create
        if capability == PathCapability.WRITE:
            return self.write
        if capability == PathCapability.DELETE:
            return self.delete
        return False

    def union(self, other: "CapabilitySet") -> "CapabilitySet":
        return CapabilitySet(
            browse=self.browse or other.browse,
            read=self.read or other.read,
            create=self.create or other.create,
            write=self.write or other.write,
            delete=self.delete or other.delete,
            allow_project_root=self.allow_project_root or other.allow_project_root,
        )

    def to_dict(self) -> dict[str, bool]:
        return {
            "browse": self.browse,
            "read": self.read,
            "create": self.create,
            "write": self.write,
            "delete": self.delete,
            "allow_project_root": self.allow_project_root,
        }


ALL_CAPABILITIES = CapabilitySet(
    browse=True,
    read=True,
    create=True,
    write=True,
    delete=True,
    allow_project_root=True,
)


@dataclass(frozen=True)
class EffectiveRoot:
    path: Path
    display_name: Optional[str]
    root_kind: str
    is_default_workspace: bool
    capabilities: CapabilitySet
    grant_uuids: tuple[str, ...] = ()

    @property
    def can_host_projects(self) -> bool:
        return (
            self.capabilities.allow_project_root
            and self.capabilities.create
            and self.capabilities.write
            and self.root_kind not in NON_PROJECT_ROOT_KINDS
        )


@dataclass(frozen=True)
class PathAuthContext:
    """Immutable authorization snapshot for one HTTP request or Celery task."""

    user_id: Optional[int]
    is_active: bool
    is_superuser: bool
    mode: Literal["single_user", "multi_user"]
    effective_roots: tuple[EffectiveRoot, ...]
    correlation_id: Optional[str] = None

    @property
    def is_multi_user(self) -> bool:
        return self.mode == "multi_user"

    def default_browse_root(self) -> Optional[EffectiveRoot]:
        for root in self.effective_roots:
            if root.is_default_workspace and root.capabilities.browse and _dir_accessible(root.path):
                return root
        for root in self.effective_roots:
            if root.capabilities.browse and _dir_accessible(root.path):
                return root
        return None


@dataclass(frozen=True)
class AuthorizedPath:
    canonical_path: Path
    matched_root: EffectiveRoot
    capability: PathCapability

    @property
    def str_path(self) -> str:
        return str(self.canonical_path)


def is_sensitive_path(path_str: str) -> bool:
    """Return True if the path matches any denied system or credential pattern."""
    for pattern in SENSITIVE_PATTERNS:
        if pattern.search(path_str):
            return True
    return False


def _dir_accessible(path: Path) -> bool:
    try:
        return path.is_dir() and os.access(path, os.R_OK | os.X_OK)
    except OSError:
        return False


def _legacy_single_user_roots() -> tuple[EffectiveRoot, ...]:
    """Process-wide roots used ONLY in explicit single_user compatibility mode."""
    candidates: list[Path] = []
    for raw in (
        os.environ.get("RESOFLOW_CONTAINER_DATA_ROOT"),
        os.environ.get("PROJECTS_STORAGE_PATH"),
    ):
        if raw and raw.strip():
            candidates.append(Path(raw.strip()))

    extra = os.environ.get("RESOFLOW_EXTRA_BROWSE_ROOTS")
    if extra:
        candidates.extend(Path(p.strip()) for p in extra.split(os.pathsep) if p.strip())

    seen: list[Path] = []
    for candidate in candidates:
        try:
            resolved = Path(os.path.expanduser(str(candidate))).resolve()
        except OSError:
            continue
        if resolved.is_dir() and resolved not in seen:
            seen.append(resolved)

    if not seen:
        seen.append(Path(os.path.expanduser("~")).resolve())

    roots: list[EffectiveRoot] = []
    for idx, root_path in enumerate(seen):
        roots.append(
            EffectiveRoot(
                path=root_path,
                display_name=None,
                root_kind=RootKind.WORKSPACE.value if idx == 0 else RootKind.SHARED.value,
                is_default_workspace=(idx == 0),
                capabilities=ALL_CAPABILITIES,
                grant_uuids=(),
            )
        )
    return tuple(roots)


def canonicalize_grant_root(raw_root: str) -> Path:
    """Canonicalize an administrator-supplied grant root path."""
    if not raw_root or not raw_root.strip():
        raise PathInvalidError("Grant root path must not be empty")
    if "\0" in raw_root:
        raise PathInvalidError("Invalid path characters")
    cleaned = raw_root.strip()
    if cleaned.startswith("~"):
        raise PathInvalidError("Grant root path must be an absolute path, not '~'")
    if not os.path.isabs(cleaned):
        raise PathInvalidError("Grant root path must be an absolute path")
    translated = translate_host_to_container_strict(cleaned)
    if not translated:
        raise PathInvalidError("Grant root path could not be normalized")
    resolved = Path(translated).resolve()
    if is_sensitive_path(str(resolved)) or is_sensitive_path(cleaned):
        raise PathInvalidError("Cannot grant access to a sensitive system path")
    return resolved


def _is_grant_currently_active(grant: models.PathGrant, now: datetime) -> bool:
    if not grant.is_active or grant.revoked_at is not None:
        return False
    if grant.expires_at is not None:
        exp = grant.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= now:
            return False
    return True


def build_path_auth_context(
    db: Optional[Session],
    user: Optional[models.User],
    *,
    correlation_id: Optional[str] = None,
) -> PathAuthContext:
    """Construct a fresh, immutable PathAuthContext for one request or task.

    In ``single_user`` mode, resolves the legacy process-wide roots.
    In ``multi_user`` mode, queries active, non-expired PathGrant rows for
    ``user`` and their PathGroups, failing closed if identity or DB is missing.
    ``is_superuser`` never expands effective roots.
    """
    mode = path_scoping_mode()
    user_id = getattr(user, "id", None) if user is not None else None
    is_active = bool(getattr(user, "is_active", False)) if user is not None else False
    is_superuser = bool(getattr(user, "is_superuser", False)) if user is not None else False

    if mode == "single_user":
        return PathAuthContext(
            user_id=user_id,
            is_active=True if user is None else is_active,
            is_superuser=is_superuser,
            mode="single_user",
            effective_roots=_legacy_single_user_roots(),
            correlation_id=correlation_id,
        )

    # Multi-user mode: fail closed unless we have an active, persisted user and DB session.
    if db is None or user is None or user_id is None or not is_active:
        return PathAuthContext(
            user_id=user_id,
            is_active=is_active,
            is_superuser=is_superuser,
            mode="multi_user",
            effective_roots=(),
            correlation_id=correlation_id,
        )

    group_ids = [
        row[0]
        for row in db.query(models.UserPathGroup.group_id)
        .filter(models.UserPathGroup.user_id == user_id)
        .all()
    ]

    subject_filters = [models.PathGrant.user_id == user_id]
    if group_ids:
        subject_filters.append(models.PathGrant.group_id.in_(group_ids))

    grants = (
        db.query(models.PathGrant)
        .filter(
            models.PathGrant.is_active.is_(True),
            models.PathGrant.revoked_at.is_(None),
            or_(*subject_filters),
        )
        .all()
    )

    now = datetime.now(timezone.utc)
    merged: dict[Path, EffectiveRoot] = {}

    for grant in grants:
        if not _is_grant_currently_active(grant, now):
            continue
        try:
            root_path = canonicalize_grant_root(grant.root_path)
        except PathAuthError:
            logger.warning("Skipping invalid PathGrant %s", grant.grant_uuid)
            continue

        is_project_eligible = (
            bool(grant.allow_project_root)
            and grant.root_kind not in NON_PROJECT_ROOT_KINDS
            and bool(grant.can_create)
            and bool(grant.can_write)
        )
        caps = CapabilitySet(
            browse=bool(grant.can_browse),
            read=bool(grant.can_read),
            create=bool(grant.can_create),
            write=bool(grant.can_write),
            delete=bool(grant.can_delete),
            allow_project_root=is_project_eligible,
        )
        is_default_ws = (
            bool(grant.is_default_workspace)
            and grant.user_id == user_id
            and grant.root_kind not in NON_PROJECT_ROOT_KINDS
        )

        if root_path in merged:
            prev = merged[root_path]
            chosen_kind = (
                RootKind.WORKSPACE.value
                if RootKind.WORKSPACE.value in (prev.root_kind, grant.root_kind)
                else prev.root_kind
            )
            merged[root_path] = EffectiveRoot(
                path=root_path,
                display_name=prev.display_name or grant.display_name,
                root_kind=chosen_kind,
                is_default_workspace=prev.is_default_workspace or is_default_ws,
                capabilities=prev.capabilities.union(caps),
                grant_uuids=prev.grant_uuids + (grant.grant_uuid,),
            )
        else:
            merged[root_path] = EffectiveRoot(
                path=root_path,
                display_name=grant.display_name,
                root_kind=grant.root_kind,
                is_default_workspace=is_default_ws,
                capabilities=caps,
                grant_uuids=(grant.grant_uuid,),
            )

    sorted_roots = sorted(
        merged.values(),
        key=lambda r: (
            0 if r.is_default_workspace else 1,
            _ROOT_KIND_SORT_ORDER.get(r.root_kind, 99),
            str(r.path),
        ),
    )

    return PathAuthContext(
        user_id=user_id,
        is_active=is_active,
        is_superuser=is_superuser,
        mode="multi_user",
        effective_roots=tuple(sorted_roots),
        correlation_id=correlation_id,
    )


def build_worker_auth_context(
    db: Session,
    owner_user_id: Optional[int],
    *,
    task_id: Optional[str] = None,
) -> PathAuthContext:
    """Build a fresh PathAuthContext inside a Celery worker from persistent DB state."""
    user = None
    if owner_user_id is not None:
        user = db.query(models.User).filter(models.User.id == owner_user_id).first()
    return build_path_auth_context(db, user, correlation_id=task_id)


def authorize_analysis_task(
    db: Session,
    analysis: models.Analysis,
    *,
    require_write: bool = True,
    spectrum_ids: Optional[Sequence[int]] = None,
    task_id: Optional[str] = None,
    expected_owner_id: Optional[int] = None,
) -> PathAuthContext:
    """Build a fresh worker PathAuthContext and verify all analysis/spectrum paths.

    Must be called when a Celery task starts AND before sensitive file I/O so
    grant revocations or account deactivations take effect even for queued work.
    """
    project = analysis.project
    if project is None:
        raise PathAccessDeniedError(internal_reason="analysis_missing_project")
    if expected_owner_id is not None and project.user_id != expected_owner_id:
        raise PathAccessDeniedError(internal_reason="analysis_owner_mismatch")

    ctx = build_worker_auth_context(db, project.user_id, task_id=task_id)
    cap = PathCapability.WRITE if require_write else PathCapability.READ
    if not project.local_directory_path:
        raise PathAccessDeniedError(internal_reason="project_missing_directory")
    authorize_path(ctx, project.local_directory_path, cap, db=db)

    if analysis.results_path:
        authorize_path(ctx, analysis.results_path, cap, base_dir=project.local_directory_path, db=db)
    if analysis.log_path:
        authorize_path(ctx, analysis.log_path, cap, base_dir=project.local_directory_path, db=db)
    if ctx.is_multi_user and analysis.analysis_uuid:
        project_dir = authorize_path(ctx, project.local_directory_path, cap, db=db).canonical_path
        for run_dir in project_dir.glob(f"*_fitting/{analysis.analysis_uuid}"):
            assert_tree_confined(run_dir, project_dir)

    if spectrum_ids is not None:
        req_ids = list(dict.fromkeys(int(s) for s in spectrum_ids))
        spectra = (
            db.query(models.Spectrum)
            .filter(
                models.Spectrum.project_id == project.id,
                models.Spectrum.id.in_(req_ids),
            )
            .all()
        )
        if len(spectra) != len(req_ids):
            raise PathAccessDeniedError(internal_reason="foreign_spectrum_id_in_task")
    else:
        spectra = list(analysis.spectra or [])

    for spec in spectra:
        if spec.project_id != project.id:
            raise PathAccessDeniedError(internal_reason="spectrum_project_mismatch")
        for field in (
            "file_path",
            "peaklist_path",
            "list_path",
            "vclist_path",
            "vdlist_path",
            "f3list_path",
            "results_json_path",
            "peaktable_json_path",
        ):
            val = getattr(spec, field, None)
            if val:
                authorize_path(
                    ctx,
                    val,
                    PathCapability.READ,
                    base_dir=project.local_directory_path,
                    db=db,
                )

    return ctx


def authorize_job_task(
    db: Session,
    job: models.Job,
    *,
    require_write: bool = True,
    task_id: Optional[str] = None,
) -> PathAuthContext:
    """Build a fresh worker PathAuthContext and verify peak-fitting Job paths."""
    project = job.project
    if project is None:
        raise PathAccessDeniedError(internal_reason="job_missing_project")
    ctx = build_worker_auth_context(db, project.user_id, task_id=task_id)
    cap = PathCapability.WRITE if require_write else PathCapability.READ
    if not project.local_directory_path:
        raise PathAccessDeniedError(internal_reason="project_missing_directory")
    authorize_path(ctx, project.local_directory_path, cap, db=db)
    if job.log_path:
        authorize_path(ctx, job.log_path, cap, base_dir=project.local_directory_path, db=db)

    spectrum = job.spectrum
    if spectrum is not None:
        if spectrum.project_id != project.id:
            raise PathAccessDeniedError(internal_reason="job_spectrum_project_mismatch")
        for field in ("file_path", "peaklist_path"):
            val = getattr(spectrum, field, None)
            if val:
                authorize_path(
                    ctx,
                    val,
                    PathCapability.READ,
                    base_dir=project.local_directory_path,
                    db=db,
                )
    return ctx


def record_audit_event(
    db: Optional[Session],
    *,
    event_type: str,
    decision: str,
    actor_user_id: Optional[int] = None,
    subject_user_id: Optional[int] = None,
    path: Optional[str] = None,
    capability: Optional[str] = None,
    reason: Optional[str] = None,
    correlation_id: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
    commit: bool = False,
) -> Optional[models.PathAuditEvent]:
    """Persist a PathAuditEvent row (best-effort if db is None)."""
    if db is None:
        return None
    event = models.PathAuditEvent(
        actor_user_id=actor_user_id,
        subject_user_id=subject_user_id,
        event_type=event_type,
        path=path,
        capability=capability,
        decision=decision,
        reason=reason,
        correlation_id=correlation_id,
        details=details,
    )
    db.add(event)
    if commit:
        try:
            db.commit()
        except Exception:
            db.rollback()
            logger.exception("Failed to commit PathAuditEvent %s", event_type)
    return event


def _canonicalize_candidate(
    raw_path: Union[Path, str],
    *,
    mode: Literal["single_user", "multi_user"],
    base_dir: Optional[Union[Path, str]] = None,
) -> tuple[str, Path]:
    """Normalize and canonicalize a candidate path according to the active mode."""
    if raw_path is None:
        raise PathInvalidError("Path must not be empty")
    text = str(raw_path).strip()
    if not text:
        raise PathInvalidError("Path must not be empty")
    if "\0" in text:
        raise PathInvalidError("Invalid path characters")

    if mode == "single_user":
        expanded = os.path.expanduser(text)
        if not os.path.isabs(expanded) and base_dir:
            expanded = os.path.join(str(base_dir), expanded)
        c_path = to_container_path(expanded)
        if c_path and os.path.exists(c_path):
            resolved = Path(c_path).resolve()
        else:
            resolved = Path(expanded).resolve()
        return expanded, resolved

    # Multi-user mode: never expand '~' to service account home.
    if text.startswith("~"):
        raise PathAccessDeniedError(internal_reason="tilde_forbidden_in_multi_user")

    if not os.path.isabs(text):
        if not base_dir:
            raise PathAccessDeniedError(internal_reason="relative_path_without_base_dir")
        base_translated = translate_host_to_container_strict(base_dir)
        if not base_translated:
            raise PathAccessDeniedError(internal_reason="invalid_base_dir")
        base_resolved = Path(base_translated).resolve()
        joined = (base_resolved / text).resolve()
        try:
            joined.relative_to(base_resolved)
        except ValueError:
            raise PathAccessDeniedError(internal_reason="relative_traversal_outside_base_dir")
        return text, joined

    translated = translate_host_to_container_strict(text)
    if not translated:
        raise PathAccessDeniedError(internal_reason="translation_failed")
    resolved = Path(translated).resolve()
    return text, resolved


def match_effective_root(
    ctx: PathAuthContext,
    canonical_path: Path,
) -> Optional[EffectiveRoot]:
    """Return the most specific (deepest) effective root containing ``canonical_path``."""
    best: Optional[EffectiveRoot] = None
    best_depth = -1
    for root in ctx.effective_roots:
        try:
            canonical_path.relative_to(root.path)
        except ValueError:
            continue
        depth = len(root.path.parts)
        if depth > best_depth:
            best = root
            best_depth = depth
    return best


def is_within_effective_roots(ctx: PathAuthContext, canonical_path: Union[Path, str]) -> bool:
    """Whether an already-canonical path sits inside at least one effective root."""
    p = Path(canonical_path)
    return match_effective_root(ctx, p) is not None


def authorize_path(
    ctx: PathAuthContext,
    raw_path: Union[Path, str],
    capability: PathCapability,
    *,
    require_project_root: bool = False,
    must_exist: bool = False,
    base_dir: Optional[Union[Path, str]] = None,
    db: Optional[Session] = None,
    audit_denial: bool = True,
    enforce_roots_in_single_user: bool = False,
) -> AuthorizedPath:
    """Authorize a path operation against ``ctx``.

    Raises:
        PathInvalidError: empty or malformed path (HTTP 400).
        PathAccessDeniedError: outside roots, sensitive, or missing capability (HTTP 403).
        PathUnavailableError: granted in DB, but OS denies service account access (HTTP 403).
    """
    if ctx.is_multi_user and not ctx.is_active:
        if audit_denial:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(raw_path) if raw_path is not None else None,
                capability=capability.value,
                reason="inactive_or_missing_user",
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise PathAccessDeniedError(internal_reason="inactive_or_missing_user")

    try:
        raw_norm, canonical = _canonicalize_candidate(raw_path, mode=ctx.mode, base_dir=base_dir)
    except PathAccessDeniedError as exc:
        if audit_denial and ctx.is_multi_user:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(raw_path),
                capability=capability.value,
                reason=exc.internal_reason,
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise

    if is_sensitive_path(raw_norm) or is_sensitive_path(str(canonical)):
        if audit_denial and ctx.is_multi_user:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(canonical),
                capability=capability.value,
                reason="sensitive_path",
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise PathAccessDeniedError(internal_reason="sensitive_path")

    matched = match_effective_root(ctx, canonical)
    if matched is None:
        if not ctx.is_multi_user and not enforce_roots_in_single_user:
            # Explicit single-user compatibility mode for non-explorer routes
            # (e.g. local workstation / pytest tmp_path fixtures): sensitive-path
            # and normalization guards still ran above.
            synthetic_root = EffectiveRoot(
                path=canonical.parent if canonical.parent != canonical else canonical,
                display_name=None,
                root_kind=RootKind.WORKSPACE.value,
                is_default_workspace=False,
                capabilities=ALL_CAPABILITIES,
                grant_uuids=(),
            )
            return AuthorizedPath(
                canonical_path=canonical,
                matched_root=synthetic_root,
                capability=capability,
            )
        if audit_denial and ctx.is_multi_user:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(canonical),
                capability=capability.value,
                reason="outside_granted_roots",
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise PathAccessDeniedError(internal_reason="outside_granted_roots")

    if not matched.capabilities.allows(capability):
        if audit_denial and ctx.is_multi_user:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(canonical),
                capability=capability.value,
                reason=f"missing_capability:{capability.value}",
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise PathAccessDeniedError(internal_reason=f"missing_capability:{capability.value}")

    if require_project_root and not matched.can_host_projects:
        if audit_denial and ctx.is_multi_user:
            record_audit_event(
                db,
                event_type="access_denied",
                decision="deny",
                actor_user_id=ctx.user_id,
                subject_user_id=ctx.user_id,
                path=str(canonical),
                capability="project_root",
                reason="root_not_project_eligible",
                correlation_id=ctx.correlation_id,
                commit=True,
            )
        raise PathAccessDeniedError(internal_reason="root_not_project_eligible")

    if must_exist:
        try:
            exists = canonical.exists()
        except PermissionError:
            logger.warning("Service account lacks permission to stat granted path %s", canonical)
            raise PathUnavailableError(internal_reason="os_stat_permission_denied")
        if exists:
            if capability in (PathCapability.READ, PathCapability.BROWSE):
                needed = os.R_OK | (os.X_OK if canonical.is_dir() else 0)
            else:
                needed = os.W_OK | (os.X_OK if canonical.is_dir() else 0)
            if not os.access(canonical, needed):
                logger.warning(
                    "Service account lacks OS access (%s) to granted path %s",
                    capability.value,
                    canonical,
                )
                raise PathUnavailableError(internal_reason="os_access_denied")

    return AuthorizedPath(
        canonical_path=canonical,
        matched_root=matched,
        capability=capability,
    )


def authorize_existing_path(
    ctx: PathAuthContext,
    raw_path: Union[Path, str, None],
    capability: PathCapability,
    *,
    base_dir: Optional[Union[Path, str]] = None,
    db: Optional[Session] = None,
    audit_denial: bool = True,
    enforce_roots_in_single_user: bool = False,
) -> Optional[AuthorizedPath]:
    """Resolve and authorize a path that may need host/container mapping.

    In ``single_user`` mode, preserves legacy ``find_existing_path`` fallback
    before verifying containment. In ``multi_user`` mode, uses strict
    translation and fails closed without probing outside roots.
    """
    if not raw_path or not str(raw_path).strip():
        return None

    if ctx.mode == "single_user":
        found = find_existing_path(raw_path, str(base_dir) if base_dir else None)
        candidate = found or raw_path
        auth = authorize_path(
            ctx,
            candidate,
            capability,
            must_exist=False,
            base_dir=base_dir,
            db=db,
            audit_denial=audit_denial,
            enforce_roots_in_single_user=enforce_roots_in_single_user,
        )
        return auth if auth.canonical_path.exists() else None

    auth = authorize_path(
        ctx,
        raw_path,
        capability,
        must_exist=True,
        base_dir=base_dir,
        db=db,
        audit_denial=audit_denial,
    )
    return auth if auth.canonical_path.exists() else None


def check_authorized_exists(
    ctx: PathAuthContext,
    raw_path: Union[Path, str, None],
    capability: PathCapability = PathCapability.READ,
    *,
    base_dir: Optional[Union[Path, str]] = None,
) -> bool:
    """Silent existence check for UI metadata/properties. Never raises on denial."""
    if not raw_path or not str(raw_path).strip():
        return False
    try:
        auth = authorize_existing_path(
            ctx,
            raw_path,
            capability,
            base_dir=base_dir,
            audit_denial=False,
        )
        return auth is not None and auth.canonical_path.exists()
    except PathAuthError:
        return False
    except OSError:
        return False


def validate_clean_child_name(name: str) -> str:
    """Validate a single filename or subfolder name with no path separators."""
    cleaned = (name or "").strip()
    if (
        not cleaned
        or cleaned in (".", "..")
        or "/" in cleaned
        or "\\" in cleaned
        or "\0" in cleaned
        or os.path.basename(cleaned) != cleaned
    ):
        raise PathInvalidError("Invalid file or directory name")
    return cleaned


def authorize_child_path(
    ctx: PathAuthContext,
    parent_dir: Union[Path, str],
    child_relative: str,
    capability: PathCapability,
    *,
    db: Optional[Session] = None,
    single_component: bool = False,
) -> AuthorizedPath:
    """Authorize a child path strictly inside an authorized ``parent_dir``."""
    parent_auth = authorize_path(
        ctx,
        parent_dir,
        capability if capability != PathCapability.DELETE else PathCapability.DELETE,
        db=db,
    )
    if single_component:
        clean_rel = validate_clean_child_name(child_relative)
    else:
        if not child_relative or not child_relative.strip() or "\0" in child_relative:
            raise PathInvalidError("Invalid child path")
        if os.path.isabs(child_relative):
            raise PathAccessDeniedError(internal_reason="absolute_child_path_rejected")
        clean_rel = child_relative.strip()

    candidate = (parent_auth.canonical_path / clean_rel).resolve()
    try:
        candidate.relative_to(parent_auth.canonical_path)
    except ValueError:
        raise PathAccessDeniedError(internal_reason="child_escapes_parent")

    return authorize_path(ctx, candidate, capability, db=db)


# ---------------------------------------------------------------------------
# Descriptor-relative / symlink-hardened filesystem operations
# ---------------------------------------------------------------------------


def _fd_real_path(fd: int) -> Path:
    """The path the kernel actually opened, whatever symlinks were swapped meanwhile."""
    if hasattr(fcntl, "F_GETPATH"):  # macOS
        raw = fcntl.fcntl(fd, fcntl.F_GETPATH, bytes(1024))
        return Path(os.fsdecode(raw.rstrip(b"\0")))
    try:
        return Path(os.readlink(f"/proc/self/fd/{fd}"))
    except OSError as exc:
        raise PathUnavailableError(internal_reason="fd_path_unverifiable") from exc


def _open_dir_fd_nofollow(directory: Path) -> int:
    """Open an already-canonical directory and prove no component was swapped for a symlink.

    ``O_NOFOLLOW`` guards only the last component, so the opened descriptor's real path is
    compared with the authorized one.
    """
    flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(str(directory), flags)
    try:
        if _fd_real_path(fd) != Path(directory):
            raise PathAccessDeniedError(internal_reason="directory_changed_during_open")
    except BaseException:
        os.close(fd)
        raise
    return fd


def _open_canonical(canonical: Path, mode: str) -> int:
    """Open a canonical regular file relative to its verified parent directory.

    A write never truncates before the descriptor is known to be a regular file.
    """
    flags = getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    if mode == "r":
        flags |= os.O_RDONLY
    else:
        flags |= os.O_WRONLY | os.O_CREAT | (os.O_APPEND if mode == "a" else 0)
    dir_fd = _open_dir_fd_nofollow(canonical.parent)
    try:
        try:
            fd = os.open(canonical.name, flags, 0o644, dir_fd=dir_fd)
        except OSError as exc:
            if exc.errno in (errno.ELOOP, errno.ENXIO):
                raise PathAccessDeniedError(internal_reason="leaf_is_link_or_pipe") from exc
            raise
    finally:
        os.close(dir_fd)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise PathAccessDeniedError(internal_reason="not_a_regular_file")
        if mode == "w":
            os.ftruncate(fd, 0)
    except BaseException:
        os.close(fd)
        raise
    return fd


def _split_mode(mode: str) -> tuple[str, bool]:
    base = mode.replace("b", "").replace("t", "")
    if base not in ("r", "w", "a"):
        raise ValueError(f"Unsupported file mode {mode!r}")
    return base, "b" in mode


def open_beneath(
    root: Union[Path, str],
    path: Union[Path, str],
    mode: str = "r",
    *,
    encoding: Optional[str] = None,
    errors: Optional[str] = None,
) -> IO[Any]:
    """``open()`` for a file that must really live below ``root`` (symlinks out are denied)."""
    base, binary = _split_mode(mode)
    root_real = Path(root).resolve()
    canonical = Path(path).resolve()
    if canonical == root_real or not canonical.is_relative_to(root_real):
        raise PathAccessDeniedError(internal_reason="file_outside_directory")
    fd = _open_canonical(canonical, base)
    if binary:
        return os.fdopen(fd, mode)
    return os.fdopen(fd, mode, encoding=encoding, errors=errors)


def open_project_file(
    project: models.Project,
    path: Union[Path, str],
    mode: str = "r",
    *,
    encoding: Optional[str] = None,
    errors: Optional[str] = None,
) -> IO[Any]:
    """``open()`` for a file of ``project`` (configs, logs, results).

    With a multi-user context bound to the project, the path is authorized and must lie below
    the project directory. Without one (single-user mode) it is a plain ``open``.
    """
    ctx: Optional[PathAuthContext] = getattr(project, "_path_auth_ctx", None)
    if ctx is None or not ctx.is_multi_user:
        return open(path, mode, encoding=encoding, errors=errors)
    capability = PathCapability.READ if _split_mode(mode)[0] == "r" else PathCapability.WRITE
    root = authorize_path(ctx, project.local_directory_path, capability).canonical_path
    canonical = authorize_path(ctx, path, capability).canonical_path
    return open_beneath(root, canonical, mode, encoding=encoding, errors=errors)


def replace_project_file(project: models.Project, path: Union[Path, str], text: str) -> None:
    """Write a file of ``project`` so that it holds either the old or the new text, never a part.

    The text goes to a temporary file beside the target, which then takes its place. Paths are
    authorized as in :func:`open_project_file`.
    """
    ctx: Optional[PathAuthContext] = getattr(project, "_path_auth_ctx", None)
    canonical = Path(path).resolve()
    new_file_mode = 0o666  # less the umask, as open() does
    if ctx is not None and ctx.is_multi_user:
        root = authorize_path(ctx, project.local_directory_path, PathCapability.WRITE).canonical_path
        canonical = authorize_path(ctx, path, PathCapability.WRITE).canonical_path
        if canonical == root or not canonical.is_relative_to(root):
            raise PathAccessDeniedError(internal_reason="file_outside_directory")
        new_file_mode = 0o644

    tmp_name = f".{canonical.name}.{uuid.uuid4().hex}.tmp"
    dir_fd = _open_dir_fd_nofollow(canonical.parent)
    try:
        try:
            current = os.stat(canonical.name, dir_fd=dir_fd, follow_symlinks=False)
        except FileNotFoundError:
            current = None
        if current is not None and not stat.S_ISREG(current.st_mode):
            raise PathAccessDeniedError(internal_reason="not_a_regular_file")
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(tmp_name, flags, new_file_mode, dir_fd=dir_fd)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                if current is not None:
                    try:
                        os.fchmod(handle.fileno(), stat.S_IMODE(current.st_mode))
                    except PermissionError:
                        pass  # some network and Windows drives have no modes to keep
                handle.write(text)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, canonical.name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
        except BaseException:
            try:
                os.unlink(tmp_name, dir_fd=dir_fd)
            except FileNotFoundError:
                pass
            raise
    finally:
        os.close(dir_fd)


def assert_tree_confined(directory: Union[Path, str], root: Union[Path, str]) -> None:
    """Deny if ``directory`` or any symlink below it leads outside ``root``.

    Run folders are readable by parsers, ChemEx and the exporters, all of which follow links.
    """
    root_real = Path(root).resolve()
    if not Path(directory).resolve().is_relative_to(root_real):
        raise PathAccessDeniedError(internal_reason="directory_outside_project")
    for parent, dirs, files in os.walk(directory):
        for name in dirs + files:
            entry = os.path.join(parent, name)
            if os.path.islink(entry) and not Path(entry).resolve().is_relative_to(root_real):
                logger.warning("Symlink %s leads outside %s", entry, root_real)
                raise PathAccessDeniedError(internal_reason="symlink_outside_project")


def copy_beneath(root: Union[Path, str], src: Union[Path, str], dst: Union[Path, str]) -> None:
    """Copy a file or directory tree with both ends confined to ``root``."""
    src_p, dst_p = Path(src), Path(dst)
    if src_p.is_dir():
        assert_tree_confined(src_p, root)
        dst_p.mkdir(parents=True, exist_ok=True)
        for child in src_p.iterdir():
            copy_beneath(root, child, dst_p / child.name)
        return
    with open_beneath(root, src_p, "rb") as fin, open_beneath(root, dst_p, "wb") as fout:
        shutil.copyfileobj(fin, fout)


def safe_mkdir(
    ctx: PathAuthContext,
    parent_dir: Union[Path, str],
    name: str,
    *,
    require_project_root: bool = False,
    db: Optional[Session] = None,
    enforce_roots_in_single_user: bool = False,
) -> Path:
    """Create a single child directory inside an authorized parent using dir_fd."""
    clean_name = validate_clean_child_name(name)
    parent_auth = authorize_path(
        ctx,
        parent_dir,
        PathCapability.CREATE,
        require_project_root=require_project_root,
        must_exist=True,
        db=db,
        enforce_roots_in_single_user=enforce_roots_in_single_user,
    )
    if not parent_auth.canonical_path.is_dir():
        raise PathInvalidError("Parent directory does not exist")

    child_candidate = parent_auth.canonical_path / clean_name
    # Re-authorize the child path too (covers nested restrictive grants & sensitive names).
    child_auth = authorize_path(
        ctx,
        child_candidate,
        PathCapability.CREATE,
        require_project_root=require_project_root,
        db=db,
        enforce_roots_in_single_user=enforce_roots_in_single_user,
    )

    dir_fd = _open_dir_fd_nofollow(parent_auth.canonical_path)
    try:
        os.mkdir(clean_name, mode=0o755, dir_fd=dir_fd)
    except PermissionError:
        raise PathUnavailableError(internal_reason="os_mkdir_permission_denied")
    finally:
        os.close(dir_fd)

    return child_auth.canonical_path


def safe_open_read(
    ctx: PathAuthContext,
    raw_path: Union[Path, str],
    *,
    binary: bool = True,
    encoding: str = "utf-8",
    errors: str = "strict",
    db: Optional[Session] = None,
    enforce_roots_in_single_user: bool = False,
) -> IO[Any]:
    """Open an authorized file for reading, verifying the opened fd stays inside roots."""
    auth = authorize_path(
        ctx,
        raw_path,
        PathCapability.READ,
        must_exist=True,
        db=db,
        enforce_roots_in_single_user=enforce_roots_in_single_user,
    )
    try:
        fd = _open_canonical(auth.canonical_path, "r")
    except PermissionError:
        raise PathUnavailableError(internal_reason="os_open_read_permission_denied")

    mode = "rb" if binary else "r"
    if binary:
        return os.fdopen(fd, mode)
    return os.fdopen(fd, mode, encoding=encoding, errors=errors)


def safe_open_write(
    ctx: PathAuthContext,
    raw_path: Union[Path, str],
    *,
    binary: bool = True,
    encoding: str = "utf-8",
    db: Optional[Session] = None,
) -> IO[Any]:
    """Open an authorized file for writing with O_NOFOLLOW to prevent symlink overwrites."""
    auth = authorize_path(ctx, raw_path, PathCapability.WRITE, db=db)
    if not auth.canonical_path.parent.is_dir():
        raise PathInvalidError("Parent directory does not exist")
    try:
        fd = _open_canonical(auth.canonical_path, "w")
    except PermissionError:
        raise PathUnavailableError(internal_reason="os_open_write_permission_denied")

    if binary:
        return os.fdopen(fd, "wb")
    return os.fdopen(fd, "w", encoding=encoding)


def safe_delete_file(
    ctx: PathAuthContext,
    raw_path: Union[Path, str],
    *,
    within_dir: Optional[Union[Path, str]] = None,
    db: Optional[Session] = None,
) -> bool:
    """Delete a single authorized file without following symlinks on the leaf."""
    auth = authorize_path(ctx, raw_path, PathCapability.DELETE, db=db)
    if within_dir is not None:
        within_auth = authorize_path(ctx, within_dir, PathCapability.DELETE, db=db)
        try:
            auth.canonical_path.relative_to(within_auth.canonical_path)
        except ValueError:
            raise PathAccessDeniedError(internal_reason="delete_outside_boundary")

    if auth.canonical_path == auth.matched_root.path:
        raise PathAccessDeniedError(internal_reason="cannot_delete_grant_root")

    if not auth.canonical_path.exists():
        return False
    if not auth.canonical_path.is_file():
        return False

    dir_fd = _open_dir_fd_nofollow(auth.canonical_path.parent)
    try:
        os.unlink(auth.canonical_path.name, dir_fd=dir_fd)
        return True
    except FileNotFoundError:
        return False
    except PermissionError:
        raise PathUnavailableError(internal_reason="os_unlink_permission_denied")
    finally:
        os.close(dir_fd)


def safe_delete_tree(
    ctx: PathAuthContext,
    raw_path: Union[Path, str],
    *,
    within_dir: Optional[Union[Path, str]] = None,
    db: Optional[Session] = None,
) -> bool:
    """Recursively delete an authorized directory strictly inside a granted root."""
    auth = authorize_path(ctx, raw_path, PathCapability.DELETE, db=db)
    if auth.canonical_path == auth.matched_root.path:
        raise PathAccessDeniedError(internal_reason="cannot_delete_grant_root")

    if within_dir is not None:
        within_auth = authorize_path(ctx, within_dir, PathCapability.DELETE, db=db)
        try:
            auth.canonical_path.relative_to(within_auth.canonical_path)
        except ValueError:
            raise PathAccessDeniedError(internal_reason="rmtree_outside_boundary")

    if not auth.canonical_path.exists() or not auth.canonical_path.is_dir():
        return False
    if auth.canonical_path.is_symlink():
        raise PathAccessDeniedError(internal_reason="refusing_rmtree_on_symlink")

    dir_fd = _open_dir_fd_nofollow(auth.canonical_path.parent)
    try:
        shutil.rmtree(auth.canonical_path.name, dir_fd=dir_fd)
        return True
    except PermissionError:
        raise PathUnavailableError(internal_reason="os_rmtree_permission_denied")
    finally:
        os.close(dir_fd)
