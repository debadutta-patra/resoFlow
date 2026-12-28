"""Tests for the ViewSpec schema, legacy migration and persistence."""

from __future__ import annotations

import pytest

from app.services.structure.view_spec import (
    VIEW_SPEC_VERSION,
    ColorSpec,
    RepresentationSpec,
    SavedView,
    StructureSpec,
    ViewSpec,
    format_view_spec_dict,
    load_saved_views,
    load_view_spec,
    migrate_legacy_settings,
    to_legacy_settings,
)


# --- Migration from the flat pre-ViewSpec settings ----------------------------

def test_migrates_a_flat_legacy_settings_dict():
    spec = migrate_legacy_settings({
        "structure_file": "structures/1abc.cif",
        "analysis_uuid": "an-1",
        "step": "STEP1",
        "metric_key": "dw_ab",
        "chain": "B",
        "numbering": "label",
        "offset": 3,
        "all_chains": True,
        "scale": "log",
        "range_mode": "manual",
        "manual_min": -2.0,
        "manual_max": 2.0,
        "palette": "plasma",
        "reverse": True,
        "no_data_style": "hidden",
        "transform": "signed",
    })

    assert spec.version == VIEW_SPEC_VERSION
    assert spec.structure.file == "structures/1abc.cif"
    assert spec.structure.numbering == "label"
    assert spec.structure.chains == ["B"]
    assert spec.structure.offset == 3
    assert spec.structure.map_all_chains is True
    assert spec.metric.analysis_uuid == "an-1"
    assert spec.metric.step == "STEP1"
    assert spec.metric.name == "dw_ab"
    assert spec.metric.transform == "signed"
    assert spec.color.palette == "plasma"
    assert spec.color.reverse is True
    assert spec.color.scale == "log"
    assert spec.color.range.mode == "manual"
    assert spec.color.range.min == -2.0
    assert spec.color.range.max == 2.0
    assert spec.color.no_data_style == "hidden"


def test_migration_defaults_when_the_legacy_dict_is_empty():
    spec = migrate_legacy_settings({})

    assert spec.structure.numbering == "auth"
    assert spec.structure.chains == ["A"]
    assert spec.metric.transform is None  # "derive from the metric"
    assert spec.color.palette == "viridis"
    assert spec.color.range.mode == "auto"
    assert spec.representation.base == "putty"
    assert spec.representation.data_mode == "width_and_color"
    assert spec.scene.background == "theme"
    assert spec.scene.camera is None


def test_migration_drops_removed_legacy_knobs():
    spec = migrate_legacy_settings({
        "use_abs_for_thickness": False,
        "color_by_signed_value": False,
    })

    # Width always encodes magnitude, and the signed decision lives in
    # metric.transform; neither legacy flag should leak into the spec.
    assert not hasattr(spec.color, "use_abs_for_thickness")
    assert spec.metric.transform is None


def test_migration_resets_unrecognised_enum_values():
    spec = migrate_legacy_settings({
        "numbering": "authh",
        "scale": "square",
        "range_mode": "weird",
        "no_data_style": "invisible",
        "transform": "signedd",
    })

    assert spec.structure.numbering == "auth"
    assert spec.color.scale == "linear"
    assert spec.color.range.mode == "auto"
    assert spec.color.no_data_style == "thin_grey"
    assert spec.metric.transform is None


# --- Lenient loading ----------------------------------------------------------

def test_load_prefers_a_stored_view_spec_over_flat_keys():
    stored = {
        "analysis_uuid": "legacy-analysis",
        "palette": "magma",
        "view_spec": {
            "version": 1,
            "metric": {"analysis_uuid": "spec-analysis"},
            "color": {"palette": "cividis"},
        },
    }

    spec = load_view_spec(stored)

    assert spec.metric.analysis_uuid == "spec-analysis"
    assert spec.color.palette == "cividis"


def test_load_falls_back_to_migration_for_a_flat_dict():
    spec = load_view_spec({"analysis_uuid": "an-9", "palette": "inferno"})

    assert spec.metric.analysis_uuid == "an-9"
    assert spec.color.palette == "inferno"


def test_load_drops_unknown_keys_from_a_newer_version():
    stored = {
        "view_spec": {
            "version": 99,
            "something_new": {"a": 1},
            "color": {"palette": "viridis", "fancy_new_option": True},
        }
    }

    spec = load_view_spec(stored)

    assert spec.color.palette == "viridis"
    # The stored version is normalised to what this build understands.
    assert spec.version == VIEW_SPEC_VERSION


def test_load_survives_a_bad_value_without_raising():
    stored = {
        "view_spec": {
            "structure": {"offset": "not a number"},
            "color": {"scale": "nope"},
        }
    }

    spec = load_view_spec(stored)

    # The whole section resets rather than making the project unreadable.
    assert spec.structure.offset == 0
    assert spec.color.scale == "linear"


def test_load_handles_missing_and_non_dict_blobs():
    assert load_view_spec(None).structure.numbering == "auth"
    assert load_view_spec("garbage").structure.numbering == "auth"


# --- Round-trip ---------------------------------------------------------------

def test_format_then_load_round_trips():
    original = ViewSpec(
        structure=StructureSpec(file="structures/a.pdb", chains=["C"], offset=-4),
        color=ColorSpec(palette="blue_white_red", reverse=True),
    )

    restored = load_view_spec({"view_spec": format_view_spec_dict(original)})

    assert restored.structure.file == "structures/a.pdb"
    assert restored.structure.chains == ["C"]
    assert restored.structure.offset == -4
    assert restored.color.palette == "blue_white_red"
    assert restored.color.reverse is True


def test_legacy_projection_matches_the_flat_settings_shape():
    spec = ViewSpec(
        structure=StructureSpec(file="structures/a.cif", numbering="label", chains=["D"], offset=2),
        metric={"analysis_uuid": "an", "step": "STEP1", "name": "pb", "transform": "abs"},
        color=ColorSpec(palette="plasma", reverse=True),
    )

    legacy = to_legacy_settings(spec)

    assert legacy["structure_file"] == "structures/a.cif"
    assert legacy["chain"] == "D"
    assert legacy["numbering"] == "label"
    assert legacy["offset"] == 2
    assert legacy["metric_key"] == "pb"
    assert legacy["palette"] == "plasma"
    assert legacy["reverse"] is True
    assert legacy["transform"] == "abs"
    # Absent from the spec but required by the legacy shape.
    assert legacy["use_abs_for_thickness"] is True


# --- Saved views --------------------------------------------------------------

def test_saved_views_are_read_and_filtered():
    stored = {
        "saved_views": [
            {"id": "v1", "name": "Figure 2", "spec": {"color": {"palette": "cividis"}}},
            {"id": "", "name": "nameless id"},          # rejected
            {"name": "missing id"},                     # rejected
            "not a dict",                               # rejected
        ]
    }

    views = load_saved_views(stored)

    assert len(views) == 1
    assert views[0].id == "v1"
    assert views[0].name == "Figure 2"
    assert views[0].spec.color.palette == "cividis"


def test_saved_views_tolerate_a_missing_list():
    assert load_saved_views({}) == []
    assert load_saved_views(None) == []
    assert load_saved_views({"saved_views": "nope"}) == []


# --- API ----------------------------------------------------------------------

@pytest.fixture(scope="module")
def client_and_db():
    """Same in-memory SQLite harness as the other structure tests."""
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app import database, models
    from app.main import app as fastapi_app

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

    fastapi_app.dependency_overrides[database.get_db] = override_get_db
    client = TestClient(fastapi_app)
    yield client, TestingSessionLocal, engine
    fastapi_app.dependency_overrides.clear()


@pytest.fixture
def project_client(client_and_db, tmp_path, monkeypatch, request):
    """A minimal project with the structure viewer enabled."""
    monkeypatch.setenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", "true")
    import importlib

    import app.features
    import app.routers.structure

    importlib.reload(app.features)
    importlib.reload(app.routers.structure)

    from app import models, security
    from app.main import app as fastapi_app

    client, SessionLocal, _ = client_and_db
    db = SessionLocal()
    # The in-memory DB is module scoped, so every test needs its own project.
    slug = request.node.name.replace("[", "_").replace("]", "_")
    user = models.User(
        email=f"viewspec_{slug}@test.com",
        hashed_password=security.get_password_hash("password123"),
        full_name="ViewSpec User",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    project = models.Project(
        project_uuid=f"proj-viewspec-{slug}",
        name="ViewSpec Project",
        user_id=user.id,
        local_directory_path=str(tmp_path),
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    token = security.create_access_token({"sub": user.email})
    db.close()

    return client, {"Authorization": f"Bearer {token}"}, project.project_uuid


def test_settings_endpoint_returns_a_view_spec(project_client, client_and_db):
    client, headers, proj_uuid = project_client

    response = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["view_spec"]["version"] == VIEW_SPEC_VERSION
    assert body["view_spec"]["structure"]["numbering"] == "auth"
    assert body["saved_views"] == []
    # The legacy shape is still there for one release.
    assert body["settings"]["chain"] == "A"


def test_patching_a_view_spec_persists_it(project_client):
    client, headers, proj_uuid = project_client

    spec = format_view_spec_dict(ViewSpec(
        structure=StructureSpec(file="structures/1abc.cif", chains=["B"], offset=7),
        color=ColorSpec(palette="cividis", reverse=True),
        representation=RepresentationSpec(min_width=0.35),
    ))

    patched = client.patch(
        f"/api/projects/{proj_uuid}/structure/settings",
        headers=headers,
        json={"view_spec": spec},
    )
    assert patched.status_code == 200, patched.text

    fresh = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers)
    body = fresh.json()
    assert body["view_spec"]["structure"]["file"] == "structures/1abc.cif"
    assert body["view_spec"]["structure"]["chains"] == ["B"]
    assert body["view_spec"]["structure"]["offset"] == 7
    assert body["view_spec"]["color"]["palette"] == "cividis"
    assert body["view_spec"]["color"]["reverse"] is True
    assert body["view_spec"]["representation"]["min_width"] == 0.35
    # Legacy projection follows the spec.
    assert body["settings"]["palette"] == "cividis"


def test_legacy_patch_is_converted_to_a_view_spec(project_client):
    client, headers, proj_uuid = project_client

    response = client.patch(
        f"/api/projects/{proj_uuid}/structure/settings",
        headers=headers,
        json={"chain": "C", "palette": "magma", "offset": 5},
    )
    assert response.status_code == 200, response.text

    body = client.get(
        f"/api/projects/{proj_uuid}/structure/settings", headers=headers
    ).json()
    assert body["view_spec"]["structure"]["chains"] == ["C"]
    assert body["view_spec"]["color"]["palette"] == "magma"
    assert body["view_spec"]["structure"]["offset"] == 5


def test_patch_persists_when_the_project_already_has_settings(project_client, client_and_db):
    """Regression: a project with existing settings silently ignored PATCHes.

    Mutating the loaded ``settings`` dict in place and assigning the same object
    back left SQLAlchemy nothing to detect, so the UPDATE never ran. Every real
    project already has settings, which is why the saved view never changed.
    """
    client, headers, proj_uuid = project_client

    # Simulate a project saved by the previous version: flat legacy keys.
    from app import models

    _, SessionLocal, _ = client_and_db
    db = SessionLocal()
    project = db.query(models.Project).filter(models.Project.project_uuid == proj_uuid).first()
    project.settings = {
        "structure_viewer": {
            "structure_file": "structures/deleted.pdb",
            "chain": "A",
            "offset": 0,
        }
    }
    db.add(project)
    db.commit()
    db.close()

    spec = format_view_spec_dict(ViewSpec(
        structure=StructureSpec(file="structures/9JMT.cif", chains=["B"], offset=4),
    ))
    response = client.patch(
        f"/api/projects/{proj_uuid}/structure/settings",
        headers=headers,
        json={"view_spec": spec},
    )
    assert response.status_code == 200, response.text

    body = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers).json()
    assert body["view_spec"]["structure"]["file"] == "structures/9JMT.cif"
    assert body["view_spec"]["structure"]["chains"] == ["B"]
    assert body["view_spec"]["structure"]["offset"] == 4

    # And the stored blob is in the new shape, not the flat one.
    db = SessionLocal()
    project = db.query(models.Project).filter(models.Project.project_uuid == proj_uuid).first()
    stored = project.settings["structure_viewer"]
    db.close()
    assert "view_spec" in stored
    assert stored["view_spec"]["structure"]["file"] == "structures/9JMT.cif"


def test_patching_saved_views_round_trips(project_client):
    client, headers, proj_uuid = project_client

    saved = SavedView(id="v1", name="Figure 2", spec=ViewSpec())
    response = client.patch(
        f"/api/projects/{proj_uuid}/structure/settings",
        headers=headers,
        json={
            "saved_views": [
                {
                    "id": saved.id,
                    "name": saved.name,
                    "spec": format_view_spec_dict(saved.spec),
                }
            ]
        },
    )
    assert response.status_code == 200, response.text

    body = client.get(
        f"/api/projects/{proj_uuid}/structure/settings", headers=headers
    ).json()
    assert [v["id"] for v in body["saved_views"]] == ["v1"]
    assert body["saved_views"][0]["name"] == "Figure 2"
