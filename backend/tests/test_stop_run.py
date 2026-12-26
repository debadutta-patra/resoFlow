"""Stopping a run ends ChemEx itself, not only the status on the page."""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import database, models
from app.routers import analysis as cest_router
from app.routers import cpmg as cpmg_router
from app.routers import dashboard
from app.routers import exchange as exchange_router
from app.services.fitting import cest_tasks, cpmg_tasks, exchange_tasks
from app.services.fitting import stop_run as stopping
from app.services.fitting.chemex_runner import run_chemex_job
from app.services.fitting.launchers import JobHandle, JobState, LocalLauncher, wait_for_job
from app.services.fitting.stop_run import stop_run
from resoflow.chemex_api.spec import FitJobSpec

INPUTS = Path(__file__).parent / "fixtures" / "baselines" / "2026.6.1" / "cpmg_15n_ip" / "inputs"
KINDS = {
    "cest": ("15N-CEST", cest_router.stop_cest_analysis, cest_tasks, "run_cest_analysis_task"),
    "cpmg": ("CPMG", cpmg_router.stop_cpmg_analysis, cpmg_tasks, "run_cpmg_analysis_task"),
    "exchange": ("EXCHANGE", exchange_router.stop_exchange_analysis, exchange_tasks, "run_exchange_analysis_task"),
}


@pytest.fixture
def db(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path}/app.db", connect_args={"check_same_thread": False})
    models.Base.metadata.create_all(bind=engine)
    sessions = sessionmaker(bind=engine)
    monkeypatch.setattr(database, "SessionLocal", sessions)
    with sessions() as session:
        yield session
    engine.dispose()


@pytest.fixture
def revoked():
    with patch("app.celery_app.celery_app.control.revoke") as revoke:
        yield revoke


@pytest.fixture
def busy(revoked):
    """The tasks the one worker is at work on."""
    tasks = set()
    with patch("app.celery_app.celery_app.control.inspect") as inspect:
        inspect.return_value.active.side_effect = lambda: {"worker": [{"id": t} for t in tasks]}
        yield tasks


@pytest.fixture
def cancel():
    """ChemEx ended by the API itself, which in an installation cannot reach Podman."""
    with patch("app.services.fitting.stop_run.cancel_chemex_job") as cancel:
        yield cancel


def make(db, tmp_path, status="RUNNING", kind="cpmg"):
    user = models.User(email="u@lab.org", hashed_password="x", is_active=True)
    db.add(user)
    db.commit()
    project = models.Project(name="P", project_uuid="p1", user_id=user.id, local_directory_path=str(tmp_path))
    db.add(project)
    db.commit()
    log = tmp_path / "chemex.log"
    log.write_text("")
    analysis = models.Analysis(
        name="Fit", analysis_uuid="a1", analysis_type=KINDS[kind][0], status=status, project_id=project.id,
        celery_task_id="task-1", log_path=str(log),
    )
    db.add(analysis)
    db.commit()
    return user, analysis


def until(condition, seconds=30):
    end = time.time() + seconds
    while not condition():
        assert time.time() < end, "waited too long"
        time.sleep(0.05)


def alive(pid):
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def test_the_worker_has_ended_the_fit_when_the_stop_returns(db, tmp_path, revoked, busy, cancel):
    _, analysis = make(db, tmp_path)
    run_dir = tmp_path / "run"
    shutil.copytree(INPUTS, run_dir)
    files = lambda folder: [f"{folder}/{f.name}" for f in sorted((run_dir / folder).glob("*.toml"))]
    spec = FitJobSpec(
        experiment_files=files("Experiments"), parameter_files=files("Parameters"), model="2st",
        include=["2N", "3N", "4N", "5N", "6N", "7N", "8N"], output_dir="Output", plot="nothing",
    )
    codes = []

    def task():
        codes.append(run_chemex_job("a1", work_dir=run_dir, spec=spec, launcher_name="local"))
        with database.SessionLocal() as own:
            own.query(models.Analysis).update({"status": "CANCELLED"})
            own.commit()
        busy.clear()

    busy.add("task-1")
    worker = threading.Thread(target=task)
    worker.start()

    def handle():
        db.expire_all()
        return analysis.launcher_handle

    until(lambda: handle() and (run_dir / "heartbeat").exists())
    pid = int(handle()["id"])
    assert alive(pid)

    assert stop_run(db, analysis)
    assert not alive(pid)
    worker.join(timeout=10)
    assert codes[0] in (130, 137, 143)
    assert not (run_dir / "Output").exists() and not (run_dir / "Output.tmp").exists()
    db.expire_all()
    assert (analysis.status, analysis.launcher_handle) == ("CANCELLED", None)
    cancel.assert_not_called()
    assert not revoked.call_args.kwargs.get("terminate")  # it would kill the task that ends ChemEx


def test_a_run_is_not_called_cancelled_while_chemex_goes_on(db, tmp_path, busy, monkeypatch):
    user, analysis = make(db, tmp_path)
    busy.add("task-1")
    monkeypatch.setattr(stopping, "_WAIT_SECONDS", 0)
    reply = cpmg_router.stop_cpmg_analysis(analysis=analysis, db=db, current_user=user)
    assert reply == {"message": "The fit is still being stopped", "status": "RUNNING"}
    assert analysis.cancel_requested
    assert Path(analysis.log_path).read_text() == ""


def test_without_the_broker_the_worker_is_still_asked(db, tmp_path, busy, cancel, monkeypatch):
    _, analysis = make(db, tmp_path)
    monkeypatch.setattr(stopping, "_WAIT_SECONDS", 0)
    with patch("app.celery_app.celery_app.control.inspect", side_effect=OSError("no broker")):
        assert not stop_run(db, analysis)
    assert (analysis.status, analysis.cancel_requested) == ("RUNNING", True)
    cancel.assert_not_called()


class SlowToStop:
    """A container that is gone only at the third attempt."""

    attempts = 0

    def cancel(self, handle):
        self.attempts += 1
        if self.attempts == 1:
            raise OSError("no answer from Podman")

    def poll(self, handle):
        return JobState.FAILED if self.attempts == 3 else JobState.RUNNING


def test_the_worker_tries_until_the_container_is_gone(tmp_path):
    launcher = SlowToStop()
    job = JobHandle("podman", "rf-chemex-a1", str(tmp_path))
    state = wait_for_job(launcher, job, poll_interval=0.05, stale_heartbeat_timeout=0, should_stop=lambda: True)
    assert (state, launcher.attempts) == (JobState.CANCELLED, 3)


def test_a_fit_stopped_while_it_is_prepared_does_not_start(db, tmp_path):
    _, analysis = make(db, tmp_path)
    analysis.cancel_requested = True
    db.commit()
    with patch.object(LocalLauncher, "submit") as submit:
        assert run_chemex_job("a1", work_dir=tmp_path / "run", spec=FitJobSpec(), launcher_name="local") == 130
    submit.assert_not_called()


def test_the_handle_can_be_saved_while_the_process_runs():
    process = subprocess.Popen([sys.executable, "-c", "pass"])
    process.wait()
    handle = JobHandle("local", str(process.pid), "/run", {"pid": process.pid, "proc": process})
    assert JobHandle.from_dict(json.loads(json.dumps(handle.to_dict()))).metadata == {"pid": process.pid}
    assert handle.metadata["proc"] is process  # the launcher itself goes on using it


def test_another_program_with_the_number_of_an_old_run_is_left_alone():
    other = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], start_new_session=True)
    try:
        LocalLauncher().cancel(JobHandle("local", str(other.pid), "/run", {"pid": other.pid, "pgid": other.pid}))
        assert other.poll() is None
    finally:
        other.kill()
        other.wait()


@pytest.mark.parametrize("left_behind", [False, True], ids=["queued", "worker gone"])
@pytest.mark.parametrize("kind", KINDS)
def test_every_page_closes_a_run_that_no_worker_has(db, tmp_path, revoked, busy, cancel, kind, left_behind):
    user, analysis = make(db, tmp_path, "RUNNING" if left_behind else "PENDING", kind)
    if left_behind:
        analysis.launcher_handle = {"launcher": "local", "id": "1"}
    reply = KINDS[kind][1](analysis=analysis, db=db, current_user=user)
    assert reply["status"] == "CANCELLED"
    assert revoked.call_args.args == ("task-1",)
    assert cancel.called == left_behind
    assert (analysis.status, analysis.error_message) == ("CANCELLED", "Cancelled by user")
    assert "CANCELLED BY USER" in Path(analysis.log_path).read_text()


def test_the_runs_menu_stops_a_run_too(db, tmp_path, revoked, busy):
    user, analysis = make(db, tmp_path)
    assert dashboard.cancel_user_run("a1", current_user=user, db=db)["status"] == "CANCELLED"
    assert revoked.call_args.args == ("task-1",)


@pytest.mark.parametrize("kind", KINDS)
def test_a_run_that_has_just_ended_keeps_its_result(db, tmp_path, revoked, cancel, kind):
    user, analysis = make(db, tmp_path, "COMPLETED", kind)
    reply = KINDS[kind][1](analysis=analysis, db=db, current_user=user)
    assert reply["status"] == analysis.status == "COMPLETED"
    cancel.assert_not_called()
    revoked.assert_not_called()


@pytest.mark.parametrize("kind", KINDS)
def test_a_run_stopped_in_the_queue_does_not_start(db, tmp_path, kind):
    _, analysis = make(db, tmp_path, "CANCELLED", kind)
    analysis.cancel_requested = True
    db.commit()
    _, _, tasks, name = KINDS[kind]
    with patch.object(tasks, "run_chemex_job") as run:
        getattr(tasks, name).run("a1", {})
    run.assert_not_called()
    db.expire_all()
    assert analysis.status == "CANCELLED"


@pytest.mark.parametrize("kind", ["cest", "cpmg"])
def test_a_fit_killed_by_the_stop_is_not_called_failed(db, tmp_path, kind):
    """ChemEx that does not react to the first signal is killed, and then has no exit code of its own."""
    _, analysis = make(db, tmp_path, "PENDING", kind)
    _, _, tasks, name = KINDS[kind]

    def killed(**_):
        with database.SessionLocal() as other:
            other.query(models.Analysis).update({"cancel_requested": True})
            other.commit()
        return 1

    with patch.object(tasks, "run_chemex_job", side_effect=killed), \
         patch.object(tasks, "get_chemex_image_info", return_value=(None, None)):
        getattr(tasks, name).run("a1", {"parameter_toml": "[GLOBAL]\nPB = 0.05\n", "method_toml": ""})
    db.expire_all()
    assert analysis.status == "CANCELLED", analysis.error_message
