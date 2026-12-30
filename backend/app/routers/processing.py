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


"""
Process raw Bruker pseudo-3D data into spectra of a project.

A 2D that holds several experiments recorded in turn, such as a hetNOE with its reference, is
split into one plane for each.

A run goes create → convert → process → register. Convert and process are queued jobs;
poll the run for its status. Clients send form values only: the scripts are written by spex
from those values and can be read, never sent.
"""

from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, object_session

from .. import database, models, schemas
from ..features import ENABLE_PROCESSING, processing_enabled
from ..services.path_auth import PathAuthContext
from ..services.processing import replacement, reuse, runs
from ..services.processing.recipe import Carriers
from .deps import bind_auth_context, get_processing_run, get_project


def require_enabled() -> None:
    if not processing_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Processing raw spectra is not enabled. Set {ENABLE_PROCESSING}=true to enable.",
        )


router = APIRouter(
    prefix="/api/projects/{project_uuid}/processing",
    tags=["processing"],
    dependencies=[Depends(require_enabled)],
)


def _context(project: models.Project) -> PathAuthContext:
    return getattr(project, "_path_auth_ctx")


def _detail(run: models.ProcessingRun) -> schemas.ProcessingRunDetail:
    detail = schemas.ProcessingRunDetail.model_validate(run)
    detail.recipe = {key: value for key, value in run.recipe.items() if key != "scripts"}
    if run.stage != "registered":
        detail.recorded_carrier = runs.recorded_carrier(run, _context(run.project))
        detail.lists = [
            schemas.ProcessingList.model_validate(pairing)
            for pairing in runs.list_pairings(run, _context(run.project))
        ]
    if run.stage == "process" and run.status == "COMPLETED":
        for spectrum, obstacle in replacement.candidates(object_session(run), run):
            found = schemas.ProcessingReplaceable.model_validate(spectrum)
            detail.replaceable.append(found.model_copy(update={"obstacle": obstacle}))
    return detail


@router.get("", response_model=List[schemas.ProcessingRun])
def list_processing_runs(
    project: models.Project = Depends(get_project), db: Session = Depends(database.get_db)
):
    """The project's processing runs, newest first."""
    return (
        db.query(models.ProcessingRun)
        .filter(models.ProcessingRun.project_id == project.id)
        .order_by(models.ProcessingRun.id.desc())
        .all()
    )


@router.post("", response_model=schemas.ProcessingRunDetail, status_code=status.HTTP_201_CREATED)
def create_processing_run(
    request: schemas.ProcessingRunCreate,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Copy a raw Bruker pseudo-3D experiment into the project and read its parameters.

    With ``values_from`` the forms start with what was set by hand in another run; with
    ``start`` the data is also converted and processed. If that is not possible, the run is
    kept as copied and ``error_message`` says why.
    """
    ctx = _context(project)
    run = runs.create_run(
        db, project, ctx, request.name, request.source_path, request.values_from
    )
    if request.start:
        run = runs.start_with_reused_values(db, run, ctx)
    return _detail(run)


@router.get("/{run_uuid}", response_model=schemas.ProcessingRunDetail)
def get_run(run: models.ProcessingRun = Depends(get_processing_run)):
    """Status, stored values and how the experiment's lists line up with the planes."""
    return _detail(run)


@router.get(
    "/{run_uuid}/related-experiments",
    response_model=List[schemas.ProcessingRelatedExperiment],
)
def get_related_experiments(
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Pseudo-3D experiments recorded beside this one, those with its pulse program first."""
    return reuse.related_experiments(db, run, _context(run.project))


@router.delete("/{run_uuid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_processing_run(
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Delete a run and its folder. Refused while a spectrum of the project uses it."""
    runs.delete_run(db, run, _context(run.project))


@router.post("/{run_uuid}/conversion-defaults", response_model=Dict[str, Any])
def get_conversion_defaults(
    carriers: Carriers, run: models.ProcessingRun = Depends(get_processing_run)
):
    """The conversion form filled in from the parameter files.

    Carriers come from the water signal at the recorded temperature unless asked otherwise.
    For a 2D, ``interleaveFound`` says which experiments its pulse program shows. ``interleave``
    is filled in only when that is certain; otherwise the client has to send it.
    """
    return runs.conversion_defaults(run, _context(run.project), carriers)


@router.post(
    "/{run_uuid}/convert",
    response_model=schemas.ProcessingRunDetail,
    status_code=status.HTTP_202_ACCEPTED,
)
def convert_raw_data(
    request: schemas.ProcessingConvert,
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Check the conversion values and queue the conversion."""
    warnings = runs.prepare_conversion(
        run, _context(run.project), request.conversion, request.carriers
    )
    return _detail(runs.submit(db, run, "convert", warnings))


@router.get("/{run_uuid}/processing-defaults", response_model=Dict[str, Any])
def get_processing_defaults(run: models.ProcessingRun = Depends(get_processing_run)):
    """The processing form filled in the way NMRPipe's basicFT2.com does."""
    return runs.processing_defaults(run, _context(run.project))


@router.post(
    "/{run_uuid}/process",
    response_model=schemas.ProcessingRunDetail,
    status_code=status.HTTP_202_ACCEPTED,
)
def process_converted_data(
    request: schemas.ProcessingProcess,
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Check the processing values and queue the processing. Can be repeated."""
    warnings = runs.prepare_processing(run, _context(run.project), request.processing)
    return _detail(runs.submit(db, run, "process", warnings))


@router.post("/{run_uuid}/find-phases", response_model=schemas.ProcessingPhases)
def find_spectrum_phases(run: models.ProcessingRun = Depends(get_processing_run)):
    """Search the P0 of both axes in the finished spectrum. Nothing is changed or processed.

    The answer includes the phases the spectrum was processed with, so it can be sent as it is.
    """
    return runs.find_phases(run, _context(run.project))


@router.post("/{run_uuid}/cancel", response_model=schemas.ProcessingRun)
def cancel_processing_run(
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Stop the queued or running job."""
    return runs.cancel(db, run)


@router.get("/{run_uuid}/log", response_model=schemas.ProcessingLog)
def get_processing_log(
    offset: int = Query(0, ge=0),
    run: models.ProcessingRun = Depends(get_processing_run),
):
    """What the script printed, from byte ``offset`` on."""
    return runs.read_log(run, _context(run.project), offset)


@router.get("/{run_uuid}/scripts", response_model=Dict[str, str])
def get_processing_scripts(run: models.ProcessingRun = Depends(get_processing_run)):
    """The scripts of this run, for reading. They cannot be changed."""
    return run.recipe.get("scripts") or {}


@router.post(
    "/{run_uuid}/register",
    response_model=schemas.Spectrum,
    status_code=status.HTTP_201_CREATED,
)
def register_processed_spectrum(
    request: schemas.ProcessingRegister,
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Add the processed spectrum to the project and finish the run."""
    ctx = _context(run.project)
    spectrum = runs.register(db, run, ctx, request)
    return bind_auth_context(spectrum, ctx)


@router.post("/{run_uuid}/replace-spectrum", response_model=schemas.Spectrum)
def replace_project_spectrum(
    request: schemas.ProcessingReplace,
    run: models.ProcessingRun = Depends(get_processing_run),
    db: Session = Depends(database.get_db),
):
    """Finish the run by replacing the file of a spectrum made from the same raw data.

    Settings, lists and peaks of the spectrum stay; its peak fit has to be repeated. Refused
    while an analysis uses the spectrum. The run's ``replaceable`` names the possible ones.
    """
    ctx = _context(run.project)
    spectrum = runs.replace_spectrum(db, run, ctx, request.spectrum_uuid)
    return bind_auth_context(spectrum, ctx)
