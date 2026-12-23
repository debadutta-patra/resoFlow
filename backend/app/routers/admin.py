from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from .. import database, models, schemas, security
from ..services.path_auth import (
    NON_PROJECT_ROOT_KINDS,
    PathAuthError,
    VALID_ROOT_KINDS,
    build_path_auth_context,
    canonicalize_grant_root,
    record_audit_event,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _serialize_grant(grant: models.PathGrant) -> schemas.PathGrantResponse:
    return schemas.PathGrantResponse(
        id=grant.id,
        grant_uuid=grant.grant_uuid,
        user_id=grant.user_id,
        group_id=grant.group_id,
        user_email=grant.user.email if grant.user else None,
        group_name=grant.group.name if grant.group else None,
        root_path=grant.root_path,
        display_name=grant.display_name,
        root_kind=grant.root_kind,
        can_browse=grant.can_browse,
        can_read=grant.can_read,
        can_create=grant.can_create,
        can_write=grant.can_write,
        can_delete=grant.can_delete,
        allow_project_root=grant.allow_project_root,
        is_default_workspace=grant.is_default_workspace,
        is_active=grant.is_active,
        expires_at=grant.expires_at,
        granted_by_user_id=grant.granted_by_user_id,
        revoked_by_user_id=grant.revoked_by_user_id,
        revoked_at=grant.revoked_at,
        notes=grant.notes,
        created_at=grant.created_at,
        updated_at=grant.updated_at,
    )


def _serialize_group(group: models.PathGroup) -> schemas.PathGroupResponse:
    return schemas.PathGroupResponse(
        id=group.id,
        name=group.name,
        description=group.description,
        external_group_id=group.external_group_id,
        created_at=group.created_at,
        members=[
            schemas.PathGroupMemberInfo(id=m.id, email=m.email, full_name=m.full_name)
            for m in (group.members or [])
        ],
    )


def _validate_grant_policy(
    *,
    user_id: Optional[int],
    group_id: Optional[int],
    root_kind: str,
    can_create: bool,
    can_write: bool,
    allow_project_root: bool,
    is_default_workspace: bool,
) -> None:
    if (user_id is None) == (group_id is None):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Exactly one of user_id or group_id must be specified.",
        )
    if root_kind not in VALID_ROOT_KINDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid root_kind '{root_kind}'. Allowed: {', '.join(sorted(VALID_ROOT_KINDS))}",
        )
    if is_default_workspace:
        if group_id is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Default workspace cannot be assigned to a group grant.",
            )
        if root_kind in NON_PROJECT_ROOT_KINDS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Root kind '{root_kind}' cannot be the default durable project workspace.",
            )
        if not (can_create and can_write):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Default workspace must grant create and write capabilities.",
            )
    if allow_project_root and root_kind in NON_PROJECT_ROOT_KINDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Root kind '{root_kind}' cannot host durable projects.",
        )


# ---------------------------------------------------------------------------
# User management
# ---------------------------------------------------------------------------


@router.get("/users", response_model=List[schemas.User])
def read_users(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Retrieve users. Only accessible by superusers."""
    return db.query(models.User).offset(skip).limit(limit).all()


@router.put("/users/{user_id}/status", response_model=schemas.User)
def update_user_status(
    user_id: int,
    user_update: schemas.UserUpdate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Update a user's active or superuser status. Only accessible by superusers."""
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user_update.is_superuser is not None:
        if current_user.id == user_id and current_user.is_superuser and not user_update.is_superuser:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote yourself from superuser status.",
            )
        if bool(user.is_superuser) != user_update.is_superuser:
            record_audit_event(
                db,
                event_type="user_promoted" if user_update.is_superuser else "user_demoted",
                decision="mutated",
                actor_user_id=current_user.id,
                subject_user_id=user.id,
                details={"is_superuser": user_update.is_superuser},
            )
        user.is_superuser = user_update.is_superuser

    if user_update.is_active is not None:
        if current_user.id == user_id and not user_update.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot deactivate your own account.",
            )
        prev_active = user.is_active
        user.is_active = user_update.is_active
        if not user_update.is_active:
            user.token_version = int(user.token_version or 1) + 1
        if prev_active != user_update.is_active:
            record_audit_event(
                db,
                event_type="user_deactivated" if not user_update.is_active else "user_activated",
                decision="mutated",
                actor_user_id=current_user.id,
                subject_user_id=user.id,
                details={"is_active": user_update.is_active},
            )

    db.commit()
    db.refresh(user)
    return user


@router.patch("/users/{user_id}/principal", response_model=schemas.User)
def update_user_principal(
    user_id: int,
    payload: schemas.UserPrincipalUpdate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Set or clear a user's administrator-managed external principal mapping."""
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    cleaned = (payload.external_principal or "").strip() or None
    if cleaned is not None:
        conflict = (
            db.query(models.User)
            .filter(models.User.external_principal == cleaned, models.User.id != user_id)
            .first()
        )
        if conflict:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="External principal is already assigned to another user.",
            )

    old_principal = user.external_principal
    user.external_principal = cleaned
    record_audit_event(
        db,
        event_type="principal_updated",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=user.id,
        details={"old_principal": old_principal, "new_principal": cleaned},
    )
    db.commit()
    db.refresh(user)
    return user


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Delete a user. Only accessible by superusers."""
    if current_user.id == user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own account.",
        )

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    record_audit_event(
        db,
        event_type="user_deleted",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=None,
        details={"deleted_user_id": user.id, "deleted_email": user.email},
    )
    db.delete(user)
    db.commit()
    return None


@router.put("/users/{user_id}/password", response_model=schemas.User)
def change_user_password(
    user_id: int,
    password_update: schemas.UserPasswordUpdate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Change a user's password. Only accessible by superusers."""
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    try:
        user.hashed_password = security.get_password_hash(password_update.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    user.token_version = int(user.token_version or 1) + 1
    record_audit_event(
        db,
        event_type="password_changed",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=user.id,
    )
    db.commit()
    db.refresh(user)
    return user


@router.get("/users/{user_id}/effective-roots", response_model=List[schemas.EffectiveRootResponse])
def get_user_effective_roots(
    user_id: int,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Inspect the effective canonical roots currently authorized for a user."""
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    ctx = build_path_auth_context(db, user)
    return [
        schemas.EffectiveRootResponse(
            path=str(r.path),
            display_name=r.display_name,
            root_kind=r.root_kind,
            is_default_workspace=r.is_default_workspace,
            can_host_projects=r.can_host_projects,
            capabilities=r.capabilities.to_dict(),
            grant_uuids=list(r.grant_uuids),
        )
        for r in ctx.effective_roots
    ]


# ---------------------------------------------------------------------------
# Path grants
# ---------------------------------------------------------------------------


@router.get("/grants", response_model=List[schemas.PathGrantResponse])
def list_path_grants(
    user_id: Optional[int] = Query(None),
    group_id: Optional[int] = Query(None),
    include_inactive: bool = Query(False),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """List path grants, optionally filtered by user, group, or active state."""
    q = db.query(models.PathGrant)
    if user_id is not None:
        q = q.filter(models.PathGrant.user_id == user_id)
    if group_id is not None:
        q = q.filter(models.PathGrant.group_id == group_id)
    if not include_inactive:
        q = q.filter(models.PathGrant.is_active.is_(True), models.PathGrant.revoked_at.is_(None))
    grants = q.order_by(models.PathGrant.created_at.desc()).all()
    return [_serialize_grant(g) for g in grants]


@router.post("/grants", response_model=schemas.PathGrantResponse, status_code=status.HTTP_201_CREATED)
def create_path_grant(
    payload: schemas.PathGrantCreate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Create a new explicit path grant for a user or group."""
    allow_project = payload.allow_project_root or payload.is_default_workspace
    _validate_grant_policy(
        user_id=payload.user_id,
        group_id=payload.group_id,
        root_kind=payload.root_kind,
        can_create=payload.can_create,
        can_write=payload.can_write,
        allow_project_root=allow_project,
        is_default_workspace=payload.is_default_workspace,
    )

    if payload.user_id is not None:
        target_user = db.query(models.User).filter(models.User.id == payload.user_id).first()
        if not target_user:
            raise HTTPException(status_code=404, detail="Target user not found")
    else:
        target_group = db.query(models.PathGroup).filter(models.PathGroup.id == payload.group_id).first()
        if not target_group:
            raise HTTPException(status_code=404, detail="Target group not found")

    try:
        canonical_root = str(canonicalize_grant_root(payload.root_path))
    except PathAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.user_message)

    # Only one active default workspace per user
    if payload.is_default_workspace and payload.user_id is not None:
        db.query(models.PathGrant).filter(
            models.PathGrant.user_id == payload.user_id,
            models.PathGrant.is_default_workspace.is_(True),
            models.PathGrant.is_active.is_(True),
        ).update({"is_default_workspace": False})

    grant = models.PathGrant(
        user_id=payload.user_id,
        group_id=payload.group_id,
        root_path=canonical_root,
        display_name=(payload.display_name or "").strip() or None,
        root_kind=payload.root_kind,
        can_browse=payload.can_browse,
        can_read=payload.can_read,
        can_create=payload.can_create,
        can_write=payload.can_write,
        can_delete=payload.can_delete,
        allow_project_root=allow_project,
        is_default_workspace=payload.is_default_workspace,
        is_active=True,
        expires_at=payload.expires_at,
        granted_by_user_id=current_user.id,
        notes=payload.notes,
    )
    db.add(grant)
    db.flush()

    record_audit_event(
        db,
        event_type="grant_created",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=payload.user_id,
        path=canonical_root,
        details={
            "grant_uuid": grant.grant_uuid,
            "group_id": payload.group_id,
            "root_kind": grant.root_kind,
            "capabilities": {
                "browse": grant.can_browse,
                "read": grant.can_read,
                "create": grant.can_create,
                "write": grant.can_write,
                "delete": grant.can_delete,
                "allow_project_root": grant.allow_project_root,
                "is_default_workspace": grant.is_default_workspace,
            },
        },
    )
    db.commit()
    db.refresh(grant)
    return _serialize_grant(grant)


@router.patch("/grants/{grant_uuid}", response_model=schemas.PathGrantResponse)
def update_path_grant(
    grant_uuid: str,
    payload: schemas.PathGrantUpdate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Update capabilities or lifecycle state on an existing path grant."""
    grant = db.query(models.PathGrant).filter(models.PathGrant.grant_uuid == grant_uuid).first()
    if not grant:
        raise HTTPException(status_code=404, detail="Path grant not found")

    update_data = payload.model_dump(exclude_unset=True)
    new_root_kind = update_data.get("root_kind", grant.root_kind)
    new_can_create = update_data.get("can_create", grant.can_create)
    new_can_write = update_data.get("can_write", grant.can_write)
    new_is_default_ws = update_data.get("is_default_workspace", grant.is_default_workspace)
    new_allow_project = update_data.get("allow_project_root", grant.allow_project_root) or new_is_default_ws

    _validate_grant_policy(
        user_id=grant.user_id,
        group_id=grant.group_id,
        root_kind=new_root_kind,
        can_create=new_can_create,
        can_write=new_can_write,
        allow_project_root=new_allow_project,
        is_default_workspace=new_is_default_ws,
    )

    if new_is_default_ws and grant.user_id is not None:
        db.query(models.PathGrant).filter(
            models.PathGrant.user_id == grant.user_id,
            models.PathGrant.id != grant.id,
            models.PathGrant.is_default_workspace.is_(True),
        ).update({"is_default_workspace": False})

    for key, value in update_data.items():
        setattr(grant, key, value)
    grant.allow_project_root = new_allow_project

    if update_data.get("is_active") is False and grant.revoked_at is None:
        grant.revoked_at = datetime.now(timezone.utc)
        grant.revoked_by_user_id = current_user.id
    elif update_data.get("is_active") is True:
        grant.revoked_at = None
        grant.revoked_by_user_id = None

    record_audit_event(
        db,
        event_type="grant_updated",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=grant.user_id,
        path=grant.root_path,
        details={"grant_uuid": grant.grant_uuid, "group_id": grant.group_id, "changes": update_data},
    )
    db.commit()
    db.refresh(grant)
    return _serialize_grant(grant)


@router.delete("/grants/{grant_uuid}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_path_grant(
    grant_uuid: str,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Revoke an active path grant immediately (soft-revoke for audit history)."""
    grant = db.query(models.PathGrant).filter(models.PathGrant.grant_uuid == grant_uuid).first()
    if not grant:
        raise HTTPException(status_code=404, detail="Path grant not found")

    grant.is_active = False
    grant.is_default_workspace = False
    grant.revoked_at = datetime.now(timezone.utc)
    grant.revoked_by_user_id = current_user.id

    record_audit_event(
        db,
        event_type="grant_revoked",
        decision="mutated",
        actor_user_id=current_user.id,
        subject_user_id=grant.user_id,
        path=grant.root_path,
        details={"grant_uuid": grant.grant_uuid, "group_id": grant.group_id},
    )
    db.commit()
    return None


# ---------------------------------------------------------------------------
# Path groups & membership
# ---------------------------------------------------------------------------


@router.get("/groups", response_model=List[schemas.PathGroupResponse])
def list_path_groups(
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    groups = db.query(models.PathGroup).order_by(models.PathGroup.name.asc()).all()
    return [_serialize_group(g) for g in groups]


@router.post("/groups", response_model=schemas.PathGroupResponse, status_code=status.HTTP_201_CREATED)
def create_path_group(
    payload: schemas.PathGroupCreate,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name must not be empty")
    if db.query(models.PathGroup).filter(models.PathGroup.name == name).first():
        raise HTTPException(status_code=409, detail="Group name already exists")

    ext_id = (payload.external_group_id or "").strip() or None
    if ext_id and db.query(models.PathGroup).filter(models.PathGroup.external_group_id == ext_id).first():
        raise HTTPException(status_code=409, detail="External group ID already exists")

    group = models.PathGroup(
        name=name,
        description=(payload.description or "").strip() or None,
        external_group_id=ext_id,
    )
    db.add(group)
    db.flush()
    record_audit_event(
        db,
        event_type="group_created",
        decision="mutated",
        actor_user_id=current_user.id,
        details={"group_id": group.id, "name": group.name, "external_group_id": ext_id},
    )
    db.commit()
    db.refresh(group)
    return _serialize_group(group)


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_path_group(
    group_id: int,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    group = db.query(models.PathGroup).filter(models.PathGroup.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    record_audit_event(
        db,
        event_type="group_deleted",
        decision="mutated",
        actor_user_id=current_user.id,
        details={"group_id": group.id, "name": group.name},
    )
    db.delete(group)
    db.commit()
    return None


@router.post("/groups/{group_id}/members/{user_id}", response_model=schemas.PathGroupResponse)
def add_group_member(
    group_id: int,
    user_id: int,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    group = db.query(models.PathGroup).filter(models.PathGroup.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    existing = (
        db.query(models.UserPathGroup)
        .filter(models.UserPathGroup.group_id == group_id, models.UserPathGroup.user_id == user_id)
        .first()
    )
    if not existing:
        db.add(
            models.UserPathGroup(
                user_id=user_id,
                group_id=group_id,
                added_by_user_id=current_user.id,
            )
        )
        record_audit_event(
            db,
            event_type="group_member_added",
            decision="mutated",
            actor_user_id=current_user.id,
            subject_user_id=user_id,
            details={"group_id": group.id, "group_name": group.name},
        )
        db.commit()
    db.refresh(group)
    return _serialize_group(group)


@router.delete("/groups/{group_id}/members/{user_id}", response_model=schemas.PathGroupResponse)
def remove_group_member(
    group_id: int,
    user_id: int,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    group = db.query(models.PathGroup).filter(models.PathGroup.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    membership = (
        db.query(models.UserPathGroup)
        .filter(models.UserPathGroup.group_id == group_id, models.UserPathGroup.user_id == user_id)
        .first()
    )
    if membership:
        db.delete(membership)
        record_audit_event(
            db,
            event_type="group_member_removed",
            decision="mutated",
            actor_user_id=current_user.id,
            subject_user_id=user_id,
            details={"group_id": group.id, "group_name": group.name},
        )
        db.commit()
    db.refresh(group)
    return _serialize_group(group)


# ---------------------------------------------------------------------------
# Audit log
# ---------------------------------------------------------------------------


@router.get("/audit/paths", response_model=List[schemas.PathAuditEventResponse])
def list_path_audit_events(
    event_type: Optional[str] = Query(None),
    actor_user_id: Optional[int] = Query(None),
    subject_user_id: Optional[int] = Query(None),
    decision: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_active_superuser),
):
    """Query the path authorization and grant lifecycle audit trail."""
    q = db.query(models.PathAuditEvent)
    if event_type:
        q = q.filter(models.PathAuditEvent.event_type == event_type)
    if actor_user_id is not None:
        q = q.filter(models.PathAuditEvent.actor_user_id == actor_user_id)
    if subject_user_id is not None:
        q = q.filter(models.PathAuditEvent.subject_user_id == subject_user_id)
    if decision:
        q = q.filter(models.PathAuditEvent.decision == decision)
    return (
        q.order_by(models.PathAuditEvent.created_at.desc(), models.PathAuditEvent.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
