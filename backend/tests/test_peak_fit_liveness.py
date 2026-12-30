"""A RUNNING peak-fitting job is failed only when there is evidence that it stopped."""

import os
import time
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models
from app.routers.dashboard import reconcile_orphaned_runs
from app.services.fitting import job_liveness
from app.services.fitting.service import compile_results_task, fit_cluster_task

HOUR = 3600


class FakeCelery:
    """Stands in for the replies of the workers and the length of the queue."""

    def __init__(self):
        self.active_tasks = []
        self.reserved_tasks = []
        self.queued = 0
        self.workers = ["celery@host"]
        self.answers_from = 0.0  # shortest timeout the workers answer within
        self.broker_down = False
        self.on_ask = None
        self.asked = 0

    def inspect(self, timeout, connection=None):
        self.asked += 1
        if self.broker_down:
            raise ConnectionError("broker is down")
        if self.on_ask:
            self.on_ask()
        outer = self

        class Inspector:
            def _reply(self, value):
                if timeout < outer.answers_from or not outer.workers:
                    return None
                return {name: value for name in outer.workers}

            def active(self):
                return self._reply(outer.active_tasks)

            def reserved(self):
                return self._reply(outer.reserved_tasks)

            def active_queues(self):
                return self._reply([{"name": "peakfit"}])

        return Inspector()


def cluster_task(job_id):
    return {"id": "x", "name": fit_cluster_task.name, "args": [{"CLUSTID": 1}, {}, job_id], "kwargs": {}}


@pytest.fixture
def celery(monkeypatch):
    fake = FakeCelery()
    monkeypatch.setattr(job_liveness.celery_app.control, "inspect", fake.inspect)
    monkeypatch.setattr(job_liveness, "_queue_length", lambda: fake.queued)
    return fake


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    models.Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


@pytest.fixture
def make_job(db, tmp_path):
    user = models.User(email="fit@test.com", full_name="Fit", hashed_password="x", is_active=True)
    db.add(user)
    db.commit()
    project = models.Project(name="P", local_directory_path=str(tmp_path), user_id=user.id)
    db.add(project)
    db.commit()

    def _make(age, log="INFO - Starting fitting with 12 peaks...\n", log_age=None, status="RUNNING"):
        log_path = None
        if log is not None:
            log_path = tmp_path / "fitting.log"
            log_path.write_text(log)
            stamp = time.time() - (age if log_age is None else log_age)
            os.utime(log_path, (stamp, stamp))
        job = models.Job(
            project_id=project.id,
            status=status,
            total_clusters=30,
            completed_clusters=29,
            log_path=str(log_path) if log_path else None,
            created_at=datetime.now(timezone.utc) - timedelta(seconds=age),
        )
        db.add(job)
        db.commit()
        return job

    return _make


def reconciled(db, job):
    reconcile_orphaned_runs(db, job.project.user_id)
    db.refresh(job)
    return job.status


def test_long_job_with_recent_log_stays_running(db, celery, make_job):
    job = make_job(age=HOUR, log_age=200)
    assert reconciled(db, job) == "RUNNING"
    assert celery.asked == 0  # the log is enough, the workers are not disturbed


@pytest.mark.parametrize("held", ["active_tasks", "reserved_tasks"])
def test_quiet_job_with_a_task_in_a_worker_stays_running(db, celery, make_job, held):
    """The last cluster can compute for longer than any log timeout."""
    job = make_job(age=2 * HOUR, log_age=HOUR)
    setattr(celery, held, [cluster_task(job.id)])
    assert reconciled(db, job) == "RUNNING"


def test_quiet_job_compiling_its_results_stays_running(db, celery, make_job):
    job = make_job(age=2 * HOUR, log_age=HOUR)
    celery.active_tasks = [{"name": compile_results_task.name, "args": [[]], "kwargs": {"job_id": job.id}}]
    assert reconciled(db, job) == "RUNNING"


def test_job_waiting_behind_other_work_stays_running(db, celery, make_job):
    job = make_job(age=HOUR, log=None)
    celery.queued = 30
    assert reconciled(db, job) == "RUNNING"


def test_busy_worker_that_answers_late_is_heard(db, celery, make_job):
    job = make_job(age=2 * HOUR, log_age=HOUR)
    celery.active_tasks = [cluster_task(job.id)]
    celery.answers_from = 1.0
    assert reconciled(db, job) == "RUNNING"


def test_unreachable_broker_is_not_evidence(db, celery, make_job):
    job = make_job(age=2 * HOUR, log_age=HOUR)
    celery.broker_down = True
    assert reconciled(db, job) == "RUNNING"


@pytest.mark.parametrize("log", [None, "INFO - Starting fitting with 12 peaks...\n"])
def test_job_whose_worker_died_is_failed(db, celery, make_job, log):
    job = make_job(age=2 * HOUR, log=log, log_age=HOUR)
    celery.workers = []
    celery.queued = 5  # nobody is left to take these
    assert reconciled(db, job) == "FAILED"
    assert job.error_message
    assert job.completed_at is not None


def test_job_lost_by_a_restarted_worker_is_failed(db, celery, make_job):
    """The new worker runs other tasks: another job's, and an analysis with the same number."""
    job = make_job(age=2 * HOUR, log_age=HOUR)
    celery.active_tasks = [
        cluster_task(job.id + 1),
        {"name": "app.services.fitting.cest_tasks.run_cest_analysis_task", "args": [job.id], "kwargs": {}},
    ]
    assert reconciled(db, job) == "FAILED"


def test_job_that_finishes_during_the_check_is_not_overwritten(db, celery, make_job):
    job = make_job(age=2 * HOUR, log_age=HOUR)

    def finish():
        db.query(models.Job).filter(models.Job.id == job.id).update(
            {"status": "COMPLETED"}, synchronize_session=False
        )

    celery.on_ask = finish
    assert reconciled(db, job) == "COMPLETED"


def test_error_in_the_log_fails_the_job(db, celery, make_job):
    job = make_job(age=30, log="2026-12-01 - ERROR - Error fitting cluster 3: boom\n")
    assert reconciled(db, job) == "FAILED"
    assert "boom" in job.error_message


def test_error_of_an_earlier_fit_does_not_fail_the_next_one(db, celery, make_job):
    """All fits of a spectrum append to the same log."""
    job = make_job(age=30, log="2026-12-01 - ERROR - Error fitting cluster 3: boom\n")
    celery.active_tasks = [cluster_task(job.id)]
    assert reconciled(db, job) == "RUNNING"


def test_finished_log_completes_the_job(db, celery, make_job):
    job = make_job(age=2 * HOUR, log="INFO - FITTING COMPLETE. Compiling final results...\n")
    assert reconciled(db, job) == "COMPLETED"


def test_pending_jobs_behave_as_before(db, celery, make_job):
    young = make_job(age=30, log=None, status="PENDING")
    old = make_job(age=120, log=None, status="PENDING")
    assert reconciled(db, young) == "PENDING"
    db.refresh(old)
    assert old.status == "FAILED"
    assert "never started" in old.error_message


@pytest.mark.parametrize("status", ["COMPLETED", "FAILED"])
def test_finished_jobs_are_left_alone(db, celery, make_job, status):
    job = make_job(age=2 * HOUR, status=status)
    assert reconciled(db, job) == status
    assert celery.asked == 0
