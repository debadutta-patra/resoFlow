"""Stopping the ChemEx run of an analysis, whichever page or menu asks for it.

Only the worker can end a run: it started ChemEx, and in an installation only it can reach Podman.
So a stop is a request, which the worker sees within a second (``wait_for_job``). The API waits
for the outcome, and closes a run itself only when no worker has it.
"""

from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime, timezone

from ..path_auth import open_project_file
from .chemex_runner import cancel_chemex_job
from .worker_status import SharedAnswer, Unanswered, broker_connection

logger = logging.getLogger(__name__)

STOPPABLE = ("PENDING", "RUNNING", "CANCELLING")

# Usually it takes a second or two; the start of a run, which looks up the ChemEx image, some ten.
_WAIT_SECONDS = 15.0


def stop_run(db, analysis) -> bool:
    """End the run of an analysis, queued or running. True if this cancelled it.

    The status is CANCELLED only once ChemEx has ended and a new run can use the folder. A run that
    takes longer to end keeps its status, and the worker changes it later.
    """
    if analysis.status not in STOPPABLE:
        return False

    analysis.cancel_requested = True
    db.commit()

    task_id = _task_id(analysis)
    if task_id:
        _discard_if_queued(task_id)

    end = time.monotonic() + _WAIT_SECONDS
    while True:
        db.commit()  # gives the connection back while the workers are asked
        held = _worker_has(task_id)
        db.refresh(analysis)
        if analysis.status not in STOPPABLE:
            return analysis.status == "CANCELLED"
        if not held:
            break
        if time.monotonic() > end:
            logger.warning("Analysis %s is still being stopped", analysis.analysis_uuid)
            return False

    # It never started, or its worker is gone and may have left ChemEx behind.
    if analysis.launcher_handle:
        cancel_chemex_job(analysis.analysis_uuid)
    analysis.status = "CANCELLED"
    analysis.error_message = "Cancelled by user"
    analysis.completed_at = datetime.now(timezone.utc)
    db.commit()
    return True


def stop_reply(analysis) -> dict:
    """What a stop route answers: the status as it is, not as it was asked for."""
    if analysis.status == "CANCELLED":
        message = "Analysis cancelled successfully"
    elif analysis.status in STOPPABLE:
        message = "The fit is still being stopped"
    else:
        message = f"Analysis is already in {analysis.status} state"
    return {"message": message, "status": analysis.status}


def note_stop_in_log(analysis) -> None:
    if not analysis.log_path or not os.path.exists(analysis.log_path):
        return
    line = "=" * 60
    try:
        with open_project_file(analysis.project, analysis.log_path, "a") as f:
            f.write(f"\n\n{line}\nANALYSIS CANCELLED BY USER AT: {datetime.now().isoformat()}\n{line}\n")
    except Exception as exc:
        logger.warning("Could not note the stop in %s: %s", analysis.log_path, exc)


def _task_id(analysis) -> str | None:
    if analysis.celery_task_id or not analysis.parameters:
        return analysis.celery_task_id
    try:
        return json.loads(analysis.parameters).get("task_id")
    except (ValueError, AttributeError):
        return None


def _discard_if_queued(task_id: str) -> None:
    """Never with ``terminate``: that kills the task that has to end ChemEx, and ChemEx goes on."""
    from ...celery_app import celery_app

    try:
        with broker_connection() as connection:
            celery_app.control.revoke(task_id, connection=connection)
    except Exception as exc:
        logger.warning("Could not revoke task %s: %s", task_id, exc)


def _ask_active_task_ids() -> set[str]:
    from ...celery_app import celery_app

    with broker_connection() as connection:
        # A busy worker can miss the first question.
        replies = (
            celery_app.control.inspect(timeout=1.0, connection=connection).active()
            or celery_app.control.inspect(timeout=2.0, connection=connection).active()
        )
    return {task.get("id") for tasks in (replies or {}).values() for task in tasks or []}


_active_task_ids = SharedAnswer(_ask_active_task_ids, limit=6.0)


def _worker_has(task_id: str | None) -> bool:
    """Whether a worker is at work on the task. Takes a second, in which the workers answer."""
    if not task_id:
        return False
    try:
        # Never an earlier answer: the task may have started since, and ChemEx with it
        return task_id in _active_task_ids.get(asked_after=time.monotonic())
    except Unanswered as exc:  # without the broker nobody knows, but the worker still sees the request
        logger.warning("Could not ask the workers about task %s: %s", task_id, exc)
        time.sleep(1)
        return True
