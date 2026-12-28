"""Importing a project folder that resoFlow wrote, here or in another installation."""

import json
import os
import shutil

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models, schemas
from app.routers.projects import import_project
from app.services.json_sync import sync_project_to_json
from app.services.path_utils import to_container_path, to_host_path

# Folder and type of the analyses in the project.
ANALYSES = [("cest_fitting", "15N-CEST"), ("cpmg_fitting", "CPMG"), ("r1_fitting", "R1"), ("hetnoe_fitting", "hetNOE")]
# The path of the same project in a container, as projects used in both places have it.
ELSEWHERE = "/data/projects/Documents/protein"


@pytest.fixture()
def new_db():
    """A database with one user, as on a computer that has not seen the project."""
    sessions = []

    def create():
        engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        models.Base.metadata.create_all(engine)
        db = sessionmaker(bind=engine)()
        db.add(models.User(email="import@example.org", full_name="Import", hashed_password="x", is_active=True))
        db.commit()
        sessions.append(db)
        return db

    yield create
    for db in sessions:
        db.close()


@pytest.fixture()
def folder(tmp_path, new_db):
    """A project folder with two spectra and an analysis of each type, written by resoFlow."""
    root = tmp_path / "protein"
    db = new_db()
    project = models.Project(name="protein", local_directory_path=str(root), protein_sequence="MKV", user_id=1)
    for name, kind in (("cest_28hz", "CEST"), ("t1", "T1")):
        spectrum = models.Spectrum(spectrum_uuid=f"{name}-uuid", name=name, experiment_type=kind, b0=600.0, is_fitted=True,
                                   file_path=_file(root / f"{name}.ft2"), excluded_residues=["23"],
                                   results_json_path=_file(root / "peak_fitting" / name / "peak_fitting.json"),
                                   peaktable_json_path=_file(root / "peaktables" / f"{name}.json"))
        project.spectra.append(spectrum)
    for place, kind in ANALYSES:
        run = root / place / f"{place}-uuid"
        project.analyses.append(models.Analysis(
            analysis_uuid=run.name, name=f"{kind} run", analysis_type=kind, status="COMPLETED", parameters="{}",
            results_path=_file(run / "results.json"), log_path=_file(run / "chemex.log"),
        ))
    db.add(project)
    db.commit()
    sync_project_to_json(db, project)
    return root


def _file(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("{}")
    return str(path)


def _import(db, folder):
    user = db.query(models.User).one()
    return import_project(schemas.ProjectImportRequest(directory_path=str(folder)), current_user=user, db=db)


def _result_paths(project):
    return sorted(
        [path for s in project.spectra for path in (s.results_json_path, s.peaktable_json_path)]
        + [path for a in project.analyses for path in (a.results_path, a.log_path)]
    )


def _expected_paths(root):
    names = ("peak_fitting.json", "results.json", "chemex.log")
    return sorted(str(path) for path in root.rglob("*") if path.name in names or path.parent.name == "peaktables")


def _change_paths(folder, change):
    """Rewrite the paths of all results in the files of the project."""
    for path in folder.glob("*.json"):
        data = json.loads(path.read_text())
        for entry in [data, *data.get("analyses", [])]:
            for relative, absolute in (("fitting_file", "results_json_path"), ("peaktable_file", "peaktable_json_path"),
                                       ("results_file", "results_path"), ("log_file", "log_path")):
                if entry.get(relative):
                    entry[relative], entry[absolute] = change(entry[relative])
        path.write_text(json.dumps(data))


def test_path_utils(monkeypatch):
    monkeypatch.setenv("RESOFLOW_HOST_DATA_ROOT", "/home/testuser")
    monkeypatch.setenv("RESOFLOW_CONTAINER_DATA_ROOT", "/data/projects")
    assert to_container_path("/home/testuser/myproject") == "/data/projects/myproject"
    assert to_host_path("/data/projects/myproject") == "/home/testuser/myproject"


def test_everything_in_the_folder_is_imported(folder, new_db):
    project = _import(new_db(), folder)
    assert (project.name, project.protein_sequence, project.local_directory_path) == ("protein", "MKV", str(folder))
    assert sorted((s.name, s.experiment_type, s.b0, s.excluded_residues) for s in project.spectra) == [
        ("cest_28hz", "CEST", 600.0, ["23"]), ("t1", "T1", 600.0, ["23"]),
    ]
    assert sorted((a.analysis_type, a.status) for a in project.analyses) == sorted((kind, "COMPLETED") for _, kind in ANALYSES)
    assert _result_paths(project) == _expected_paths(folder)


def test_importing_again_changes_nothing(folder, new_db):
    db = new_db()
    first = _import(db, folder)
    before = first.id, _result_paths(first)
    again = _import(db, folder)
    assert (again.id, _result_paths(again)) == before
    assert (db.query(models.Project).count(), db.query(models.Spectrum).count(), db.query(models.Analysis).count()) == (1, 2, 4)


def test_a_never_run_analysis_of_an_old_folder_is_not_waiting(folder, new_db):
    index = folder / "project.json"
    data = json.loads(index.read_text())
    never_run, queued, *_ = data["analyses"]
    never_run.update(status="PENDING", log_path=None, log_file=None, results_path=None, results_file=None)
    queued.update(status="PENDING")
    index.write_text(json.dumps(data))
    project = _import(new_db(), folder)
    assert {a.analysis_type: a.status for a in project.analyses} == {
        "15N-CEST": "NOT_STARTED", "CPMG": "PENDING", "R1": "COMPLETED", "hetNOE": "COMPLETED",
    }


def test_deleting_an_imported_project_leaves_no_rows(folder, new_db):
    db = new_db()
    db.delete(_import(db, folder))
    db.commit()
    assert (db.query(models.Spectrum).count(), db.query(models.Analysis).count()) == (0, 0)


def test_a_copied_folder_uses_its_own_results(folder, new_db, tmp_path):
    copy = tmp_path / "elsewhere" / "copy"
    shutil.copytree(folder, copy)
    assert _result_paths(_import(new_db(), copy)) == _expected_paths(copy)


@pytest.mark.parametrize("relative", [True, False], ids=["relative", "absolute only"])
def test_results_written_in_another_installation_are_found(folder, new_db, relative):
    """The database held paths of a container, so the files name results outside the project."""
    def change(path):
        absolute = f"{ELSEWHERE}/{path}"
        return (os.path.relpath(absolute, folder) if relative else None), absolute

    _change_paths(folder, change)
    project = _import(new_db(), folder)
    assert _result_paths(project) == _expected_paths(folder)
    # The import writes the files again, now with paths inside the project.
    assert ELSEWHERE not in "".join(path.read_text() for path in folder.glob("*.json"))


def test_results_outside_the_project_are_refused(folder, new_db, tmp_path):
    """Also when the path looks like that of a result, but the project has no such file."""
    secret = _file(tmp_path / "other" / "cest_fitting" / "secret" / "results.json")
    _change_paths(folder, lambda path: (os.path.relpath(secret, folder), secret))
    db = new_db()
    with pytest.raises(HTTPException) as refused:
        _import(db, folder)
    assert refused.value.status_code == 403
    assert db.query(models.Project).count() == 0
