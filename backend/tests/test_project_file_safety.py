"""project.json and the files of a spectrum hold the old or the new content, never a part."""

from __future__ import annotations

import errno
import json
import os
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models
from app.services import json_sync
from app.services.fitting import service
from app.services.path_auth import PathAuthError, build_path_auth_context
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401


@pytest.fixture()
def project(tmp_path, monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    models.Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(service, "SessionLocal", sessionmaker(bind=engine))
    db = service.SessionLocal()
    db.add(models.User(id=1, email="a@example.org", hashed_password="x", is_active=True))
    project = models.Project(name="protein", local_directory_path=str(tmp_path), user_id=1)
    project.spectra = [models.Spectrum(spectrum_uuid=u, name=u, file_path=f"/data/{u}.ft2") for u in ("one", "two")]
    db.add(project)
    db.commit()
    yield project
    db.close()


def _full_disk(monkeypatch):
    def no_space(_fd):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(os, "fsync", no_space)


def _sync(project, value):
    project.name = value
    project.spectra[0].name = value
    json_sync.sync_project_to_json(None, project)


SAVES = [
    pytest.param(_sync, "project.json", id="project"),
    pytest.param(_sync, "spectrum_one.json", id="spectrum"),
    pytest.param(lambda p, v: json_sync.save_peaktable_to_json(p.spectra[0], p.local_directory_path, [{"name": v}]),
                 "peaktables/peaktable_one.json", id="peaktable"),
    pytest.param(lambda p, v: json_sync.save_fitting_to_json(
        p.spectra[0], p.local_directory_path, [{"assignment": v, "plane": 0}], {}, fitting_dir=f"{p.local_directory_path}/fit"),
        "fit/peak_fitting_one.json", id="fit"),
]


@pytest.mark.parametrize("save,name", SAVES)
def test_a_failed_save_leaves_the_previous_file(project, tmp_path, monkeypatch, save, name):
    save(project, "old")
    before = (tmp_path / name).read_bytes()
    assert b"old" in before

    with monkeypatch.context() as patched:
        _full_disk(patched)
        with pytest.raises(OSError, match="No space left"):
            save(project, "new")
    assert (tmp_path / name).read_bytes() == before

    save(project, "new")
    assert b"new" in (tmp_path / name).read_bytes()
    assert list(tmp_path.rglob("*.tmp")) == []


def test_only_changed_files_are_written(project, tmp_path, monkeypatch):
    _sync(project, "old")
    written = []
    replace = json_sync.replace_project_file
    monkeypatch.setattr(json_sync, "replace_project_file",
                        lambda p, path, text: (written.append(os.path.basename(path)), replace(p, path, text)))
    json_sync.sync_project_to_json(None, project)
    assert written == []

    project.spectra[1].b0 = 600.0
    json_sync.sync_project_to_json(None, project)
    assert written == ["spectrum_two.json"]


@pytest.mark.parametrize("damaged", [b"", b'{"name": "ol', b"\xff\xfe"])
def test_a_damaged_file_is_written_again(project, tmp_path, damaged):
    _sync(project, "old")
    good = (tmp_path / "project.json").read_bytes()
    (tmp_path / "project.json").write_bytes(damaged)
    json_sync.sync_project_to_json(None, project)
    assert (tmp_path / "project.json").read_bytes() == good


def test_a_refit_that_cannot_be_saved_keeps_the_previous_fit(project, tmp_path, monkeypatch):
    folder = tmp_path / "peak_fitting" / "spectrum_one"
    folder.mkdir(parents=True)
    (folder / "fitting.log").write_text("log")
    db = service.SessionLocal()
    job = models.Job(project_id=project.id, spectrum_id=project.spectra[0].id, status="RUNNING",
                     log_path=str(folder / "fitting.log"))
    db.add(job)
    db.commit()
    result = folder / "peak_fitting_one.json"
    backup = folder / "peak_fitting_one_bak.json"

    def fit(name):
        service.compile_results_task([[{"assignment": name, "clustid": 1, "plane": 0, "chisqr": 1.0}]], job.id)

    fit("first")
    before = result.read_bytes()
    assert json.loads(before)["results"][0]["assignment"] == "first"

    with monkeypatch.context() as patched:
        _full_disk(patched)
        with pytest.raises(OSError, match="No space left"):
            fit("second")
    assert result.read_bytes() == before
    assert not backup.exists()
    db.refresh(job)
    assert job.status == "FAILED"

    fit("second")
    assert json.loads(result.read_text())["results"][0]["assignment"] == "second"
    assert backup.read_bytes() == before

    # A failure later on leaves the older backup too.
    second = result.read_bytes()
    with monkeypatch.context() as patched:
        _full_disk(patched)
        with pytest.raises(OSError, match="No space left"):
            fit("third")
    assert (result.read_bytes(), backup.read_bytes()) == (second, before)
    db.close()


@pytest.mark.parametrize("missing", ["log file", "run folder", "log path"])
def test_a_fit_is_saved_without_its_log(project, tmp_path, missing):
    folder = tmp_path / "peak_fitting" / "spectrum_one"
    if missing == "log file":
        folder.mkdir(parents=True)
    db = service.SessionLocal()
    job = models.Job(project_id=project.id, spectrum_id=project.spectra[0].id, status="RUNNING",
                     log_path=None if missing == "log path" else str(folder / "fitting.log"))
    db.add(job)
    db.commit()

    def fit(name):
        service.compile_results_task([[{"assignment": name, "clustid": 1, "plane": 0, "chisqr": 1.0}]], job.id)
        db.refresh(job)
        assert job.status == "COMPLETED"
        return json.loads(Path(job.spectrum.results_json_path).read_text())["results"][0]["assignment"]

    assert fit("first") == "first"
    if missing != "log path":
        assert Path(job.spectrum.results_json_path).parent == folder
        assert fit("second") == "second"
        backup = json.loads((folder / "peak_fitting_one_bak.json").read_text())
        assert backup["results"][0]["assignment"] == "first"
    db.close()


def test_a_link_out_of_the_project_is_not_written(multi_user_env):  # noqa: F811
    layout = multi_user_env["layout"]
    db = multi_user_env["db"]
    project = models.Project(name="p", local_directory_path=str(layout["alice_ws"]))
    project._path_auth_ctx = ctx = build_path_auth_context(db, multi_user_env["alice"])
    victim = layout["bob_ws"] / "project.json"
    victim.write_text("bob")
    (layout["alice_ws"] / "project.json").unlink(missing_ok=True)
    (layout["alice_ws"] / "project.json").symlink_to(victim)
    with pytest.raises(PathAuthError):
        json_sync.sync_project_to_json(db, project, auth_ctx=ctx)
    assert victim.read_text() == "bob"
