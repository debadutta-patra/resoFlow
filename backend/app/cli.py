"""resoFlow Admin CLI utilities.

Usage:
    python -m app.cli rebuild-bundles [--all | --project <uuid> | --analysis <uuid>] [--force]
    python -m app.cli grants list [--user <email>] [--group <name>] [--include-inactive]
    python -m app.cli grants add (--user <email> | --group <name>) --root <path> --kind <kind> [--caps browse,read,...] [--default-workspace] [--allow-project-root]
    python -m app.cli grants revoke <grant_uuid>
    python -m app.cli groups {list,create,add-member,remove-member} ...
    python -m app.cli users set-principal <email> <principal>
    python -m app.cli audit-legacy-paths
"""

from __future__ import annotations

import argparse
import getpass
import json
import logging
import sys
from datetime import datetime, timezone
from pathlib import Path

from . import database, models, schemas
from .services.path_auth import (
    NON_PROJECT_ROOT_KINDS,
    PathAuthError,
    PathCapability,
    VALID_ROOT_KINDS,
    authorize_path,
    build_path_auth_context,
    canonicalize_grant_root,
    record_audit_event,
)
from .services.results_bundle.ingest import ingest_results
from .services.results_bundle.store import is_bundle_valid
from .services.results_bundle.tasks import _resolve_run_dir

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("resoflow.cli")


def rebuild_bundles(
    all_runs: bool = False,
    project_uuid: str | None = None,
    analysis_uuid: str | None = None,
    force: bool = False,
) -> int:
    """Rebuild results bundles in bulk across the database."""
    db = next(database.get_db())
    try:
        query = db.query(models.Analysis)
        if analysis_uuid:
            query = query.filter(models.Analysis.analysis_uuid == analysis_uuid)
        elif project_uuid:
            project = db.query(models.Project).filter(models.Project.project_uuid == project_uuid).first()
            if not project:
                logger.error("Project %s not found", project_uuid)
                return 1
            query = query.filter(models.Analysis.project_id == project.id)
        elif not all_runs:
            logger.error("Must specify --all, --project <uuid>, or --analysis <uuid>")
            return 1

        analyses = query.all()
        logger.info("Found %d analyses to process", len(analyses))

        succeeded = 0
        skipped = 0
        failed = 0

        for a in analyses:
            if a.status in ("RUNNING", "PENDING"):
                logger.info("Skipping in-flight analysis %s", a.analysis_uuid)
                skipped += 1
                continue

            try:
                run_dir = _resolve_run_dir(a)
                if not run_dir.exists():
                    logger.warning("Directory for analysis %s does not exist: %s", a.analysis_uuid, run_dir)
                    skipped += 1
                    continue

                if not force and is_bundle_valid(run_dir):
                    logger.info("Analysis %s already has valid bundle (use --force to rebuild)", a.analysis_uuid)
                    skipped += 1
                    continue

                logger.info("Ingesting bundle for %s (%s)...", a.analysis_uuid, a.name)
                meta = ingest_results(
                    run_dir=run_dir,
                    analysis_uuid=a.analysis_uuid,
                    chemex_version=a.chemex_version,
                    analysis_name=a.name,
                    analysis_type=a.analysis_type or "CEST",
                )
                a.bundle_status = "VALID"
                a.summary_redchi = meta.get("summary_redchi")
                a.summary_n_residues = meta.get("summary_n_residues")
                db.commit()
                succeeded += 1
            except Exception as exc:
                logger.exception("Failed rebuilding bundle for %s: %s", a.analysis_uuid, exc)
                a.bundle_status = "ERROR"
                db.commit()
                failed += 1

        logger.info("Rebuild complete: %d succeeded, %d skipped, %d failed", succeeded, skipped, failed)
        return 0 if failed == 0 else 1
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Path-scoping CLI helpers
# ---------------------------------------------------------------------------


def _parse_caps(caps_str: str) -> set[str]:
    valid = {"browse", "read", "create", "write", "delete"}
    parsed = {c.strip().lower() for c in caps_str.split(",") if c.strip()}
    unknown = parsed - valid
    if unknown:
        raise ValueError(f"Unknown capability(ies): {', '.join(sorted(unknown))}")
    return parsed


def cli_grants_list(user_email: str | None, group_name: str | None, include_inactive: bool) -> int:
    db = next(database.get_db())
    try:
        q = db.query(models.PathGrant)
        if user_email:
            user = db.query(models.User).filter(models.User.email == user_email).first()
            if not user:
                logger.error("User %s not found", user_email)
                return 1
            q = q.filter(models.PathGrant.user_id == user.id)
        if group_name:
            group = db.query(models.PathGroup).filter(models.PathGroup.name == group_name).first()
            if not group:
                logger.error("Group %s not found", group_name)
                return 1
            q = q.filter(models.PathGrant.group_id == group.id)
        if not include_inactive:
            q = q.filter(models.PathGrant.is_active.is_(True), models.PathGrant.revoked_at.is_(None))
        rows = q.order_by(models.PathGrant.id.asc()).all()
        for g in rows:
            subject = f"user:{g.user.email}" if g.user else f"group:{g.group.name}"
            caps = [
                c
                for c, enabled in (
                    ("browse", g.can_browse),
                    ("read", g.can_read),
                    ("create", g.can_create),
                    ("write", g.can_write),
                    ("delete", g.can_delete),
                    ("project_root", g.allow_project_root),
                    ("default_ws", g.is_default_workspace),
                )
                if enabled
            ]
            status_tag = "ACTIVE" if (g.is_active and g.revoked_at is None) else "REVOKED"
            print(f"{g.grant_uuid}  {status_tag:7s}  {subject:30s}  [{g.root_kind}]  {g.root_path}  ({','.join(caps)})")
        return 0
    finally:
        db.close()


def cli_grants_add(
    *,
    user_email: str | None,
    group_name: str | None,
    root_path: str,
    root_kind: str,
    caps_str: str,
    display_name: str | None,
    allow_project_root: bool,
    default_workspace: bool,
    notes: str | None,
) -> int:
    if (user_email is None) == (group_name is None):
        logger.error("Specify exactly one of --user or --group")
        return 1
    if root_kind not in VALID_ROOT_KINDS:
        logger.error("Invalid --kind %s; expected one of %s", root_kind, sorted(VALID_ROOT_KINDS))
        return 1
    try:
        caps = _parse_caps(caps_str)
        canonical_root = str(canonicalize_grant_root(root_path))
    except (ValueError, PathAuthError) as exc:
        logger.error("%s", exc)
        return 1

    if default_workspace and (group_name is not None or root_kind in NON_PROJECT_ROOT_KINDS):
        logger.error("--default-workspace requires a user grant and cannot use scratch/public")
        return 1
    if default_workspace and not ({"create", "write"} <= caps):
        logger.error("--default-workspace requires create and write capabilities")
        return 1

    db = next(database.get_db())
    try:
        user_id = None
        group_id = None
        if user_email:
            user = db.query(models.User).filter(models.User.email == user_email).first()
            if not user:
                logger.error("User %s not found", user_email)
                return 1
            user_id = user.id
            if default_workspace:
                db.query(models.PathGrant).filter(
                    models.PathGrant.user_id == user_id,
                    models.PathGrant.is_default_workspace.is_(True),
                ).update({"is_default_workspace": False})
        else:
            group = db.query(models.PathGroup).filter(models.PathGroup.name == group_name).first()
            if not group:
                logger.error("Group %s not found", group_name)
                return 1
            group_id = group.id

        grant = models.PathGrant(
            user_id=user_id,
            group_id=group_id,
            root_path=canonical_root,
            display_name=display_name,
            root_kind=root_kind,
            can_browse="browse" in caps,
            can_read="read" in caps,
            can_create="create" in caps,
            can_write="write" in caps,
            can_delete="delete" in caps,
            allow_project_root=allow_project_root or default_workspace,
            is_default_workspace=default_workspace,
            is_active=True,
            notes=notes,
        )
        db.add(grant)
        db.flush()
        record_audit_event(
            db,
            event_type="grant_created",
            decision="mutated",
            subject_user_id=user_id,
            path=canonical_root,
            details={"source": "cli", "grant_uuid": grant.grant_uuid, "group_id": group_id},
        )
        db.commit()
        print(f"Created grant {grant.grant_uuid} for {canonical_root}")
        return 0
    finally:
        db.close()


def cli_grants_revoke(grant_uuid: str) -> int:
    db = next(database.get_db())
    try:
        grant = db.query(models.PathGrant).filter(models.PathGrant.grant_uuid == grant_uuid).first()
        if not grant:
            logger.error("Grant %s not found", grant_uuid)
            return 1
        grant.is_active = False
        grant.is_default_workspace = False
        grant.revoked_at = datetime.now(timezone.utc)
        record_audit_event(
            db,
            event_type="grant_revoked",
            decision="mutated",
            subject_user_id=grant.user_id,
            path=grant.root_path,
            details={"source": "cli", "grant_uuid": grant.grant_uuid, "group_id": grant.group_id},
        )
        db.commit()
        print(f"Revoked grant {grant.grant_uuid}")
        return 0
    finally:
        db.close()


def cli_groups_cmd(args: argparse.Namespace) -> int:
    db = next(database.get_db())
    try:
        if args.groups_action == "list":
            for g in db.query(models.PathGroup).order_by(models.PathGroup.name.asc()).all():
                members = ", ".join(m.email for m in g.members)
                print(f"{g.id}  {g.name}  (external={g.external_group_id or '-'})  members=[{members}]")
            return 0
        if args.groups_action == "create":
            if db.query(models.PathGroup).filter(models.PathGroup.name == args.name).first():
                logger.error("Group %s already exists", args.name)
                return 1
            g = models.PathGroup(name=args.name, description=args.description, external_group_id=args.external_id)
            db.add(g)
            db.flush()
            record_audit_event(db, event_type="group_created", decision="mutated", details={"source": "cli", "name": g.name})
            db.commit()
            print(f"Created group {g.name} (id={g.id})")
            return 0
        group = db.query(models.PathGroup).filter(models.PathGroup.name == args.group).first()
        user = db.query(models.User).filter(models.User.email == args.user).first()
        if not group or not user:
            logger.error("Group or user not found")
            return 1
        if args.groups_action == "add-member":
            existing = db.query(models.UserPathGroup).filter_by(group_id=group.id, user_id=user.id).first()
            if not existing:
                db.add(models.UserPathGroup(user_id=user.id, group_id=group.id))
                record_audit_event(
                    db,
                    event_type="group_member_added",
                    decision="mutated",
                    subject_user_id=user.id,
                    details={"source": "cli", "group": group.name},
                )
                db.commit()
            print(f"Added {user.email} to {group.name}")
            return 0
        if args.groups_action == "remove-member":
            membership = db.query(models.UserPathGroup).filter_by(group_id=group.id, user_id=user.id).first()
            if membership:
                db.delete(membership)
                record_audit_event(
                    db,
                    event_type="group_member_removed",
                    decision="mutated",
                    subject_user_id=user.id,
                    details={"source": "cli", "group": group.name},
                )
                db.commit()
            print(f"Removed {user.email} from {group.name}")
            return 0
        return 1
    finally:
        db.close()


def _read_password() -> str:
    if not sys.stdin.isatty():
        return sys.stdin.readline().rstrip("\n")
    first = getpass.getpass("Password: ")
    if first != getpass.getpass("Repeat password: "):
        raise SystemExit("Passwords do not match")
    return first


def cli_create_user(
    *,
    email: str,
    password: str,
    full_name: str | None,
    is_superuser: bool,
    is_active: bool,
    principal: str | None,
) -> int:
    from . import security

    try:
        schemas._validate_password_strength(password)
    except ValueError as exc:
        logger.error("%s", exc)
        return 1
    db = next(database.get_db())
    try:
        cleaned_email = email.strip()
        if db.query(models.User).filter(models.User.email == cleaned_email).first():
            logger.error("User %s already exists", cleaned_email)
            return 1
        cleaned_principal = (principal or "").strip() or None
        if cleaned_principal and db.query(models.User).filter(models.User.external_principal == cleaned_principal).first():
            logger.error("External principal %s is already assigned", cleaned_principal)
            return 1
        user = models.User(
            email=cleaned_email,
            hashed_password=security.get_password_hash(password),
            full_name=(full_name or "").strip() or None,
            is_active=is_active,
            is_superuser=is_superuser,
            external_principal=cleaned_principal,
        )
        db.add(user)
        db.flush()
        record_audit_event(
            db,
            event_type="user_created",
            decision="mutated",
            subject_user_id=user.id,
            details={
                "source": "cli",
                "email": user.email,
                "is_active": user.is_active,
                "is_superuser": user.is_superuser,
                "external_principal": user.external_principal,
            },
        )
        db.commit()
        print(f"Created user {user.email} (id={user.id}, active={user.is_active}, superuser={user.is_superuser})")
        return 0
    finally:
        db.close()


def cli_set_principal(email: str, principal: str | None) -> int:
    db = next(database.get_db())
    try:
        user = db.query(models.User).filter(models.User.email == email).first()
        if not user:
            logger.error("User %s not found", email)
            return 1
        cleaned = (principal or "").strip() or None
        old = user.external_principal
        user.external_principal = cleaned
        record_audit_event(
            db,
            event_type="principal_updated",
            decision="mutated",
            subject_user_id=user.id,
            details={"source": "cli", "old_principal": old, "new_principal": cleaned},
        )
        db.commit()
        print(f"Updated principal for {email}: {cleaned!r}")
        return 0
    finally:
        db.close()


def audit_legacy_paths(as_json: bool = False) -> int:
    """Report existing DB project/spectrum paths that lack grants under multi_user mode.

    Never auto-creates grants; intended for administrators preparing a migration
    from single-user to multi-user mode.
    """
    import os

    prev_mode = os.environ.get("RESOFLOW_PATH_SCOPING_MODE")
    os.environ["RESOFLOW_PATH_SCOPING_MODE"] = "multi_user"
    db = next(database.get_db())
    try:
        report: list[dict] = []
        users = db.query(models.User).order_by(models.User.id.asc()).all()
        for user in users:
            ctx = build_path_auth_context(db, user)
            ungranted_projects: list[dict] = []
            ungranted_spectra: list[dict] = []

            for project in user.projects:
                if project.local_directory_path:
                    try:
                        authorize_path(
                            ctx,
                            project.local_directory_path,
                            PathCapability.WRITE,
                            audit_denial=False,
                        )
                    except PathAuthError:
                        ungranted_projects.append(
                            {
                                "project_uuid": project.project_uuid,
                                "name": project.name,
                                "path": project.local_directory_path,
                            }
                        )
                for spectrum in project.spectra:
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
                        val = getattr(spectrum, field, None)
                        if not val:
                            continue
                        try:
                            authorize_path(ctx, val, PathCapability.READ, audit_denial=False)
                        except PathAuthError:
                            ungranted_spectra.append(
                                {
                                    "project_uuid": project.project_uuid,
                                    "spectrum_uuid": spectrum.spectrum_uuid,
                                    "field": field,
                                    "path": val,
                                    "suggested_parent": str(Path(val).parent),
                                }
                            )

            report.append(
                {
                    "user_id": user.id,
                    "email": user.email,
                    "effective_root_count": len(ctx.effective_roots),
                    "ungranted_projects": ungranted_projects,
                    "ungranted_spectra": ungranted_spectra,
                }
            )

        if as_json:
            print(json.dumps(report, indent=2))
        else:
            for entry in report:
                print(
                    f"User {entry['email']} (effective roots: {entry['effective_root_count']}): "
                    f"{len(entry['ungranted_projects'])} ungranted project(s), "
                    f"{len(entry['ungranted_spectra'])} ungranted spectrum path(s)"
                )
                for p in entry["ungranted_projects"]:
                    print(f"  [project]  {p['project_uuid']}  {p['path']}")
                for s in entry["ungranted_spectra"]:
                    print(f"  [spectrum] {s['spectrum_uuid']}.{s['field']}  {s['path']}")
        return 0
    finally:
        db.close()
        if prev_mode is None:
            os.environ.pop("RESOFLOW_PATH_SCOPING_MODE", None)
        else:
            os.environ["RESOFLOW_PATH_SCOPING_MODE"] = prev_mode


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="resoFlow admin command-line tool")
    subparsers = parser.add_subparsers(dest="command", required=True)

    rebuild_parser = subparsers.add_parser("rebuild-bundles", help="Rebuild results bundles")
    rebuild_parser.add_argument("--all", action="store_true", help="Rebuild for all analyses in the system")
    rebuild_parser.add_argument("--project", type=str, default=None, help="Rebuild for analyses under this project UUID")
    rebuild_parser.add_argument("--analysis", type=str, default=None, help="Rebuild for a specific analysis UUID")
    rebuild_parser.add_argument("--force", action="store_true", help="Force rebuild even if bundle is already valid")

    grants_parser = subparsers.add_parser("grants", help="Manage per-user and group path grants")
    grants_sub = grants_parser.add_subparsers(dest="grants_action", required=True)
    g_list = grants_sub.add_parser("list", help="List path grants")
    g_list.add_argument("--user", type=str, default=None)
    g_list.add_argument("--group", type=str, default=None)
    g_list.add_argument("--include-inactive", action="store_true")

    g_add = grants_sub.add_parser("add", help="Add a path grant")
    g_add.add_argument("--user", type=str, default=None)
    g_add.add_argument("--group", type=str, default=None)
    g_add.add_argument("--root", type=str, required=True)
    g_add.add_argument("--kind", type=str, default="shared", choices=sorted(VALID_ROOT_KINDS))
    g_add.add_argument("--caps", type=str, default="browse,read")
    g_add.add_argument("--display-name", type=str, default=None)
    g_add.add_argument("--allow-project-root", action="store_true")
    g_add.add_argument("--default-workspace", action="store_true")
    g_add.add_argument("--notes", type=str, default=None)

    g_rev = grants_sub.add_parser("revoke", help="Revoke a path grant by UUID")
    g_rev.add_argument("grant_uuid", type=str)

    groups_parser = subparsers.add_parser("groups", help="Manage path groups")
    groups_sub = groups_parser.add_subparsers(dest="groups_action", required=True)
    groups_sub.add_parser("list", help="List path groups")
    gr_create = groups_sub.add_parser("create", help="Create a path group")
    gr_create.add_argument("name", type=str)
    gr_create.add_argument("--description", type=str, default=None)
    gr_create.add_argument("--external-id", type=str, default=None)
    for act in ("add-member", "remove-member"):
        gr_m = groups_sub.add_parser(act, help=f"{act} in a path group")
        gr_m.add_argument("--group", type=str, required=True)
        gr_m.add_argument("--user", type=str, required=True)

    users_parser = subparsers.add_parser("users", help="Manage users and principal mappings")
    users_sub = users_parser.add_subparsers(dest="users_action", required=True)
    u_create = users_sub.add_parser("create", help="Create a user account directly")
    u_create.add_argument("email", type=str)
    u_create.add_argument(
        "--password",
        type=str,
        default=None,
        help="Prompted for (or read from piped input) when omitted, which keeps it out of the process list",
    )
    u_create.add_argument("--name", type=str, default=None)
    u_create.add_argument("--principal", type=str, default=None)
    u_create.add_argument("--superuser", action="store_true")
    u_create.add_argument("--inactive", action="store_true")
    u_princ = users_sub.add_parser("set-principal", help="Set a user's external principal")
    u_princ.add_argument("email", type=str)
    u_princ.add_argument("principal", type=str, nargs="?", default=None)

    audit_parser = subparsers.add_parser(
        "audit-legacy-paths",
        help="Report existing project/spectrum paths lacking grants under multi_user mode",
    )
    audit_parser.add_argument("--json", action="store_true", dest="as_json")

    args = parser.parse_args()

    if args.command == "rebuild-bundles":
        sys.exit(
            rebuild_bundles(
                all_runs=args.all,
                project_uuid=args.project,
                analysis_uuid=args.analysis,
                force=args.force,
            )
        )
    if args.command == "grants":
        if args.grants_action == "list":
            sys.exit(cli_grants_list(args.user, args.group, args.include_inactive))
        if args.grants_action == "add":
            sys.exit(
                cli_grants_add(
                    user_email=args.user,
                    group_name=args.group,
                    root_path=args.root,
                    root_kind=args.kind,
                    caps_str=args.caps,
                    display_name=args.display_name,
                    allow_project_root=args.allow_project_root,
                    default_workspace=args.default_workspace,
                    notes=args.notes,
                )
            )
        if args.grants_action == "revoke":
            sys.exit(cli_grants_revoke(args.grant_uuid))
    if args.command == "groups":
        sys.exit(cli_groups_cmd(args))
    if args.command == "users":
        if args.users_action == "create":
            sys.exit(
                cli_create_user(
                    email=args.email,
                    password=args.password or _read_password(),
                    full_name=args.name,
                    is_superuser=args.superuser,
                    is_active=not args.inactive,
                    principal=args.principal,
                )
            )
        if args.users_action == "set-principal":
            sys.exit(cli_set_principal(args.email, args.principal))
    if args.command == "audit-legacy-paths":
        sys.exit(audit_legacy_paths(as_json=args.as_json))


if __name__ == "__main__":
    main()
