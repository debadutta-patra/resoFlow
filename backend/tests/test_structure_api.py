"""Tests for Structure Viewer API endpoints."""

import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import database, models, security
from app.main import app


@pytest.fixture(scope="module")
def client_and_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    models.Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[database.get_db] = override_get_db
    client = TestClient(app)
    yield client, TestingSessionLocal, engine
    app.dependency_overrides.clear()


def test_structure_endpoints_404_when_disabled(client_and_db, monkeypatch):
    """All structure endpoints should return 404 when feature flag is disabled."""
    # Ensure feature flag is disabled
    monkeypatch.delenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", raising=False)
    
    import importlib
    import app.features
    importlib.reload(app.features)
    import app.routers.structure
    importlib.reload(app.routers.structure)

    client, SessionLocal, _ = client_and_db
    db = SessionLocal()

    user = models.User(
        email="test@test.com",
        hashed_password=security.get_password_hash("password123"),
        full_name="Test User",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    proj_dir = "/tmp/test_proj"
    os.makedirs(proj_dir, exist_ok=True)

    project = models.Project(
        project_uuid="proj-test",
        name="Test Project",
        user_id=user.id,
        local_directory_path=proj_dir,
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    token = security.create_access_token({"sub": user.email})
    headers = {"Authorization": f"Bearer {token}"}
    proj_uuid = project.project_uuid
    db.close()

    # Test all endpoints return 404 when feature disabled
    # Note: POST endpoints with request bodies return 422 before feature check
    endpoints = [
        ("GET", f"/api/projects/{proj_uuid}/structure/files", 404),
        ("POST", f"/api/projects/{proj_uuid}/structure/files", 422),  # needs multipart file
        ("POST", f"/api/projects/{proj_uuid}/structure/files/fetch", 422),  # needs JSON body
        ("DELETE", f"/api/projects/{proj_uuid}/structure/files/test.pdb", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/sources", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/metrics?analysis_uuid=test&step=STEP1", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/mapping?analysis_uuid=test&step=STEP1&metric_key=dw_ab", 404),
        ("POST", f"/api/projects/{proj_uuid}/structure/auto-offset", 422),  # needs JSON body
        ("GET", f"/api/projects/{proj_uuid}/structure/export/pymol?analysis_uuid=test&step=STEP1&metric_key=dw_ab", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/export/chimerax?analysis_uuid=test&step=STEP1&metric_key=dw_ab", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/export/csv?analysis_uuid=test&step=STEP1&metric_key=dw_ab", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/export/png?analysis_uuid=test&step=STEP1&metric_key=dw_ab", 404),
        ("GET", f"/api/projects/{proj_uuid}/structure/settings", 404),
        ("PATCH", f"/api/projects/{proj_uuid}/structure/settings", 404),  # feature flag checked first
    ]

    for method, url, expected_status in endpoints:
        if method == "GET":
            resp = client.get(url, headers=headers)
        elif method == "POST":
            if "files" in url and "fetch" not in url:
                # POST /files needs multipart, send empty form
                resp = client.post(url, headers=headers, data={})
            else:
                resp = client.post(url, headers=headers, json={})
        elif method == "DELETE":
            resp = client.delete(url, headers=headers)
        elif method == "PATCH":
            resp = client.patch(url, headers=headers, json={})
        
        assert resp.status_code == expected_status, f"{method} {url} returned {resp.status_code}: {resp.text}"
        if expected_status == 404:
            assert "not enabled" in resp.json()["detail"].lower()


def test_structure_files_crud_when_enabled(client_and_db, tmp_path, monkeypatch):
    """Test structure file CRUD when feature flag is enabled."""
    monkeypatch.setenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", "true")
    
    # Need to reload features module
    import importlib
    import app.features
    importlib.reload(app.features)
    import app.routers.structure
    importlib.reload(app.routers.structure)

    client, SessionLocal, _ = client_and_db
    db = SessionLocal()

    user = models.User(
        email="test2@test.com",
        hashed_password=security.get_password_hash("password123"),
        full_name="Test User 2",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    proj_dir = tmp_path / "proj"
    proj_dir.mkdir(parents=True, exist_ok=True)

    project = models.Project(
        project_uuid="proj-test2",
        name="Test Project 2",
        user_id=user.id,
        local_directory_path=str(proj_dir),
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    token = security.create_access_token({"sub": user.email})
    headers = {"Authorization": f"Bearer {token}"}
    proj_uuid = project.project_uuid
    db.close()

    # Test list files (empty initially)
    resp = client.get(f"/api/projects/{proj_uuid}/structure/files", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["files"] == []

    # Test upload file
    pdb_content = "ATOM      1  N   ALA A   1      10.000  20.000  30.000  1.00 20.00           N\n"
    files = {"file": ("test.pdb", pdb_content, "chemical/x-pdb")}
    resp = client.post(f"/api/projects/{proj_uuid}/structure/files", headers=headers, files=files)
    assert resp.status_code == 200
    data = resp.json()
    assert data["filename"] == "test.pdb"
    assert data["format"] == "pdb"
    assert data["source"] == "upload"
    assert data["size"] > 0

    # Test list files (now has one)
    resp = client.get(f"/api/projects/{proj_uuid}/structure/files", headers=headers)
    assert resp.status_code == 200
    files_list = resp.json()["files"]
    assert len(files_list) == 1
    assert files_list[0]["filename"] == "test.pdb"

    # Test download serves the raw coordinates (used by the Mol* viewer)
    resp = client.get(f"/api/projects/{proj_uuid}/structure/files/test.pdb", headers=headers)
    assert resp.status_code == 200
    assert "ATOM" in resp.text
    assert "chemical/x-pdb" in resp.headers.get("content-type", "")

    # Traversal attempts are rejected
    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/files/%2E%2E%2Fsecret.pdb",
        headers=headers,
    )
    assert resp.status_code in (400, 404)

    # Missing files return 404
    resp = client.get(f"/api/projects/{proj_uuid}/structure/files/nope.pdb", headers=headers)
    assert resp.status_code == 404

    # Test delete file
    resp = client.delete(f"/api/projects/{proj_uuid}/structure/files/test.pdb", headers=headers)
    assert resp.status_code == 204

    # Test list files (empty again)
    resp = client.get(f"/api/projects/{proj_uuid}/structure/files", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["files"] == []


def test_viewer_settings_persistence(client_and_db, tmp_path, monkeypatch):
    """Test viewer settings GET/PATCH persistence."""
    monkeypatch.setenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", "true")
    
    import importlib
    import app.features
    importlib.reload(app.features)
    import app.routers.structure
    importlib.reload(app.routers.structure)

    client, SessionLocal, _ = client_and_db
    db = SessionLocal()

    user = models.User(
        email="test3@test.com",
        hashed_password=security.get_password_hash("password123"),
        full_name="Test User 3",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    proj_dir = tmp_path / "proj"
    proj_dir.mkdir(parents=True, exist_ok=True)

    project = models.Project(
        project_uuid="proj-test3",
        name="Test Project 3",
        user_id=user.id,
        local_directory_path=str(proj_dir),
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    token = security.create_access_token({"sub": user.email})
    headers = {"Authorization": f"Bearer {token}"}
    proj_uuid = project.project_uuid
    db.close()

    # Get default settings
    resp = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers)
    assert resp.status_code == 200
    settings = resp.json()["settings"]
    assert settings["chain"] == "A"
    assert settings["offset"] == 0
    assert settings["palette"] == "viridis"
    assert settings["scale"] == "linear"

    # Update settings
    update = {
        "chain": "B",
        "offset": 5,
        "palette": "plasma",
        "scale": "log",
        "metric_key": "dw_ab",
        "analysis_uuid": "some-analysis-uuid",
    }
    resp = client.patch(f"/api/projects/{proj_uuid}/structure/settings", headers=headers, json=update)
    assert resp.status_code == 200
    settings = resp.json()["settings"]
    assert settings["chain"] == "B"
    assert settings["offset"] == 5
    assert settings["palette"] == "plasma"
    assert settings["scale"] == "log"
    assert settings["metric_key"] == "dw_ab"
    assert settings["analysis_uuid"] == "some-analysis-uuid"

    # Verify persistence by getting again
    resp = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers)
    assert resp.status_code == 200
    settings = resp.json()["settings"]
    assert settings["chain"] == "B"
    assert settings["offset"] == 5
    assert settings["palette"] == "plasma"
    assert settings["scale"] == "log"