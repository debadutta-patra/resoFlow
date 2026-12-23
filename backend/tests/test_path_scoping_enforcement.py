"""End-to-end API enforcement tests: direct path injection, import hijacking,
cross-project spectrum attachment, structure traversal, and signed token revocation."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app import models
from app.services.export.zip_export import generate_export_token
from app.services.path_auth import NEUTRAL_DENIED_MESSAGE
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401


def test_project_create_restricted_to_writable_workspace(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])

    # Allowed in Alice's workspace
    ok = c.post(
        "/api/projects",
        json={"name": "Valid Project", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    )
    assert ok.status_code == 200
    assert Path(ok.json()["local_directory_path"]).is_dir()

    # Forbidden in /public, scratch, home (RO), and Bob's workspace
    for bad_dir in (L["public"], L["alice_scratch"], L["alice_home"], L["bob_ws"]):
        r = c.post(
            "/api/projects",
            json={"name": "Bad Project", "local_directory_path": str(bad_dir)},
            headers=h_alice,
        )
        assert r.status_code == 403
        assert r.json()["detail"] == NEUTRAL_DENIED_MESSAGE


def test_spectrum_path_injection_and_cross_project_attachment_blocked(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])
    h_bob = multi_user_env["headers"](multi_user_env["bob"])

    p_alice = c.post(
        "/api/projects",
        json={"name": "Alice P", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    ).json()
    p_bob = c.post(
        "/api/projects",
        json={"name": "Bob P", "local_directory_path": str(L["bob_ws"])},
        headers=h_bob,
    ).json()

    # Alice cannot attach Bob's file_path or peaklist_path to her spectrum
    r_bad = c.post(
        f"/api/projects/{p_alice['project_uuid']}/spectra",
        json={
            "name": "stolen",
            "file_path": str(L["bob_private"] / "secret.txt"),
        },
        headers=h_alice,
    )
    assert r_bad.status_code == 403
    assert r_bad.json()["detail"] == NEUTRAL_DENIED_MESSAGE

    # Alice CAN attach a spectrum from /public (read-only) or her archive
    s_alice = c.post(
        f"/api/projects/{p_alice['project_uuid']}/spectra",
        json={
            "name": "pub_spec",
            "file_path": str(L["public"] / "readme.txt"),
            "peaklist_path": str(L["alice_archive"] / "arch.txt"),
        },
        headers=h_alice,
    )
    assert s_alice.status_code == 200
    s_alice_uuid = s_alice.json()["spectrum_uuid"]

    # SpectrumUpdate rejects switching peaklist_path to Bob's file
    r_upd = c.put(
        f"/api/projects/{p_alice['project_uuid']}/spectra/{s_alice_uuid}",
        json={"peaklist_path": str(L["bob_private"] / "secret.txt")},
        headers=h_alice,
    )
    assert r_upd.status_code == 403

    # Bob creates a spectrum in Bob's project
    s_bob = c.post(
        f"/api/projects/{p_bob['project_uuid']}/spectra",
        json={"name": "bob_spec", "file_path": str(L["bob_ws"] / "bob_note.txt")},
        headers=h_bob,
    ).json()

    # Alice creates an analysis and tries to attach Bob's spectrum ID
    a_alice = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "Alice A", "analysis_type": "R1"},
        headers=h_alice,
    ).json()

    r_attach = c.put(
        f"/api/projects/{p_alice['project_uuid']}/analysis/{a_alice['analysis_uuid']}/spectra",
        json=[s_bob["id"]],
        headers=h_alice,
    )
    assert r_attach.status_code == 400

    # AnalysisUpdate ignores client-supplied results_path / log_path
    r_inject = c.put(
        f"/api/projects/{p_alice['project_uuid']}/analysis/{a_alice['analysis_uuid']}",
        json={
            "name": "Renamed",
            "results_path": str(L["bob_private"] / "secret.txt"),
            "log_path": str(L["bob_private"] / "secret.txt"),
        },
        headers=h_alice,
    )
    assert r_inject.status_code == 200
    assert r_inject.json()["results_path"] is None
    assert r_inject.json()["log_path"] is None


def test_import_rejects_foreign_paths_and_prevents_uuid_hijacking(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    db = multi_user_env["db"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])
    h_bob = multi_user_env["headers"](multi_user_env["bob"])

    # Bob creates a real project + spectrum
    p_bob = c.post(
        "/api/projects",
        json={"name": "Bob Real", "local_directory_path": str(L["bob_ws"])},
        headers=h_bob,
    ).json()
    s_bob = c.post(
        f"/api/projects/{p_bob['project_uuid']}/spectra",
        json={"name": "bob_s", "file_path": str(L["bob_ws"] / "bob_note.txt")},
        headers=h_bob,
    ).json()

    # 1. Crafted import in Alice's workspace referencing Bob's file_path -> 403
    bad_import_dir = L["alice_ws"] / "malicious_import"
    bad_import_dir.mkdir()
    (bad_import_dir / "spectrum_s1.json").write_text(
        json.dumps({"spectrum_uuid": "s1", "name": "stolen", "file_path": str(L["bob_private"] / "secret.txt")})
    )
    (bad_import_dir / "project.json").write_text(
        json.dumps({"name": "Malicious", "spectra_files": ["spectrum_s1.json"], "analyses": []})
    )
    r_bad = c.post("/api/projects/import", json={"directory_path": str(bad_import_dir)}, headers=h_alice)
    assert r_bad.status_code == 403

    # 2. Crafted import with ../ traversal in spectra_files -> 403
    trav_dir = L["alice_ws"] / "trav_import"
    trav_dir.mkdir()
    (trav_dir / "project.json").write_text(
        json.dumps({"name": "Trav", "spectra_files": ["../../bob/private/secret.txt"], "analyses": []})
    )
    r_trav = c.post("/api/projects/import", json={"directory_path": str(trav_dir)}, headers=h_alice)
    assert r_trav.status_code == 403

    # 3. Crafted import colliding with Bob's spectrum_uuid -> must NOT hijack Bob's spectrum
    collide_dir = L["alice_ws"] / "collide_import"
    collide_dir.mkdir()
    (collide_dir / "spectrum_col.json").write_text(
        json.dumps(
            {
                "spectrum_uuid": s_bob["spectrum_uuid"],
                "name": "alice_copy",
                "file_path": str(L["alice_ws"] / "alice_note.txt"),
            }
        )
    )
    (collide_dir / "project.json").write_text(
        json.dumps({"name": "Collide", "spectra_files": ["spectrum_col.json"], "analyses": []})
    )
    r_col = c.post("/api/projects/import", json={"directory_path": str(collide_dir)}, headers=h_alice)
    assert r_col.status_code == 200
    # Bob's spectrum still belongs to Bob's project!
    db.expire_all()
    bob_spec = db.query(models.Spectrum).filter(models.Spectrum.spectrum_uuid == s_bob["spectrum_uuid"]).first()
    assert bob_spec is not None
    assert bob_spec.project.project_uuid == p_bob["project_uuid"]


def test_structure_traversal_blocked_and_grant_enforced(multi_user_env, monkeypatch):
    monkeypatch.setenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", "true")
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    h_alice = multi_user_env["headers"](multi_user_env["alice"])

    p_alice = c.post(
        "/api/projects",
        json={"name": "Struct P", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    ).json()

    # Path traversal filename on upload rejected
    r_up = c.post(
        f"/api/projects/{p_alice['project_uuid']}/structure/files",
        files={"file": ("../../escape.pdb", b"ATOM      1  N   ALA A   1\n", "chemical/x-pdb")},
        headers=h_alice,
    )
    assert r_up.status_code in (400, 403)

    # Normal upload succeeds
    r_ok = c.post(
        f"/api/projects/{p_alice['project_uuid']}/structure/files",
        files={"file": ("model.pdb", b"ATOM      1  N   ALA A   1       0.000   0.000   0.000\n", "chemical/x-pdb")},
        headers=h_alice,
    )
    assert r_ok.status_code == 200

    # Delete traversal rejected
    r_del = c.delete(
        f"/api/projects/{p_alice['project_uuid']}/structure/files/..%2Fproject.json",
        headers=h_alice,
    )
    assert r_del.status_code in (400, 403, 404)
    assert (Path(p_alice["local_directory_path"]) / "project.json").exists()


def test_signed_export_token_rechecks_grants_and_user_active(multi_user_env):
    c = multi_user_env["client"]
    L = multi_user_env["layout"]
    db = multi_user_env["db"]
    alice = multi_user_env["alice"]
    h_alice = multi_user_env["headers"](alice)
    h_admin = multi_user_env["headers"](multi_user_env["admin"])

    p_alice = c.post(
        "/api/projects",
        json={"name": "Export P", "local_directory_path": str(L["alice_ws"])},
        headers=h_alice,
    ).json()
    a_alice = c.post(
        f"/api/projects/{p_alice['project_uuid']}/analysis",
        json={"name": "Export A", "analysis_type": "15N-CEST"},
        headers=h_alice,
    ).json()

    # Mark COMPLETED and create minimal run_dir
    analysis = db.query(models.Analysis).filter_by(analysis_uuid=a_alice["analysis_uuid"]).first()
    analysis.status = "COMPLETED"
    run_dir = Path(p_alice["local_directory_path"]) / "cest_fitting" / a_alice["analysis_uuid"]
    run_dir.mkdir(parents=True, exist_ok=True)
    db.commit()

    # Issue a valid signed token for Alice
    tok1 = generate_export_token(p_alice["project_uuid"], a_alice["analysis_uuid"], alice.id)

    # Revoke Alice's workspace grant BEFORE the token is redeemed
    grants = c.get("/api/admin/grants", params={"user_id": alice.id}, headers=h_admin).json()
    ws_grant = next(g for g in grants if g["root_kind"] == "workspace")
    assert c.delete(f"/api/admin/grants/{ws_grant['grant_uuid']}", headers=h_admin).status_code == 204

    r_zip = c.get(
        f"/api/projects/{p_alice['project_uuid']}/analysis/{a_alice['analysis_uuid']}/export",
        params={"token": tok1},
    )
    assert r_zip.status_code == 403
    assert r_zip.json()["detail"] == NEUTRAL_DENIED_MESSAGE

    # Deactivating user also blocks signed token download
    tok2 = generate_export_token(
        p_alice["project_uuid"],
        a_alice["analysis_uuid"],
        alice.id,
        validity_seconds=120,
    )
    assert c.put(f"/api/admin/users/{alice.id}/status", json={"is_active": False}, headers=h_admin).status_code == 200
    r_zip2 = c.get(
        f"/api/projects/{p_alice['project_uuid']}/analysis/{a_alice['analysis_uuid']}/export",
        params={"token": tok2},
    )
    assert r_zip2.status_code == 403
