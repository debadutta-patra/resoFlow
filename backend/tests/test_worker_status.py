"""Asking the workers never blocks the API: not each other, and not the database."""

import os
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from celery import Celery
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import QueuePool

from app import celery_app as celery_module
from app import models
from app.routers import dashboard
from app.services.fitting import job_liveness, stop_run, worker_status
from app.services.fitting.worker_status import SharedAnswer, Unanswered

POLLS = 24
BOUND = 20.0  # seconds for all of them together, on a slow machine


@pytest.fixture
def broker(monkeypatch):
    """A broker inside the process, with Celery's own connection pools and no worker."""
    # Celery keeps one pool for each address, so every test needs its own
    app = Celery("test", broker=f"memory://localhost/{uuid.uuid4().hex}", set_as_current=False)
    assert app.conf.broker_pool_limit < POLLS
    for module in (celery_module, dashboard, job_liveness, worker_status):
        monkeypatch.setattr(module, "celery_app", app)
    monkeypatch.setattr(job_liveness, "_queue_length", lambda: 0)
    yield app
    # Threads of a failed test would wait on the full pools for ever
    app.pool.force_close_all()


@pytest.fixture
def engine(tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path}/app.db",
        connect_args={"check_same_thread": False},
        poolclass=QueuePool, pool_size=5, max_overflow=10,
    )
    models.Base.metadata.create_all(bind=engine)
    yield engine
    engine.dispose()


@pytest.fixture
def sessions(engine):
    return sessionmaker(bind=engine)


@pytest.fixture
def running(sessions, tmp_path):
    """The id of a user with one analysis at work."""
    log = tmp_path / "chemex.log"
    log.write_text("fitting\n")
    with sessions() as db:
        user = models.User(email="u@lab.org", full_name="U", hashed_password="x", is_active=True)
        db.add(user)
        db.commit()
        project = models.Project(name="P", user_id=user.id, local_directory_path=str(tmp_path))
        db.add(project)
        db.commit()
        db.add(models.Analysis(
            name="Fit", analysis_uuid="a1", analysis_type="CPMG", status="RUNNING", project_id=project.id,
            celery_task_id="task-1", log_path=str(log),
            created_at=datetime.now(timezone.utc) - timedelta(minutes=5),
        ))
        db.commit()
        return user.id


def at_once(call, count=POLLS):
    """Results of ``count`` calls started together. Fails if one has not returned in time."""
    results = []
    barrier = threading.Barrier(count)

    def run():
        barrier.wait()
        try:
            results.append(call())
        except Exception as exc:
            results.append(exc)

    threads = [threading.Thread(target=run, daemon=True) for _ in range(count)]
    for thread in threads:
        thread.start()
    end = time.monotonic() + BOUND
    for thread in threads:
        thread.join(max(0.0, end - time.monotonic()))
    stuck = sum(thread.is_alive() for thread in threads)
    assert not stuck, f"{stuck} of {count} calls did not return within {BOUND:.0f} s"
    return results


@pytest.mark.parametrize("route", [dashboard.get_active_runs, dashboard.get_dashboard])
def test_many_polls_at_once_all_return(broker, sessions, running, route):
    def poll():
        with sessions() as db:
            user = db.get(models.User, running)  # as the sign-in check does, with the session of the request
            return route(current_user=user, db=db)

    for reply in at_once(poll):
        assert not isinstance(reply, Exception), repr(reply)
        runs = reply["runs"] if isinstance(reply, dict) else reply.runs
        assert [run.status for run in runs] == ["RUNNING"]
    assert worker_status.held_task_ids() == set()  # the broker answers, and there is no worker


def test_many_questions_about_peak_fits_and_stops_all_return(broker):
    def ask():
        stop_run._discard_if_queued("task-1")
        return stop_run._worker_has("task-1"), job_liveness.PeakFitTaskProbe().may_have_tasks(1)

    assert at_once(ask) == [(False, False)] * POLLS  # the broker answers, and there is no worker


class Workers:
    """Stands in for ``control.inspect``: the ids of the tasks that one worker runs."""

    def __init__(self, monkeypatch):
        self.tasks = []
        self.asked = 0
        self.on_ask = lambda: None
        monkeypatch.setattr(worker_status.celery_app.control, "inspect", self.inspect)
        # With no answers left from an earlier test
        monkeypatch.setattr(worker_status, "_held_task_ids", SharedAnswer(worker_status._ask_held_task_ids, limit=4.0))

    def inspect(self, timeout, connection=None):
        self.asked += 1
        self.on_ask()
        return self

    def active(self):
        return {"worker": [{"id": task} for task in self.tasks]}

    def reserved(self):
        return {"worker": []}


@pytest.fixture
def workers(monkeypatch):
    return Workers(monkeypatch)


@pytest.fixture
def quiet(sessions, running, tmp_path):
    """The run wrote nothing for an hour: only a worker can tell that it is alive."""
    hour_ago = time.time() - 3600
    os.utime(tmp_path / "chemex.log", (hour_ago, hour_ago))
    return running


def status_after_a_poll(sessions, user_id):
    with sessions() as db:
        dashboard.reconcile_orphaned_runs(db, user_id)
        return db.query(models.Analysis).one().status


def test_no_database_connection_is_held_while_the_workers_are_asked(engine, sessions, quiet, workers):
    held = []
    workers.on_ask = lambda: held.append(engine.pool.checkedout())
    assert status_after_a_poll(sessions, quiet) == "FAILED"
    assert held == [0, 0]  # asked again before the run is given up


def test_a_quiet_run_in_a_worker_goes_on(sessions, quiet, workers):
    workers.tasks = ["task-1"]
    assert status_after_a_poll(sessions, quiet) == "RUNNING"


@pytest.mark.parametrize("status", ["RUNNING", "PENDING"])
def test_an_unreachable_broker_does_not_fail_a_run(sessions, quiet, workers, status):
    with sessions() as db:
        db.query(models.Analysis).update({"status": status})
        db.commit()

    def refuse():
        raise ConnectionError("broker is down")

    workers.on_ask = refuse
    assert status_after_a_poll(sessions, quiet) == status


def test_an_earlier_answer_does_not_fail_a_run(sessions, quiet, workers, monkeypatch):
    """The worker may have taken the task since."""
    monkeypatch.setattr(worker_status, "_FRESH_SECONDS", 60.0)
    assert worker_status.held_task_ids() == set()
    workers.tasks = ["task-1"]
    assert status_after_a_poll(sessions, quiet) == "RUNNING"
    assert workers.asked == 2


def test_a_run_that_ends_during_the_check_keeps_its_result(sessions, quiet, workers):
    def finish():
        if workers.asked == 2:
            with sessions() as db:
                db.query(models.Analysis).update({"status": "COMPLETED"})
                db.commit()

    workers.on_ask = finish
    assert status_after_a_poll(sessions, quiet) == "COMPLETED"


def test_callers_share_one_answer(monkeypatch):
    monkeypatch.setattr(worker_status, "_FRESH_SECONDS", 60.0)
    asked = []

    def ask():
        time.sleep(0.2)
        asked.append(1)
        return "answer"

    answer = SharedAnswer(ask, limit=10)
    assert at_once(answer.get) == ["answer"] * POLLS
    assert len(asked) == 1
    answer.get(asked_after=time.monotonic())
    assert len(asked) == 2


def test_a_caller_that_needs_a_later_answer_does_not_take_the_one_on_its_way():
    first, go_on = threading.Event(), threading.Event()
    answers = iter(["early", "late"])

    def ask():
        first.set()
        go_on.wait(10)
        return next(answers)

    answer = SharedAnswer(ask, limit=10)
    threading.Thread(target=answer.get, daemon=True).start()
    assert first.wait(10)
    asked_after = time.monotonic()
    threading.Timer(0.1, go_on.set).start()
    assert answer.get(asked_after) == "late"


def test_a_broker_that_hangs_holds_nobody_up():
    hang, asked = threading.Event(), []

    def ask():
        asked.append(1)
        hang.wait()

    answer = SharedAnswer(ask, limit=0.5)
    start = time.monotonic()
    assert all(isinstance(reply, Unanswered) for reply in at_once(answer.get))
    with pytest.raises(Unanswered):
        answer.get()
    assert time.monotonic() - start < 5
    assert len(asked) == 1  # no thread is added to one that hangs
    hang.set()


def test_two_questions_on_one_connection_are_both_heard():
    """Redis goes on reading the first reply queue for this long, and the second answer waits."""
    with worker_status.broker_connection() as connection:
        assert connection.transport_options["polling_interval"] < worker_status._REPLY_SECONDS / 2
