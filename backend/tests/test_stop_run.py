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
from app.services.fitting.chemex_runner import run_chemex_job
from app.services.fitting.launchers import JobHandle, LocalLauncher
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


def test_the_fit_has_ended_when_the_stop_returns(db, tmp_path, revoked):
    _, analysis = make(db, tmp_path)
    run_dir = tmp_path / "run"
    shutil.copytree(INPUTS, run_dir)
    files = lambda folder: [f"{folder}/{f.name}" for f in sorted((run_dir / folder).glob("*.toml"))]
    spec = FitJobSpec(
        experiment_files=files("Experiments"), parameter_files=files("Parameters"), model="2st",
        include=["2N", "3N", "4N", "5N", "6N", "7N", "8N"], output_dir="Output", plot="nothing",
    )
    codes = []
    worker = threading.Thread(
        target=lambda: codes.append(run_chemex_job("a1", work_dir=run_dir, spec=spec, launcher_name="local"))
    )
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
    assert codes == [130]
    assert not (run_dir / "Output").exists() and not (run_dir / "Output.tmp").exists()
    db.expire_all()
    assert (analysis.status, analysis.launcher_handle) == ("CANCELLED", None)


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


@pytest.mark.parametrize("status", ["PENDING", "RUNNING", "CANCELLING"])
@pytest.mark.parametrize("kind", KINDS)
def test_every_page_stops_the_task_and_the_fit(db, tmp_path, revoked, kind, status):
    user, analysis = make(db, tmp_path, status, kind)
    with patch("app.services.fitting.stop_run.cancel_chemex_job") as cancel:
        reply = KINDS[kind][1](analysis=analysis, db=db, current_user=user)
    assert reply["status"] == "CANCELLED"
    assert revoked.call_args.args == ("task-1",) and revoked.call_args.kwargs["terminate"]
    cancel.assert_called_once_with("a1")
    assert (analysis.status, analysis.error_message) == ("CANCELLED", "Cancelled by user")
    assert "CANCELLED BY USER" in Path(analysis.log_path).read_text()


def test_the_runs_menu_stops_the_task_and_the_fit(db, tmp_path, revoked):
    user, analysis = make(db, tmp_path)
    with patch("app.services.fitting.stop_run.cancel_chemex_job") as cancel:
        reply = dashboard.cancel_user_run("a1", current_user=user, db=db)
    assert reply["status"] == "CANCELLED"
    assert revoked.call_args.args == ("task-1",)
    cancel.assert_called_once_with("a1")


@pytest.mark.parametrize("kind", KINDS)
def test_a_run_that_has_just_ended_keeps_its_result(db, tmp_path, revoked, kind):
    user, analysis = make(db, tmp_path, "COMPLETED", kind)
    with patch("app.services.fitting.stop_run.cancel_chemex_job") as cancel:
        reply = KINDS[kind][1](analysis=analysis, db=db, current_user=user)
    assert "status" not in reply
    assert analysis.status == "COMPLETED"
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
