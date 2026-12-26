"""Restoring the previous run of an analysis brings back everything that belongs to it."""
import json
import re
import shutil
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models
from app.routers import analysis as cest_router
from app.routers import cpmg as cpmg_router
from app.routers import exchange as exchange_router
from app.services.fitting.run_backup import backup_run
from app.services.results_bundle.ingest import ingest_results

TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"
OLDER, NEWER = "cest_step_grid", "single_step"

KINDS = {
    "cest": SimpleNamespace(
        type="15N-CEST", folder="cest_fitting", config="config.json",
        run=cest_router.run_cest_analysis, restore=cest_router.restore_cest_analysis,
        task="app.services.fitting.cest_tasks.run_cest_analysis_task",
    ),
    "cpmg": SimpleNamespace(
        type="CPMG", folder="cpmg_fitting", config="cpmg_config.json",
        run=cpmg_router.run_cpmg_analysis, restore=cpmg_router.restore_cpmg_analysis,
        task="app.services.fitting.cpmg_tasks.run_cpmg_analysis_task",
    ),
    "exchange": SimpleNamespace(
        type="EXCHANGE", folder="exchange_fitting", config="config.json",
        run=exchange_router.run_exchange_analysis, restore=exchange_router.restore_exchange_backup,
        task="app.routers.exchange.run_exchange_analysis_task",
    ),
}


class Lab:
    """One analysis whose runs finish at once, with the output of a real ChemEx run."""

    def __init__(self, tmp_path, kind):
        self.kind = KINDS[kind]
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        models.Base.metadata.create_all(bind=engine)
        self.db = sessionmaker(bind=engine)()
        self.user = models.User(email="u@lab.org", hashed_password="x", is_active=True)
        self.db.add(self.user)
        self.db.commit()
        project = models.Project(
            name="P", project_uuid="p1", user_id=self.user.id, local_directory_path=str(tmp_path)
        )
        self.db.add(project)
        self.db.commit()
        self.analysis = models.Analysis(
            name="Fit", analysis_uuid="a1", analysis_type=self.kind.type, status="SETUP", project_id=project.id
        )
        self.db.add(self.analysis)
        self.db.commit()
        self.dir = tmp_path / self.kind.folder / "a1"
        self.dir.mkdir(parents=True)

    def _call(self, route, **kwargs):
        return route(analysis=self.analysis, db=self.db, current_user=self.user, **kwargs)

    def start(self, run_hash):
        with patch(f"{self.kind.task}.apply_async") as sent:
            self._call(self.kind.run, request={"last_run_hash": run_hash, "last_run_timestamp": f"time of {run_hash}"})
        # What the worker does before ChemEx starts.
        backup_run(self.analysis.project, str(self.dir), sent.call_args.kwargs["args"][1])

    def run(self, tree, run_hash):
        self.start(run_hash)
        shutil.copytree(TREES / tree, self.dir / "Output")
        (self.dir / "chemex.log").write_text(f"log of {run_hash}")
        ingest_results(self.dir, analysis_uuid="a1", analysis_type=self.kind.type)
        self.analysis.status = "COMPLETED"
        self.db.commit()

    def stop_midway(self, *done):
        """Start a run and stop it. ``done``: residues of an individual fit that were finished."""
        self.start("stopped")
        (self.dir / "Output" / "G10").mkdir(parents=True)
        for residue in done:
            shutil.copytree(TREES / OLDER, self.dir / "Output" / residue)
        self.analysis.status = "CANCELLED"
        self.db.commit()

    def restore(self):
        return self._call(self.kind.restore)

    def results(self):
        request = MagicMock(headers={})
        with patch("app.services.results_bundle.tasks.ingest_results_task.delay"):
            reply = cest_router.get_analysis_results(request, MagicMock(headers={}), self.analysis)
        body = json.loads(reply.body) if hasattr(reply, "body") else reply
        return sorted(set(re.findall(r'"(?:chisqr|redchi)": ([0-9.]+)', json.dumps(body["results"]))))

    @property
    def config(self):
        return json.loads((self.dir / self.kind.config).read_text())


@pytest.fixture(params=list(KINDS))
def lab(tmp_path, request):
    return Lab(tmp_path, request.param)


@pytest.fixture
def two_runs(lab):
    lab.run(OLDER, "older")
    lab.older_results = lab.results()
    lab.run(NEWER, "newer")
    lab.newer_results = lab.results()
    assert lab.older_results != lab.newer_results
    return lab


def test_shows_the_results_of_the_previous_run_at_once(two_runs):
    two_runs.restore()
    assert two_runs.results() == two_runs.older_results


def test_brings_back_the_record_and_the_log_of_the_previous_run(two_runs):
    reply = two_runs.restore()
    assert (reply["last_run_hash"], reply["last_run_timestamp"]) == ("older", "time of older")
    assert (two_runs.config["last_run_hash"], two_runs.config["last_run_timestamp"]) == ("older", "time of older")
    assert (two_runs.dir / "chemex.log").read_text() == "log of older"


def test_restoring_again_returns_to_the_newer_run(two_runs):
    two_runs.restore()
    assert two_runs.restore()["last_run_hash"] == "newer"
    assert two_runs.results() == two_runs.newer_results
    assert two_runs.config["last_run_hash"] == "newer"
    assert (two_runs.dir / "chemex.log").read_text() == "log of newer"


def test_a_backup_without_a_record_clears_the_record(two_runs):
    """Backups made before the record was kept: the page must not compare with the wrong run."""
    (two_runs.dir / "last_run_bak.json").unlink()
    assert two_runs.restore()["last_run_hash"] == ""
    assert not two_runs.config.get("last_run_hash")


def test_a_run_that_never_started_leaves_the_backup_alone(two_runs):
    two_runs.start("cancelled in the queue")
    two_runs.start("cancelled as well")
    assert two_runs.restore()["last_run_hash"] == "newer"
    assert two_runs.results() == two_runs.newer_results


def test_a_failed_run_can_be_undone(two_runs):
    two_runs.start("failed")
    (two_runs.dir / "Output").mkdir()
    two_runs.analysis.status, two_runs.analysis.error_message = "FAILED", "ChemEx exited with return code 1."
    two_runs.db.commit()
    two_runs.restore()
    assert (two_runs.analysis.status, two_runs.analysis.error_message) == ("COMPLETED", None)
    assert two_runs.results() == two_runs.newer_results


@pytest.mark.parametrize("done", [(), ("G11",)], ids=["nothing finished", "one residue finished"])
def test_a_stopped_run_does_not_cost_the_last_good_one(two_runs, done):
    two_runs.stop_midway(*done)
    two_runs.stop_midway(*done)
    two_runs.start("next")
    assert not (two_runs.dir / "Output").exists()
    assert two_runs.restore()["last_run_hash"] == "newer"
    assert two_runs.results() == two_runs.newer_results
    assert (two_runs.dir / "chemex.log").read_text() == "log of newer"


def test_what_a_stopped_run_finished_is_kept_if_there_is_nothing_else(lab):
    lab.stop_midway("G11")
    lab.start("next")
    assert (lab.dir / "Output_bak" / "G11").is_dir()
    assert lab.analysis.has_backup


def test_a_stopped_run_is_not_offered_as_the_previous_one(two_runs):
    two_runs.stop_midway()
    assert two_runs.analysis.has_backup
    two_runs.restore()
    assert not two_runs.analysis.has_backup
    with pytest.raises(HTTPException) as refused:
        two_runs.restore()
    assert refused.value.status_code in (400, 404)
    assert two_runs.results() == two_runs.newer_results


def test_an_empty_backup_of_an_earlier_version_is_not_offered(lab):
    lab.run(OLDER, "older")
    (lab.dir / "Output_bak").mkdir()
    assert not lab.analysis.has_backup
    if lab.kind.folder == "cest_fitting":
        assert cest_router.get_cest_config(lab.analysis)["has_backup"] is False


def test_nothing_to_restore(lab):
    lab.run(OLDER, "older")
    with pytest.raises(HTTPException) as refused:
        lab.restore()
    assert refused.value.status_code in (400, 404)
    assert lab.config["last_run_hash"] == "older"
