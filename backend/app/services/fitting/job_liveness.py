"""Decide whether a RUNNING peak-fitting job still has work in Celery.

A job is a group of ``fit_cluster_task`` followed by ``compile_results_task``.
Only the id of the last one is stored on the job, so a job's tasks are found by
the job id each of them takes as its last argument.
"""

import logging
from datetime import datetime, timezone
from typing import Optional

from ... import models
from ...celery_app import celery_app
from .service import compile_results_task, fit_cluster_task

logger = logging.getLogger(__name__)

# Each cluster writes to the log when it starts and when it ends, so a quiet log
# means one long cluster, a wait in the queue, or a dead worker.
QUIET_SECONDS = 600

PEAKFIT_QUEUE = "peakfit"
_JOB_TASK_NAMES = {fit_cluster_task.name, compile_results_task.name}

# A worker busy with fits can miss the short timeout. It is asked again, with
# more patience, before the job is given up.
_INSPECT_TIMEOUTS = (0.5, 2.0)


def is_quiet(job: models.Job, log_mtime: Optional[float]) -> bool:
    """True when neither the dispatch nor the log of the job is recent."""
    if job.created_at is None:
        return False
    created = job.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    last_sign = max(created.timestamp(), log_mtime or 0.0)
    return datetime.now(timezone.utc).timestamp() - last_sign > QUIET_SECONDS


class PeakFitTaskProbe:
    """Celery's view of the peak-fitting tasks, asked for at most once per timeout.

    Create one per reconciliation: the answers are kept for its lifetime.
    """

    def __init__(self) -> None:
        self._snapshots: dict[float, tuple[bool, set[int]]] = {}

    def may_have_tasks(self, job_id: int) -> bool:
        """False only when Celery answered and holds no task that can be this job's."""
        try:
            for timeout in _INSPECT_TIMEOUTS:
                if timeout not in self._snapshots:
                    self._snapshots[timeout] = _snapshot(timeout)
                waiting, held = self._snapshots[timeout]
                if waiting or job_id in held:
                    return True
        except Exception as e:
            # An unreachable broker says nothing about the job.
            logger.warning(f"Could not ask Celery about peak-fitting jobs: {e}")
            return True
        return False


def _snapshot(timeout: float) -> tuple[bool, set[int]]:
    """Whether peak-fitting tasks wait in the queue, and the job ids workers hold.

    Asked in the order a task moves (queue, reserved, active), so that a task
    that moves on in between is not missed.
    """
    inspector = celery_app.control.inspect(timeout=timeout)
    waiting = _queue_length() > 0 and _queue_is_served(inspector)
    held = _job_ids(inspector.reserved()) | _job_ids(inspector.active())
    return waiting, held


def _queue_length() -> int:
    with celery_app.connection_for_read() as conn:
        try:
            return conn.default_channel.queue_declare(PEAKFIT_QUEUE, passive=True).message_count
        except conn.channel_errors:  # Redis has no key for an empty queue
            return 0


def _queue_is_served(inspector) -> bool:
    """Tasks left in the queue are only going to run if a worker takes them."""
    replies = inspector.active_queues() or {}
    return any(q.get("name") == PEAKFIT_QUEUE for queues in replies.values() for q in queues or [])


def _job_ids(replies: Optional[dict]) -> set[int]:
    ids = set()
    for tasks in (replies or {}).values():
        for task in tasks or []:
            if task.get("name") not in _JOB_TASK_NAMES:
                continue
            args = task.get("args") or []
            job_id = (task.get("kwargs") or {}).get("job_id", args[-1] if args else None)
            if isinstance(job_id, int):
                ids.add(job_id)
    return ids
