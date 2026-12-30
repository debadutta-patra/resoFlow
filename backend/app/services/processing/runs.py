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

"""The life of a processing run: create, convert, process, register, delete.

Every function takes the caller's path authorization and raises ``ProcessingError`` or
``PathAuthError``; the router and the worker only translate those.
"""

from __future__ import annotations

import json
import os
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from pydantic import ValidationError
from sqlalchemy.orm import Session

from ... import models, schemas
from ..json_sync import sync_project_to_json
from ..path_auth import (
    PathAuthContext,
    PathCapability,
    assert_tree_confined,
    authorize_child_path,
    authorize_path,
    open_beneath,
    safe_delete_tree,
)
from . import CITATION, acquisition, phasing, replacement, reuse
from .errors import ProcessingError
from .lists import SPECTRUM_FIELD, Pairing, SeriesList, list_kind, pair_with_planes, parse_list
from .recipe import (
    FID_TEMPLATE,
    PAIRED_MODES,
    RECIPE_VERSION,
    Carriers,
    ConversionForm,
    ProcessingForm,
)
from .spex_server import SpexServer
from .staging import stage_raw_data

FOLDER = "processing"
LOG_FILE = "run.log"
SPECTRUM_FILE = "spectrum.ft2"
FID_FILE = FID_TEMPLATE.removeprefix("./")
ACTIVE = ("PENDING", "RUNNING")


JOIN_SCRIPT = f"""#!/bin/csh

#
# Written by resoFlow: joins the planes into one file.

xyz2pipe -in ft/test%03d.ft2 -x \\
| pipe2xyz -x -out {SPECTRUM_FILE} -ov
"""


# --- folder -----------------------------------------------------------------------------


def _directory(
    project: models.Project,
    run_uuid: str,
    ctx: PathAuthContext,
    capability: PathCapability,
    db: Optional[Session],
) -> Path:
    if not project.local_directory_path:
        raise ProcessingError("The project has no directory. Set one before processing spectra.")
    project_dir = authorize_path(ctx, project.local_directory_path, capability, db=db).canonical_path
    path = authorize_child_path(
        ctx, project_dir, f"{FOLDER}/{run_uuid}", capability, db=db
    ).canonical_path
    if path.is_dir():
        assert_tree_confined(path, project_dir)
    return path


def run_directory(
    run: models.ProcessingRun,
    ctx: PathAuthContext,
    capability: PathCapability = PathCapability.READ,
    *,
    db: Optional[Session] = None,
) -> Path:
    """``<project>/processing/<run_uuid>``, authorized and without links leading outside."""
    return _directory(run.project, run.run_uuid, ctx, capability, db)


def _write_text(run_dir: Path, name: str, text: str) -> None:
    with open_beneath(run_dir, run_dir / name, "w", encoding="utf-8") as f:
        f.write(text)


def write_recipe_file(run: models.ProcessingRun, run_dir: Path) -> None:
    """``recipe.json`` beside the spectrum: how it was made, readable without resoFlow."""
    document = {
        **run.recipe,
        "name": run.name,
        "run_uuid": run.run_uuid,
        "spex_version": run.spex_version,
        "nmrpipe_version": run.nmrpipe_version,
        "warnings": run.warnings or [],
        "citation": CITATION,
    }
    _write_text(run_dir, "recipe.json", json.dumps(document, indent=2) + "\n")


def _update_recipe(run: models.ProcessingRun, **changes: Any) -> None:
    # A fresh dict: SQLAlchemy does not see a JSON column changed in place.
    run.recipe = {**(run.recipe or {}), **changes}


# --- create -----------------------------------------------------------------------------


def create_run(
    db: Session,
    project: models.Project,
    ctx: PathAuthContext,
    name: str,
    source: str,
    values_from: Optional[str] = None,
) -> models.ProcessingRun:
    """Copy the raw data into a new run folder and read its parameters.

    With ``values_from``, another run of the project, the forms start with its values.
    """
    values = None
    if values_from:
        other = (
            db.query(models.ProcessingRun)
            .filter_by(project_id=project.id, run_uuid=values_from)
            .first()
        )
        if other is None:
            raise ProcessingError("The run to take values from was not found.", 404)
        values = reuse.snapshot(other)
    run_uuid = uuid.uuid4().hex
    run_dir = _directory(project, run_uuid, ctx, PathCapability.WRITE, db)
    run_dir.mkdir(parents=True)
    try:
        source_path, files = stage_raw_data(ctx, source, run_dir, db=db)
        carriers = Carriers(**values["carriers"]) if values else Carriers()
        with SpexServer(run_dir) as spex:
            form = spex.inspect_conversion(carriers.calibration, carriers.temperature)
            _refuse_unsupported(form)
            version = spex.version
        if values:
            reuse.apply_to(form, values, carriers.model_dump())  # refuses other nuclei
        run = models.ProcessingRun(
            run_uuid=run_uuid,
            project_id=project.id,
            name=name,
            source_path=source_path,
            spex_version=version,
            recipe={
                "version": RECIPE_VERSION,
                "source": {
                    "path": source_path,
                    "files": files,
                    "reversed": acquisition.recorded_reversed(
                        ctx, Path(source_path), run_dir, db=db
                    ),
                },
                "carriers": carriers.model_dump(),
                **({"values_from": values} if values else {}),
            },
        )
        write_recipe_file(run, run_dir)
        db.add(run)
        db.commit()
    except BaseException:
        db.rollback()
        shutil.rmtree(run_dir, ignore_errors=True)
        raise
    db.refresh(run)
    return run


def start_with_reused_values(
    db: Session, run: models.ProcessingRun, ctx: PathAuthContext
) -> models.ProcessingRun:
    """Queue the conversion and, after it, the processing with the other run's values.

    When they do not work for this data, the run waits with the reason for its user.
    """
    values = run.recipe.get("values_from")
    if not values:
        raise ProcessingError("Choose a run to take the values from.", 422)
    try:
        carriers = Carriers(**run.recipe["carriers"])
        try:
            form = ConversionForm(**conversion_defaults(run, ctx, carriers))
        except ValidationError as exc:
            raise ProcessingError(str(exc.errors()[0]["msg"]).removeprefix("Value error, "))
        warnings = prepare_conversion(run, ctx, form, carriers)
        processing = reuse.processing_for(values, run.recipe["reuse"]["flags"])
        _set_processing(run, ctx, ProcessingForm(**processing))
    except ProcessingError as exc:
        db.rollback()
        run.error_message = str(exc)
        db.commit()
        db.refresh(run)
        return run
    return submit(db, run, "convert", warnings)


def _refuse_unsupported(form: Dict[str, Any]) -> None:
    if form.get("nus"):
        raise ProcessingError("Non-uniformly sampled data is not supported yet.")
    dims = form.get("dims") or []
    if form.get("vendor") == "bruker" and len(dims) == 2:
        if form.get("interleaveFound"):
            return
        reason = "This looks like a 2D of one experiment, not like a series of planes."
        raise ProcessingError(" ".join([reason, *form.get("notes", [])]))
    if form.get("vendor") != "bruker" or len(dims) != 3 or not form.get("tauList"):
        raise ProcessingError(
            "This is not a pseudo-3D experiment: no axis of the data is a series of planes."
        )


# --- forms ------------------------------------------------------------------------------


def conversion_defaults(
    run: models.ProcessingRun, ctx: PathAuthContext, carriers: Carriers
) -> Dict[str, Any]:
    """spex's form for the raw data, filled in from the parameter files."""
    _require_open(run)
    with SpexServer(run_directory(run, ctx)) as spex:
        form = spex.inspect_conversion(carriers.calibration, carriers.temperature)
    if values := run.recipe.get("values_from"):
        form = reuse.apply_to(form, values, carriers.model_dump())
    return _complete_pairs(form)


def _complete_pairs(form: Dict[str, Any]) -> Dict[str, Any]:
    """Leave out a last increment without its second half, as an early stop leaves it.

    Only for the outer loop: in the inner one, every plane would have to be cut.
    """
    if len(form["dims"]) == 2:
        return form  # spex proposes whole groups of rows
    x, y, z = form["dims"]
    if z["mode"] not in PAIRED_MODES or z["n"] % 2 == 0 or z["n"] < 3:
        return form
    n = z["n"] - 1
    note = (
        f"The indirect axis has {z['n']} increments. The last one lacks its second half and "
        "is left out."
    )
    dims = [x, y, {**z, "n": n, "t": min(z["t"], n // 2)}]
    return {**form, "dims": dims, "notes": [*form["notes"], note]}


def processing_defaults(run: models.ProcessingRun, ctx: PathAuthContext) -> Dict[str, Any]:
    """spex's form for the converted data, filled in like NMRPipe's ``basicFT2.com``.

    A run that takes its values from another one starts with those. Whether the indirect axis
    is mirrored or has its halves swapped follows from how the data was recorded.
    """
    _require_converted(run)
    flags = run.recipe.get("reuse", {}).get("flags", {})
    if values := run.recipe.get("values_from"):
        return reuse.processing_for(values, flags)
    with SpexServer(run_directory(run, ctx)) as spex:
        form = spex.processing_defaults(FID_TEMPLATE.removeprefix("./"))
    return acquisition.with_flags(form, **flags)


def find_phases(run: models.ProcessingRun, ctx: PathAuthContext) -> Dict[str, Dict[str, float]]:
    """P0 and P1 with which the run's spectrum would be in phase. Only P0 is searched."""
    _require_open(run)
    plane = phasing.strongest_plane(viewable_directory(run, ctx, SPECTRUM_FILE) / SPECTRUM_FILE)
    phases = {}
    for key, turn in zip(("x", "y"), phasing.find_phases(plane)):
        axis = run.recipe["processing"][key]
        p0 = axis["p0"]
        if key == "x" and run.recipe.get("auto_p0") is not None:
            p0 = run.recipe["auto_p0"]
        phases[key] = {
            "p0": phasing.normalised(float(p0) + turn),
            "p1": float(axis["p1"]),
        }
    return phases


# --- submit -----------------------------------------------------------------------------


def _require_open(run: models.ProcessingRun) -> None:
    if run.stage == "registered":
        raise ProcessingError(
            "This run is finished and its raw data was removed. Process the data again in a new run.", 409
        )


def _require_converted(run: models.ProcessingRun) -> None:
    _require_open(run)
    if not (run.stage == "process" or (run.stage == "convert" and run.status == "COMPLETED")):
        raise ProcessingError("Convert the raw data first.", 409)


def prepare_conversion(
    run: models.ProcessingRun, ctx: PathAuthContext, form: ConversionForm, carriers: Carriers
) -> List[str]:
    """Have spex check the values and write ``fid.com``. Returns warnings."""
    _require_open(run)
    run_dir = run_directory(run, ctx, PathCapability.WRITE)
    try:
        recorded = (run_dir / "ser").stat().st_size
    except FileNotFoundError:
        raise ProcessingError("The raw data is no longer in the run folder. Start a new run.", 409)
    if form.ser_bytes > recorded:
        raise ProcessingError(
            f"These sizes describe {form.ser_bytes} bytes, but ser has only {recorded}. "
            "Was the experiment stopped early? Reduce the number of points or planes.",
            422,
        )
    with SpexServer(run_dir) as spex:
        script = spex.conversion_script(form.to_spex())
        read = spex.inspect_conversion(carriers.calibration, carriers.temperature)
        run.spex_version = spex.version
    is_reversed = run.recipe["source"].get("reversed", False)
    flags = acquisition.transform_flags(run_dir, form, is_reversed)
    _update_recipe(
        run,
        carriers=carriers.model_dump(),
        conversion=form.model_dump(),
        planes=form.planes,
        reuse=reuse.reusable_values(read, form, flags),
        processing=None,
        auto_p0=None,
        scripts={"fid.com": script},
    )
    if form.ser_bytes < recorded:
        return [
            f"ser has {recorded} bytes, of which these sizes use {form.ser_bytes}. "
            "The rest is left out."
        ]
    return []


def prepare_processing(
    run: models.ProcessingRun, ctx: PathAuthContext, form: ProcessingForm
) -> List[str]:
    """Have spex check the values and write ``nmrproc.com``. Returns warnings."""
    _require_converted(run)
    _set_processing(run, ctx, form)
    return []


def _set_processing(run: models.ProcessingRun, ctx: PathAuthContext, form: ProcessingForm) -> None:
    with SpexServer(run_directory(run, ctx, PathCapability.WRITE)) as spex:
        script = spex.processing_script(form.to_spex())
        run.spex_version = spex.version
    _update_recipe(
        run,
        processing=form.model_dump(),
        auto_p0=None,
        scripts={**run.recipe["scripts"], "nmrproc.com": script, "join.com": JOIN_SCRIPT},
    )


def submit(
    db: Session, run: models.ProcessingRun, stage: str, warnings: List[str]
) -> models.ProcessingRun:
    """Queue a prepared stage. Of two requests at the same time, one is refused."""
    from .tasks import run_processing_stage_task

    recipe, spex_version = run.recipe, run.spex_version
    db.rollback()
    task_id = uuid.uuid4().hex
    claimed = (
        db.query(models.ProcessingRun)
        .filter(
            models.ProcessingRun.id == run.id,
            models.ProcessingRun.status.notin_(ACTIVE),
            models.ProcessingRun.stage != "registered",
        )
        .update(
            {
                "stage": stage,
                "status": "PENDING",
                "recipe": recipe,
                "spex_version": spex_version,
                "warnings": warnings,
                "error_message": None,
                "completed_at": None,
                "celery_task_id": task_id,
            },
            synchronize_session=False,
        )
    )
    db.commit()
    if not claimed:
        raise ProcessingError("This run is already being worked on.", 409)
    try:
        run_processing_stage_task.apply_async(args=[run.run_uuid, stage], task_id=task_id)
    except Exception:
        finish(db, run.id, task_id, "FAILED", error="The job could not be queued. Try again later.")
        raise
    db.refresh(run)
    return run


def finish(
    db: Session,
    run_id: int,
    task_id: str,
    status: str,
    *,
    error: Optional[str] = None,
    **values: Any,
) -> bool:
    """End a stage, unless it was cancelled or replaced meanwhile."""
    changed = (
        db.query(models.ProcessingRun)
        .filter(
            models.ProcessingRun.id == run_id,
            models.ProcessingRun.celery_task_id == task_id,
            models.ProcessingRun.status.in_(ACTIVE),
        )
        .update(
            {
                "status": status,
                "error_message": error,
                "completed_at": datetime.now(timezone.utc),
                **values,
            },
            synchronize_session=False,
        )
    )
    db.commit()
    return bool(changed)


def continue_with_processing(
    db: Session, run_id: int, run_uuid: str, task_id: str, **values: Any
) -> None:
    """Queue the processing of a run that was converted without stopping in between.

    One step for both changes: nobody sees the run as finished, and a cancel is not missed.
    """
    from .tasks import run_processing_stage_task

    next_id = uuid.uuid4().hex
    changed = (
        db.query(models.ProcessingRun)
        .filter(
            models.ProcessingRun.id == run_id,
            models.ProcessingRun.celery_task_id == task_id,
            models.ProcessingRun.status.in_(ACTIVE),
        )
        .update(
            {"stage": "process", "status": "PENDING", "celery_task_id": next_id, **values},
            synchronize_session=False,
        )
    )
    db.commit()
    if not changed:
        return
    try:
        run_processing_stage_task.apply_async(args=[run_uuid, "process"], task_id=next_id)
    except Exception:
        finish(db, run_id, next_id, "FAILED", error="The job could not be queued. Try again later.")
        raise


def cancel(db: Session, run: models.ProcessingRun) -> models.ProcessingRun:
    """Mark the stage as cancelled. The worker sees it within a second and stops the script."""
    if run.status in ACTIVE:
        finish(db, run.id, run.celery_task_id, "CANCELLED")
        db.refresh(run)
    return run


# --- lists and registration -------------------------------------------------------------


def _staged_lists(run: models.ProcessingRun, run_dir: Path) -> List[SeriesList]:
    found = []
    for name in (run.recipe.get("source") or {}).get("files", []):
        if list_kind(name) and (run_dir / name).is_file():
            with open_beneath(run_dir, run_dir / name, encoding="utf-8", errors="replace") as f:
                found.append(parse_list(name, f.read()))
    return found


def list_pairings(run: models.ProcessingRun, ctx: PathAuthContext) -> List[Pairing]:
    """How each list of the experiment lines up with the planes."""
    planes = run.recipe.get("planes")
    if not planes:
        return []
    run_dir = run_directory(run, ctx)
    return [pair_with_planes(series, planes) for series in _staged_lists(run, run_dir)]


def recorded_carrier(run: models.ProcessingRun, ctx: PathAuthContext) -> Optional[float]:
    """The indirect carrier as it was set for the experiment, once the axes are known."""
    conversion = run.recipe.get("conversion")
    return acquisition.recorded_carrier(run_directory(run, ctx), conversion) if conversion else None


def register(
    db: Session,
    run: models.ProcessingRun,
    ctx: PathAuthContext,
    details: schemas.ProcessingRegister,
) -> models.Spectrum:
    """Add the processed spectrum to the project and remove the intermediate files."""
    run_dir = _finished_directory(db, run, ctx)
    fields = details.model_dump(exclude={"list_file", "confirm_list"})
    chosen: Optional[Dict[str, Any]] = None
    if details.list_file:
        series = next((s for s in _staged_lists(run, run_dir) if s.file == details.list_file), None)
        if series is None:
            raise ProcessingError(f"The experiment has no list {details.list_file}.")
        planes = run.recipe["planes"]
        pairing = pair_with_planes(series, planes)
        if not pairing.usable:
            raise ProcessingError(pairing.message)
        if (series.kind == "fqlist") != (details.experiment_type == "CEST"):
            raise ProcessingError(
                f"{series.file} does not fit the experiment type {details.experiment_type or 'none'}."
            )
        if pairing.needs_confirmation and not details.confirm_list:
            raise ProcessingError(f"{pairing.message} Confirm this to continue.", 409)
        series = SeriesList(series.file, series.kind, series.values[:planes])
        (run_dir / "lists").mkdir(exist_ok=True)
        _write_text(run_dir, f"lists/{series.file}", series.text)
        fields[SPECTRUM_FIELD[series.kind]] = str(run_dir / "lists" / series.file)
        chosen = {
            "file": series.file,
            "values": series.values,
            "reference_planes": pairing.reference_planes,
        }

    _claim_registration(db, run)
    _update_recipe(run, series=chosen)
    spectrum = models.Spectrum(
        **fields,
        file_path=str(run_dir / SPECTRUM_FILE),
        b0=run.recipe["conversion"]["dims"][0]["obsMhz"],
        project_id=run.project_id,
        processing_run_id=run.id,
    )
    db.add(spectrum)
    return _registered(db, run, ctx, run_dir, spectrum)


def replace_spectrum(
    db: Session, run: models.ProcessingRun, ctx: PathAuthContext, spectrum_uuid: str
) -> models.Spectrum:
    """Give a spectrum of the project, made from the same raw data, the file of this run.

    Its settings, lists and peaks stay. Its peak fit does not: it describes the old file.
    """
    run_dir = _finished_directory(db, run, ctx)
    found = next(
        (
            candidate
            for candidate in replacement.candidates(db, run)
            if candidate.spectrum.spectrum_uuid == spectrum_uuid
        ),
        None,
    )
    if found is None:
        raise ProcessingError(
            "The project has no such spectrum made from the same raw data.", 404
        )
    spectrum = found.spectrum
    if found.obstacle:
        raise ProcessingError(f"{spectrum.name} cannot be replaced. {found.obstacle}", 409)

    old_run = spectrum.processing_run
    _claim_registration(db, run)
    replacement.move_lists(spectrum, run_directory(old_run, ctx, db=db), run_dir)
    _update_recipe(run, series=old_run.recipe.get("series"))
    spectrum.file_path = str(run_dir / SPECTRUM_FILE)
    spectrum.b0 = run.recipe["conversion"]["dims"][0]["obsMhz"]
    spectrum.processing_run_id = run.id
    spectrum.is_fitted = False
    spectrum.results_json_path = None
    return _registered(db, run, ctx, run_dir, spectrum)


def _finished_directory(db: Session, run: models.ProcessingRun, ctx: PathAuthContext) -> Path:
    if not (run.stage == "process" and run.status == "COMPLETED"):
        _require_open(run)
        raise ProcessingError("There is no finished spectrum to add yet.", 409)
    run_dir = run_directory(run, ctx, PathCapability.WRITE, db=db)
    if not (run_dir / SPECTRUM_FILE).is_file():
        raise ProcessingError("The spectrum is no longer in the run folder. Process it again.", 409)
    return run_dir


def _claim_registration(db: Session, run: models.ProcessingRun) -> None:
    """Finish the run, not yet committed. Of two requests at the same time, one is refused."""
    claimed = (
        db.query(models.ProcessingRun)
        .filter(
            models.ProcessingRun.id == run.id,
            models.ProcessingRun.stage == "process",
            models.ProcessingRun.status == "COMPLETED",
        )
        .update({"stage": "registered"}, synchronize_session=False)
    )
    if not claimed:
        db.rollback()
        raise ProcessingError("This run is already being worked on.", 409)
    db.refresh(run)


def _registered(
    db: Session,
    run: models.ProcessingRun,
    ctx: PathAuthContext,
    run_dir: Path,
    spectrum: models.Spectrum,
) -> models.Spectrum:
    db.flush()
    write_recipe_file(run, run_dir)
    db.commit()
    db.refresh(spectrum)

    remove_intermediate(run_dir)
    sync_project_to_json(db, run.project, auth_ctx=ctx)
    return spectrum


def remove_intermediate(run_dir: Path) -> None:
    """The raw data and the single planes; both can be made again from the source."""
    for name in ("fid", "ft"):
        shutil.rmtree(run_dir / name, ignore_errors=True)
    (run_dir / "ser").unlink(missing_ok=True)


def delete_run(db: Session, run: models.ProcessingRun, ctx: PathAuthContext) -> None:
    if run.status in ACTIVE:
        raise ProcessingError("Cancel the running job first.", 409)
    if run.spectra:
        raise ProcessingError("A spectrum of this project uses this run. Remove it first.", 409)
    run_dir = run_directory(run, ctx, PathCapability.DELETE, db=db)
    if run_dir.is_dir():
        safe_delete_tree(ctx, run_dir, within_dir=run.project.local_directory_path, db=db)
    db.delete(run)
    db.commit()


# --- viewing ----------------------------------------------------------------------------


def viewable_directory(run: models.ProcessingRun, ctx: PathAuthContext, file: str) -> Path:
    """The run folder, once it holds the complete spectrum or, for ``FID_FILE``, all FIDs."""
    if file == FID_FILE:
        _require_converted(run)
        run_dir = run_directory(run, ctx)
        if not (run_dir / (FID_FILE % 1)).is_file():
            raise ProcessingError("There are no converted FIDs to show.", 409)
        return run_dir
    done = run.stage == "registered" or (run.stage == "process" and run.status == "COMPLETED")
    run_dir = run_directory(run, ctx)
    if not done or not (run_dir / SPECTRUM_FILE).is_file():
        raise ProcessingError("There is no finished spectrum to show.", 409)
    return run_dir


# --- reading back -----------------------------------------------------------------------


def read_log(
    run: models.ProcessingRun, ctx: PathAuthContext, offset: int, limit: int = 256 * 1024
) -> Dict[str, Any]:
    """Part of the log from byte ``offset``, and where the next part starts."""
    run_dir = run_directory(run, ctx)
    path = run_dir / LOG_FILE
    if not path.is_file():
        return {"text": "", "next_offset": 0}
    with open_beneath(run_dir, path, "rb") as f:
        size = os.fstat(f.fileno()).st_size
        start = offset if offset <= size else 0  # a new stage started a new log
        f.seek(start)
        data = f.read(limit)
    return {"text": data.decode("utf-8", errors="replace"), "next_offset": start + len(data)}
