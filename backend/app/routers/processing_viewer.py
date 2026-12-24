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

"""What the spectrum viewer of the processing page asks for.

The viewer is spex's own, so these routes answer like ``spex-server`` does. They are not a
proxy: only the calls below exist, they show nothing but the run's FIDs and spectrum, and each
one starts a view-only ``spex-server`` that sees that run's folder and ends with the request.
"""

from __future__ import annotations

from typing import Any, Dict, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from .. import models
from ..services.path_auth import PathAuthContext
from ..services.processing.runs import FID_FILE, SPECTRUM_FILE, run_directory, viewable_directory
from ..services.processing.spex_server import SpexServer
from .deps import get_processing_run
from .processing import require_enabled

router = APIRouter(
    prefix="/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1",
    tags=["processing"],
    dependencies=[Depends(require_enabled)],
)

_FRAME_HEADERS = ("x-dim-x", "x-dim-y", "x-noise-mad", "x-frame-flags", "x-dtype")


def _files(run: models.ProcessingRun) -> Dict[str, str]:
    """What can be opened, by the id the viewer gets for it."""
    return {run.run_uuid: SPECTRUM_FILE, f"{run.run_uuid}-fid": FID_FILE}


def _spex(run: models.ProcessingRun, file: str) -> SpexServer:
    ctx: PathAuthContext = getattr(run.project, "_path_auth_ctx")
    return SpexServer(viewable_directory(run, ctx, file))


def _metadata(run: models.ProcessingRun, spectrum_id: str) -> Dict[str, Any]:
    file = _files(run)[spectrum_id]
    with _spex(run, file) as spex:
        return {**spex.open_spectrum(file), "id": spectrum_id}


def _known(spectrum_id: str, run: models.ProcessingRun = Depends(get_processing_run)) -> str:
    if spectrum_id not in _files(run):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Spectrum not found")
    return spectrum_id


def _answer(
    run: models.ProcessingRun, spectrum_id: str, part: str, query: Any = None, body: Any = None
) -> Response:
    file = _files(run)[spectrum_id]
    with _spex(run, file) as spex:
        answer = spex.read_spectrum(file, part, query, body)
    headers = {name: answer.headers[name] for name in _FRAME_HEADERS if name in answer.headers}
    return Response(
        answer.content,
        media_type=answer.headers.get("content-type"),
        headers={**headers, "Cache-Control": "no-store"},
    )


@router.get("/health", response_model=Dict[str, Any])
def get_viewer_health(run: models.ProcessingRun = Depends(get_processing_run)):
    """The spex version, and that this viewer may only look."""
    with SpexServer(run_directory(run, getattr(run.project, "_path_auth_ctx"))) as spex:
        return spex.health()


@router.post("/spectra/open", response_model=Dict[str, Any])
def open_processed_spectrum(
    request: Dict[str, Any], run: models.ProcessingRun = Depends(get_processing_run)
):
    """Axes and sizes of the run's FIDs or spectrum. Nothing else can be opened."""
    for spectrum_id, file in _files(run).items():
        if request.get("path") == file:
            return _metadata(run, spectrum_id)
    raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Spectrum not found")


@router.get("/spectra/{spectrum_id}", response_model=Dict[str, Any])
def get_processed_spectrum(
    spectrum_id: str = Depends(_known), run: models.ProcessingRun = Depends(get_processing_run)
):
    """Axes and sizes, read again."""
    return _metadata(run, spectrum_id)


@router.delete("/spectra/{spectrum_id}", status_code=status.HTTP_204_NO_CONTENT)
def close_processed_spectrum(spectrum_id: str = Depends(_known)):
    """Nothing stays open between requests, so there is nothing to do."""


@router.get("/spectra/{spectrum_id}/{part}")
def read_processed_spectrum(
    part: Literal["plane", "slice1d", "header"],
    request: Request,
    spectrum_id: str = Depends(_known),
    run: models.ProcessingRun = Depends(get_processing_run),
):
    """A plane or a slice as 32-bit floats, or the header as text."""
    return _answer(run, spectrum_id, part, query=request.query_params)


@router.post("/spectra/{spectrum_id}/projection")
def project_processed_spectrum(
    projection: Dict[str, Any],
    spectrum_id: str = Depends(_known),
    run: models.ProcessingRun = Depends(get_processing_run),
):
    """A projection as 32-bit floats."""
    return _answer(run, spectrum_id, "projection", body=projection)
