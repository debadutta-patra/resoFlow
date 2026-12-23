"""Two-user access matrix, symlink hardening, nested grant precedence, and
no-superuser-dataplane-override tests for per-user path scoping."""

from __future__ import annotations

import os
import stat
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import database, models, security
from app.main import app
from app.services.path_auth import NEUTRAL_DENIED_MESSAGE


@pytest.fixture
def multi_user_env(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("RESOFLOW_PATH_SCOPING_MODE", "multi_user")
    monkeypatch.delenv("PROJECTS_STORAGE_PATH", raising=False)
    monkeypatch.delenv("RESOFLOW_CONTAINER_DATA_ROOT", raising=False)
    monkeypatch.delenv("RESOFLOW_EXTRA_BROWSE_ROOTS", raising=False)
    monkeypatch.delenv("RESOFLOW_HOST_DATA_ROOT", raising=False)

    db_file = tmp_path / "multi_user_test.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    models.Base.metadata.create_all(bind=engine)

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[database.get_db] = _override_get_db

    # Create filesystem layout
    layout = {
        "alice_ws": tmp_path / "alice" / "workspace",
        "alice_home": tmp_path / "alice" / "home",
        "alice_archive": tmp_path / "alice" / "archive",
        "alice_scratch": tmp_path / "alice" / "scratch",
        "bob_ws": tmp_path / "bob" / "workspace",
        "bob_private": tmp_path / "bob" / "private",
        "lab_shared": tmp_path / "shared" / "lab_a",
        "lab_shared_alice_sub": tmp_path / "shared" / "lab_a" / "alice_writable",
        "public": tmp_path / "public",
        "ungranted": tmp_path / "ungranted_secret",
    }
    for p in layout.values():
        p.mkdir(parents=True, exist_ok=True)

    # Seed files
    (layout["alice_ws"] / "alice_note.txt").write_text("alice workspace")
    (layout["alice_home"] / "home.txt").write_text("alice home")
    (layout["alice_archive"] / "arch.txt").write_text("alice archive")
    (layout["alice_scratch"] / "tmp.txt").write_text("alice scratch")
    (layout["bob_ws"] / "bob_note.txt").write_text("bob secret workspace")
    (layout["bob_private"] / "secret.txt").write_text("bob top secret")
    (layout["lab_shared"] / "shared.txt").write_text("lab shared data")
    (layout["lab_shared_alice_sub"] / "sub.txt").write_text("alice sub data")
    (layout["public"] / "readme.txt").write_text("public nmr data")
    (layout["ungranted"] / "hidden.txt").write_text("nobody granted")

    db = TestingSession()
    alice = models.User(
        email="alice@lab.edu",
        full_name="Alice",
        hashed_password=security.get_password_hash("pw"),
        is_active=True,
        is_superuser=False,
    )
    bob = models.User(
        email="bob@lab.edu",
        full_name="Bob",
        hashed_password=security.get_password_hash("pw"),
        is_active=True,
        is_superuser=False,
    )
    charlie = models.User(
        email="charlie@lab.edu",
        full_name="Charlie",
        hashed_password=security.get_password_hash("pw"),
        is_active=True,
        is_superuser=False,
    )
    admin = models.User(
        email="admin@lab.edu",
        full_name="Admin",
        hashed_password=security.get_password_hash("pw"),
        is_active=True,
        is_superuser=True,
    )
    db.add_all([alice, bob, charlie, admin])
    db.commit()
    for u in (alice, bob, charlie, admin):
        db.refresh(u)

    # Group for Alice and Bob (not Charlie)
    lab_group = models.PathGroup(name="lab_a", description="Lab A")
    db.add(lab_group)
    db.flush()
    db.add_all([
        models.UserPathGroup(user_id=alice.id, group_id=lab_group.id),
        models.UserPathGroup(user_id=bob.id, group_id=lab_group.id),
    ])

    # Grants for Alice
    db.add_all([
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["alice_ws"].resolve()),
            display_name="Alice Workspace",
            root_kind="workspace",
            can_browse=True,
            can_read=True,
            can_create=True,
            can_write=True,
            can_delete=True,
            allow_project_root=True,
            is_default_workspace=True,
        ),
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["alice_home"].resolve()),
            root_kind="home",
            can_browse=True,
            can_read=True,
        ),
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["alice_archive"].resolve()),
            root_kind="archive",
            can_browse=True,
            can_read=True,
        ),
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["alice_scratch"].resolve()),
            root_kind="scratch",
            can_browse=True,
            can_read=True,
            can_create=True,
            can_write=True,
            can_delete=True,
            allow_project_root=False,
        ),
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["public"].resolve()),
            root_kind="public",
            can_browse=True,
            can_read=True,
        ),
        # Nested more-specific writable grant inside group read-only root
        models.PathGrant(
            user_id=alice.id,
            root_path=str(layout["lab_shared_alice_sub"].resolve()),
            root_kind="shared",
            can_browse=True,
            can_read=True,
            can_create=True,
            can_write=True,
        ),
        # Group read-only grant
        models.PathGrant(
            group_id=lab_group.id,
            root_path=str(layout["lab_shared"].resolve()),
            display_name="Lab A Shared",
            root_kind="shared",
            can_browse=True,
            can_read=True,
        ),
        # Grants for Bob
        models.PathGrant(
            user_id=bob.id,
            root_path=str(layout["bob_ws"].resolve()),
            root_kind="workspace",
            can_browse=True,
            can_read=True,
            can_create=True,
            can_write=True,
            can_delete=True,
            allow_project_root=True,
            is_default_workspace=True,
        ),
        models.PathGrant(
            user_id=bob.id,
            root_path=str(layout["bob_private"].resolve()),
            root_kind="home",
            can_browse=True,
            can_read=True,
        ),
    ])
    db.commit()

    def _headers(u: models.User) -> dict[str, str]:
        tok = security.create_access_token({"sub": u.email})
        return {"Authorization": f"Bearer {tok}"}

    client = TestClient(app)
    try:
        yield {
            "client": client,
            "db": db,
            "Session": TestingSession,
            "layout": layout,
            "alice": alice,
            "bob": bob,
            "charlie": charlie,
            "admin": admin,
            "headers": _headers,
            "tmp_path": tmp_path,
        }
    finally:
        db.close()
        app.dependency_overrides.pop(database.get_db, None)


def test_two_user_browse_and_read_matrix(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])
    h_bob = multi_user_env["headers"](multi_user_env["bob"])
    h_charlie = multi_user_env["headers"](multi_user_env["charlie"])

    # Default browse opens Alice's default workspace and never exposes Bob's roots
    res = c.get("/api/fs/browse", headers=h_alice)
    assert res.status_code == 200
    body = res.json()
    assert body["path"] == str(L["alice_ws"].resolve())
    assert body["can_create_here"] is True
    assert body["can_create_project_here"] is True
    root_paths = {r["path"] for r in body["roots"]}
    assert str(L["alice_ws"].resolve()) in root_paths
    assert str(L["lab_shared"].resolve()) in root_paths
    assert str(L["public"].resolve()) in root_paths
    assert str(L["bob_ws"].resolve()) not in root_paths
    assert str(L["bob_private"].resolve()) not in root_paths

    # Alice can read her own private, archive, scratch, group share, and /public
    for ok_file in (
        L["alice_ws"] / "alice_note.txt",
        L["alice_home"] / "home.txt",
        L["alice_archive"] / "arch.txt",
        L["alice_scratch"] / "tmp.txt",
        L["lab_shared"] / "shared.txt",
        L["public"] / "readme.txt",
    ):
        r = c.get("/api/fs/read", params={"path": str(ok_file)}, headers=h_alice)
        assert r.status_code == 200, f"Expected Alice to read {ok_file}: {r.text}"

    # Alice CANNOT browse or read Bob's private/workspace, ungranted, nonexistent, or ~
    nonexistent = multi_user_env["tmp_path"] / "definitely_missing_dir" / "file.txt"
    for denied in (
        L["bob_ws"] / "bob_note.txt",
        L["bob_private"] / "secret.txt",
        L["ungranted"] / "hidden.txt",
        nonexistent,
        Path("~/.bashrc"),
    ):
        r_read = c.get("/api/fs/read", params={"path": str(denied)}, headers=h_alice)
        assert r_read.status_code == 403
        assert r_read.json()["detail"] == NEUTRAL_DENIED_MESSAGE

        r_val = c.post("/api/fs/validate-path", json={"path": str(denied)}, headers=h_alice)
        assert r_val.status_code == 200
        # Identical exists=False for Bob's real file AND nonexistent path (no existence oracle)
        assert r_val.json()["exists"] is False
        assert r_val.json()["resolved_path"] is None

    # Bob can read his own workspace and Lab A share, not Alice's
    assert c.get("/api/fs/read", params={"path": str(L["bob_ws"] / "bob_note.txt")}, headers=h_bob).status_code == 200
    assert c.get("/api/fs/read", params={"path": str(L["lab_shared"] / "shared.txt")}, headers=h_bob).status_code == 200
    assert c.get("/api/fs/read", params={"path": str(L["alice_ws"] / "alice_note.txt")}, headers=h_bob).status_code == 403

    # Charlie has no grants at all -> empty roots, cannot read Lab A share or /public
    res_c = c.get("/api/fs/browse", headers=h_charlie)
    assert res_c.status_code == 200
    assert res_c.json()["roots"] == []
    assert res_c.json()["path"] == ""
    assert c.get("/api/fs/read", params={"path": str(L["lab_shared"] / "shared.txt")}, headers=h_charlie).status_code == 403


def test_write_and_nested_grant_precedence(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])

    # Cannot mkdir in read-only /public or group read-only /shared/lab_a
    r_pub = c.post("/api/fs/mkdir", json={"path": str(L["public"]), "name": "oops"}, headers=h_alice)
    assert r_pub.status_code == 403
    assert r_pub.json()["detail"] == NEUTRAL_DENIED_MESSAGE

    r_lab = c.post("/api/fs/mkdir", json={"path": str(L["lab_shared"]), "name": "oops"}, headers=h_alice)
    assert r_lab.status_code == 403

    # Most-specific nested grant (/shared/lab_a/alice_writable) allows mkdir for Alice
    r_sub = c.post(
        "/api/fs/mkdir",
        json={"path": str(L["lab_shared_alice_sub"]), "name": "allowed_dir"},
        headers=h_alice,
    )
    assert r_sub.status_code == 200
    assert (L["lab_shared_alice_sub"] / "allowed_dir").is_dir()

    # Browse metadata reflects read-only vs writable accurately
    b_pub = c.get("/api/fs/browse", params={"path": str(L["public"])}, headers=h_alice).json()
    assert b_pub["can_create_here"] is False
    assert b_pub["can_create_project_here"] is False

    b_scratch = c.get("/api/fs/browse", params={"path": str(L["alice_scratch"])}, headers=h_alice).json()
    assert b_scratch["can_create_here"] is True
    assert b_scratch["can_create_project_here"] is False


def test_symlink_escapes_blocked_everywhere(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])

    # Create symlinks inside Alice's workspace pointing to Bob's private dir and secret file
    link_file = L["alice_ws"] / "steal.txt"
    link_file.symlink_to(L["bob_private"] / "secret.txt")
    link_dir = L["alice_ws"] / "bob_link_dir"
    link_dir.symlink_to(L["bob_ws"], target_is_directory=True)

    # Listing Alice's workspace must NOT expose escaping symlinks
    browse = c.get("/api/fs/browse", params={"path": str(L["alice_ws"])}, headers=h_alice)
    assert browse.status_code == 200
    names = {item["name"] for item in browse.json()["items"]}
    assert "steal.txt" not in names
    assert "bob_link_dir" not in names

    # Direct read/browse/mkdir through symlinks must be denied neutrally
    assert c.get("/api/fs/read", params={"path": str(link_file)}, headers=h_alice).status_code == 403
    assert c.get("/api/fs/browse", params={"path": str(link_dir)}, headers=h_alice).status_code == 403
    assert c.post("/api/fs/mkdir", json={"path": str(link_dir), "name": "pwn"}, headers=h_alice).status_code == 403


def test_superuser_has_no_dataplane_override(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])
    h_admin = multi_user_env["headers"](multi_user_env["admin"])

    # Alice creates a project in her workspace
    res_p = c.post(
        "/api/projects",
        json={"name": "Alice Project", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    )
    assert res_p.status_code == 200
    project_uuid = res_p.json()["project_uuid"]

    # Superuser (with no grants) CANNOT read Alice's files or open Alice's project
    assert c.get("/api/fs/read", params={"path": str(L["alice_ws"] / "alice_note.txt")}, headers=h_admin).status_code == 403
    assert c.get(f"/api/projects/{project_uuid}", headers=h_admin).status_code == 403

    # Superuser CAN use control-plane /api/admin endpoints
    assert c.get("/api/admin/grants", headers=h_admin).status_code == 200


@pytest.mark.skipif(os.geteuid() == 0, reason="root bypasses POSIX chmod 000")
def test_os_permission_denied_reports_unavailable_neutrally(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])

    locked = L["alice_ws"] / "locked_by_os"
    locked.mkdir()
    secret = locked / "data.txt"
    secret.write_text("cannot read")
    os.chmod(locked, 0o000)
    try:
        r = c.get("/api/fs/browse", params={"path": str(locked)}, headers=h_alice)
        assert r.status_code == 403
        assert r.json()["detail"] == NEUTRAL_DENIED_MESSAGE
    finally:
        os.chmod(locked, stat.S_IRWXU)
