# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Celery task that runs one stage of a processing run."""

from __future__ import annotations

import logging
import re
import shutil
from pathlib import Path

from ... import database, models
from ...celery_app import celery_app
from ..path_auth import PathAuthError, PathCapability, build_worker_auth_context, open_beneath
from . import checks, engine, runs
from .errors import ProcessingError
from .recipe import ProcessingForm

logger = logging.getLogger(__name__)

_NMRPIPE_VERSION = re.compile(rb"^NMRPipe installation ([0-9.]+)$", re.MULTILINE)
# What a script with ``-xP0 Auto`` prints before it processes the planes.
_AUTO_P0 = re.compile(rb"^\s*Auto-Phase xP0: *(-?[0-9.]+)\s*$", re.MULTILINE)


def _prepare_folder(stage: str, run_dir: Path, scripts: dict[str, str]) -> None:
    """Remove what an earlier attempt left and write the scripts, always from the database."""
    for name in ("fid", "ft") if stage == "convert" else ("ft",):
        shutil.rmtree(run_dir / name, ignore_errors=True)
        (run_dir / name).mkdir()
    (run_dir / runs.SPECTRUM_FILE).unlink(missing_ok=True)
    for name, text in scripts.items():
        with open_beneath(run_dir, run_dir / name, "w", encoding="utf-8") as f:
            f.write(text)


@celery_app.task(bind=True)
def run_processing_stage_task(self, run_uuid: str, stage: str) -> None:
    task_id = self.request.id
    db = next(database.get_db())
    try:
        claimed = (
            db.query(models.ProcessingRun)
            .filter(
                models.ProcessingRun.run_uuid == run_uuid,
                models.ProcessingRun.celery_task_id == task_id,
                models.ProcessingRun.status == "PENDING",
            )
            .update({"status": "RUNNING"}, synchronize_session=False)
        )
        db.commit()
        if not claimed:
            return  # cancelled or deleted while it waited
        run = db.query(models.ProcessingRun).filter_by(run_uuid=run_uuid).one()
        run_id = run.id
        try:
            _run_stage(db, run, stage, task_id)
        except engine.Stopped:
            pass  # whoever cancelled it has already recorded that
        except (ProcessingError, PathAuthError) as exc:
            db.rollback()
            message = exc.user_message if isinstance(exc, PathAuthError) else str(exc)
            runs.finish(db, run_id, task_id, "FAILED", error=message)
        except Exception:
            logger.exception("Processing run %s failed", run_uuid)
            db.rollback()
            runs.finish(
                db, run_id, task_id, "FAILED", error="An unexpected error occurred. See the server log."
            )
    finally:
        db.close()


def _authorized_directory(db, run: models.ProcessingRun, task_id: str) -> Path:
    ctx = build_worker_auth_context(db, run.project.user_id, task_id=task_id)
    return runs.run_directory(run, ctx, PathCapability.WRITE, db=db)


def _run_stage(db, run: models.ProcessingRun, stage: str, task_id: str) -> None:
    run_dir = _authorized_directory(db, run, task_id)
    if not run_dir.is_dir():
        raise ProcessingError("The run folder no longer exists.")
    run_id, run_uuid, planes = run.id, run.run_uuid, run.recipe["planes"]
    _prepare_folder(stage, run_dir, run.recipe["scripts"])

    def should_stop() -> bool:
        db.rollback()  # end the transaction, so that the next read sees other sessions' commits
        row = (
            db.query(models.ProcessingRun.status, models.ProcessingRun.celery_task_id)
            .filter(models.ProcessingRun.id == run_id)
            .first()
        )
        return row is None or row.status != "RUNNING" or row.celery_task_id != task_id

    log_path = run_dir / runs.LOG_FILE
    with open_beneath(run_dir, log_path, "wb") as log:
        code = engine.run_script(stage, run_dir, run_uuid, task_id, log, should_stop)
    if should_stop():
        raise engine.Stopped
    if code != 0:
        raise ProcessingError(f"The script ended with an error (exit code {code}). See the log.")

    # Access may have been withdrawn while the script ran.
    db.refresh(run)
    run_dir = _authorized_directory(db, run, task_id)
    warnings = list(run.warnings or [])
    if stage == "convert":
        checks.check_fids(run_dir, planes)
    else:
        warnings += checks.check_spectrum(run_dir / runs.SPECTRUM_FILE, planes)
        shutil.rmtree(run_dir / "ft", ignore_errors=True)
    with open_beneath(run_dir, log_path, "rb") as log:
        printed = log.read(1024 * 1024)
    version = _NMRPIPE_VERSION.search(printed)
    values = {"warnings": warnings}
    if stage == "process" and ProcessingForm(**run.recipe["processing"]).x.is_auto_phased:
        found = _AUTO_P0.search(printed)
        if not found:
            raise ProcessingError("NMRPipe did not find a phase. Enter P0 of X in degrees.")
        # The form keeps "Auto", as the script does; this is the phase the spectrum has.
        values["recipe"] = {**run.recipe, "auto_p0": float(found[1])}
    if version:
        values["nmrpipe_version"] = version[1].decode()
    # Set together with the conversion when both were asked for at once.
    if stage == "convert" and run.recipe.get("processing"):
        runs.continue_with_processing(db, run_id, run_uuid, task_id, **values)
        return
    if runs.finish(db, run_id, task_id, "COMPLETED", **values):
        db.refresh(run)
        runs.write_recipe_file(run, run_dir)
