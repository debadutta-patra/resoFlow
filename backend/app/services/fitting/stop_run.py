"""Stopping the ChemEx run of an analysis, whichever page or menu asks for it."""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone

from ..path_auth import open_project_file
from .chemex_runner import cancel_chemex_job

logger = logging.getLogger(__name__)

STOPPABLE = ("PENDING", "RUNNING", "CANCELLING")


def stop_run(db, analysis) -> bool:
    """End the run of an analysis, queued or running. False if there is none.

    When this returns, ChemEx no longer writes to the run folder: a new run can start there.
    """
    if analysis.status not in STOPPABLE:
        return False

    # First, and saved: the task looks at it before it calls a run failed or starts a queued one.
    analysis.cancel_requested = True
    db.commit()

    task_id = analysis.celery_task_id
    if not task_id and analysis.parameters:
        try:
            task_id = json.loads(analysis.parameters).get("task_id")
        except (ValueError, AttributeError):
            pass
    if task_id:
        from ...celery_app import celery_app

        try:
            celery_app.control.revoke(task_id, terminate=True, signal="SIGTERM")
        except Exception as exc:
            logger.warning("Could not revoke task %s of analysis %s: %s", task_id, analysis.analysis_uuid, exc)

    cancel_chemex_job(analysis.analysis_uuid)

    analysis.status = "CANCELLED"
    analysis.error_message = "Cancelled by user"
    analysis.completed_at = datetime.now(timezone.utc)
    db.commit()
    return True


def note_stop_in_log(analysis) -> None:
    if not analysis.log_path or not os.path.exists(analysis.log_path):
        return
    line = "=" * 60
    try:
        with open_project_file(analysis.project, analysis.log_path, "a") as f:
            f.write(f"\n\n{line}\nANALYSIS CANCELLED BY USER AT: {datetime.now().isoformat()}\n{line}\n")
    except Exception as exc:
        logger.warning("Could not note the stop in %s: %s", analysis.log_path, exc)
