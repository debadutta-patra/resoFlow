"""Celery worker execution-time revocation, worker-reuse isolation, concurrent
two-user request isolation, and admin audit trail verification."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from app import database, models
from app.services.fitting.cest_tasks import run_cest_analysis_task
from app.services.fitting.cpmg_tasks import run_cpmg_analysis_task
from app.services.fitting.exchange_tasks import run_exchange_analysis_task
from app.services.fitting.relaxation_tasks import run_relaxation_analysis_task
from app.services.fitting.test_run import run_test_fit_task
from app.services.path_auth import NEUTRAL_DENIED_MESSAGE, PathCapability, authorize_path, build_worker_auth_context
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401


def test_queued_tasks_abort_after_grant_revocation(multi_user_env, monkeypatch):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    Session = multi_user_env["Session"]
    alice = multi_user_env["alice"]
    h_alice = multi_user_env["headers"](alice)
    h_admin = multi_user_env["headers"](multi_user_env["admin"])

    # Patch database.get_db so Celery tasks use the test in-memory DB
    def _task_get_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    monkeypatch.setattr(database, "get_db", _task_get_db)

    p_alice = c.post(
        "/api/projects",
        json={"name": "Worker P", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    ).json()

    a_cest = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "CEST", "analysis_type": "15N-CEST"},
        headers=h_alice,
    ).json()
    a_cpmg = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "CPMG", "analysis_type": "CPMG"},
        headers=h_alice,
    ).json()
    a_exch = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "EXCH", "analysis_type": "EXCHANGE"},
        headers=h_alice,
    ).json()
    a_r1 = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "R1", "analysis_type": "R1"},
        headers=h_alice,
    ).json()

    # Revoke Alice's workspace grant AFTER queueing / BEFORE worker execution
    grants = c.get("/api/admin/grants", params={"user_id": alice.id}, headers=h_admin).json()
    ws_grant = next(g for g in grants if g["root_kind"] == "workspace")
    assert c.delete(f"/api/admin/grants/{ws_grant['grant_uuid']}", headers=h_admin).status_code == 204

    # Run each task directly (simulating Celery worker pickup after revocation)
    run_cest_analysis_task.run(a_cest["analysis_uuid"], {})
    run_cpmg_analysis_task.run(a_cpmg["analysis_uuid"], {})
    run_exchange_analysis_task.run(a_exch["analysis_uuid"], {})
    run_relaxation_analysis_task.run(a_r1["analysis_uuid"], [])

    test_run_res = run_test_fit_task(
        str(Path(p_alice["local_directory_path"]) / "cest_fitting" / a_cest["analysis_uuid"]),
        "tid123",
        "[STEP1]\n",
        None,
        "2st",
        "G23N",
        None,
        analysis_uuid=a_cest["analysis_uuid"],
        owner_user_id=alice.id,
    )
    assert test_run_res["state"] == "failed"
    assert test_run_res["error"] == NEUTRAL_DENIED_MESSAGE

    # Every analysis must be FAILED with neutral message and NO fitting dir created
    s = Session()
    try:
        for uuid_val, sub in (
            (a_cest["analysis_uuid"], "cest_fitting"),
            (a_cpmg["analysis_uuid"], "cpmg_fitting"),
            (a_exch["analysis_uuid"], "exchange_fitting"),
            (a_r1["analysis_uuid"], "r1_fitting"),
        ):
            rec = s.query(models.Analysis).filter_by(analysis_uuid=uuid_val).first()
            assert rec.status == "FAILED"
            assert rec.error_message == NEUTRAL_DENIED_MESSAGE
            assert not (Path(p_alice["local_directory_path"]) / sub / uuid_val).exists()

        # Denial audit events were recorded
        denials = (
            s.query(models.PathAuditEvent)
            .filter(models.PathAuditEvent.decision == "deny", models.PathAuditEvent.subject_user_id == alice.id)
            .all()
        )
        assert len(denials) >= 5
    finally:
        s.close()


def test_reused_worker_and_concurrent_requests_never_cross_contaminate(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    Session = multi_user_env["Session"]
    alice = multi_user_env["alice"]
    bob = multi_user_env["bob"]
    h_alice = multi_user_env["headers"](alice)
    h_bob = multi_user_env["headers"](bob)

    # 1. Reused worker process alternating Alice -> Bob -> Alice builds fresh contexts every time
    def _worker_step(user_id: int, allowed_file: Path, forbidden_file: Path):
        db = Session()
        try:
            ctx = build_worker_auth_context(db, user_id, task_id=f"task-{user_id}")
            auth = authorize_path(ctx, allowed_file, PathCapability.READ, must_exist=True, db=db)
            assert auth.canonical_path == allowed_file.resolve()
            with pytest.raises(Exception):
                authorize_path(ctx, forbidden_file, PathCapability.READ, db=db)
        finally:
            db.close()

    for _ in range(10):
        _worker_step(alice.id, L["alice_ws"] / "alice_note.txt", L["bob_private"] / "secret.txt")
        _worker_step(bob.id, L["bob_private"] / "secret.txt", L["alice_ws"] / "alice_note.txt")

    # 2. Simultaneous multi-threaded HTTP requests from Alice and Bob
    def _alice_req(_i: int):
        r1 = c.get("/api/fs/read", params={"path": str(L["alice_ws"] / "alice_note.txt")}, headers=h_alice)
        r2 = c.get("/api/fs/read", params={"path": str(L["bob_private"] / "secret.txt")}, headers=h_alice)
        return r1.status_code, r1.json().get("content"), r2.status_code

    def _bob_req(_i: int):
        r1 = c.get("/api/fs/read", params={"path": str(L["bob_private"] / "secret.txt")}, headers=h_bob)
        r2 = c.get("/api/fs/read", params={"path": str(L["alice_ws"] / "alice_note.txt")}, headers=h_bob)
        return r1.status_code, r1.json().get("content"), r2.status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        alice_futs = [pool.submit(_alice_req, i) for i in range(12)]
        bob_futs = [pool.submit(_bob_req, i) for i in range(12)]
        for f in alice_futs:
            assert f.result() == (200, "alice workspace", 403)
        for f in bob_futs:
            assert f.result() == (200, "bob top secret", 403)


def test_admin_grant_group_principal_and_audit_workflow(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    charlie = multi_user_env["charlie"]
    h_charlie = multi_user_env["headers"](charlie)
    h_admin = multi_user_env["headers"](multi_user_env["admin"])

    # Non-admin cannot touch /api/admin/grants
    assert c.get("/api/admin/grants", headers=h_charlie).status_code == 403

    # Admin sets Charlie's external principal
    r_p = c.patch(
        f"/api/admin/users/{charlie.id}/principal",
        json={"external_principal": "charlie_nmrbox"},
        headers=h_admin,
    )
    assert r_p.status_code == 200
    assert r_p.json()["external_principal"] == "charlie_nmrbox"

    # Admin rejects setting scratch as default workspace
    r_bad_grant = c.post(
        "/api/admin/grants",
        json={
            "user_id": charlie.id,
            "root_path": str(L["alice_scratch"]),
            "root_kind": "scratch",
            "can_browse": True,
            "can_read": True,
            "can_create": True,
            "can_write": True,
            "is_default_workspace": True,
        },
        headers=h_admin,
    )
    assert r_bad_grant.status_code == 400

    # Admin adds Charlie to lab_a group -> Charlie immediately gains read access to lab_shared
    groups = c.get("/api/admin/groups", headers=h_admin).json()
    lab_group = next(g for g in groups if g["name"] == "lab_a")
    assert c.post(f"/api/admin/groups/{lab_group['id']}/members/{charlie.id}", headers=h_admin).status_code == 200
    assert c.get("/api/fs/read", params={"path": str(L["lab_shared"] / "shared.txt")}, headers=h_charlie).status_code == 200

    # Removing Charlie immediately revokes access
    assert c.delete(f"/api/admin/groups/{lab_group['id']}/members/{charlie.id}", headers=h_admin).status_code == 200
    assert c.get("/api/fs/read", params={"path": str(L["lab_shared"] / "shared.txt")}, headers=h_charlie).status_code == 403

    # Audit log captures principal_updated, group_member_added, group_member_removed, access_denied
    events = c.get("/api/admin/audit/paths", headers=h_admin).json()
    event_types = {e["event_type"] for e in events}
    assert {"principal_updated", "group_member_added", "group_member_removed", "access_denied"} <= event_types
