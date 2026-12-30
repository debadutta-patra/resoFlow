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

"""How the spectra behind an analysis were processed, for its report and its archive."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Union

from sqlalchemy.orm import Session

from ... import models
from ..path_auth import PathAuthError, open_beneath

logger = logging.getLogger(__name__)

# How many of q1, q2 and q3 each NMRPipe window reads.
_WINDOW_VALUES = {"SP": 3, "EM": 1, "GM": 3, "GMB": 2, "TM": 2, "TRI": 3, "JMOD": 3}
_SDM_SOURCES = ("source_r1_analysis_uuid", "source_r2_analysis_uuid", "source_noe_analysis_uuid")


def spectra_processing(
    db: Session, analysis: models.Analysis, run_dir: Union[Path, str]
) -> List[Dict[str, Any]]:
    """One record per spectrum that resoFlow processed; none for spectra added as files."""
    return [
        _record(spectrum)
        for spectrum in sorted(analysis_spectra(db, analysis, Path(run_dir)), key=lambda s: s.id)
        if spectrum.processing_run is not None and spectrum.processing_run.recipe.get("processing")
    ]


def analysis_spectra(
    db: Session, analysis: models.Analysis, run_dir: Path
) -> List[models.Spectrum]:
    """The spectra an analysis works with, wherever its type keeps them."""
    if (analysis.analysis_type or "").upper() == "SDM":
        found = {s.id: s for source in _sdm_sources(db, analysis) for s in source.spectra}
        return list(found.values())
    ids = _configured_ids(run_dir)
    if not ids:
        return list(analysis.spectra)
    return (
        db.query(models.Spectrum)
        .filter(models.Spectrum.project_id == analysis.project_id, models.Spectrum.id.in_(ids))
        .all()
    )


def _configured_ids(run_dir: Path) -> Set[int]:
    """CEST, CPMG and exchange analyses keep their spectra in their configuration."""
    for name in ("cpmg_config.json", "config.json"):
        path = run_dir / name
        if not path.is_file():
            continue
        try:
            with open_beneath(run_dir, path, encoding="utf-8") as f:
                ids = json.load(f).get("spectrum_ids")
        except (OSError, ValueError, AttributeError, PathAuthError):
            logger.warning("The spectra of %s could not be read from %s", run_dir.name, name)
            continue
        if ids:
            return {i for i in ids if isinstance(i, int)}
    return set()


def _sdm_sources(db: Session, analysis: models.Analysis) -> List[models.Analysis]:
    try:
        parameters = json.loads(analysis.parameters or "{}")
    except ValueError:
        return []
    fields = [parameters, *(parameters.get("additional_field_sources") or [])]
    uuids = [field.get(key) for field in fields for key in _SDM_SOURCES]
    return (
        db.query(models.Analysis)
        .filter(
            models.Analysis.project_id == analysis.project_id,
            models.Analysis.analysis_uuid.in_([u for u in uuids if u]),
        )
        .all()
    )


def _record(spectrum: models.Spectrum) -> Dict[str, Any]:
    run = spectrum.processing_run
    recipe = run.recipe
    conversion, processing = recipe["conversion"], recipe["processing"]
    indirect = next(axis for axis in conversion["dims"][1:] if axis["mode"] != "Real")
    return {
        "spectrum": spectrum.name,
        "spectrum_uuid": spectrum.spectrum_uuid,
        "run_uuid": run.run_uuid,
        # The folder and what holds it: enough to find it, without the server's paths.
        "experiment": "/".join(Path(run.source_path).parts[-2:]),
        "planes": recipe["planes"],
        # Experiments recorded together in one 2D, in the order of the planes.
        "interleaved": (conversion.get("interleave") or {}).get("names"),
        **_carriers(recipe),
        "x": _axis(conversion["dims"][0]["label"], processing["x"], recipe.get("auto_p0")),
        "y": _axis(indirect["label"], processing["y"]),
        "nmrpipe_version": run.nmrpipe_version,
        "spex_version": run.spex_version,
        "warnings": run.warnings or [],
        "values": {
            "carriers": recipe["carriers"],
            "conversion": conversion,
            "processing": processing,
            "auto_p0": recipe.get("auto_p0"),
            "series": recipe.get("series"),
        },
        "scripts": recipe.get("scripts") or {},
    }


def _carriers(recipe: Dict[str, Any]) -> Dict[str, str]:
    axes = ((recipe.get("reuse") or {}).get("edits") or {}).get("axes") or {}
    if any("carPpm" in axis for axis in axes.values()):
        return {"carrier_source": "hand", "carriers": "Entered by hand"}
    if recipe["carriers"]["calibration"] == "o1":
        return {"carrier_source": "o1", "carriers": "O1/BF1"}
    temperature = recipe["conversion"].get("temperature")
    text = f"Water at {temperature:g} K" if temperature else "Water"
    return {"carrier_source": "h2o", "carriers": text}


def _axis(label: str, axis: Dict[str, Any], auto_p0: Optional[float] = None) -> Dict[str, str]:
    apod = axis["apod"]
    count = _WINDOW_VALUES.get(apod["window"], 3)
    return {
        "label": label,
        "p0": axis["p0"] if auto_p0 is None else f"{auto_p0:.1f}",
        "p0_source": "form" if auto_p0 is None else "nmrpipe",
        "p1": axis["p1"],
        "window": " ".join([apod["window"], *(apod[f"q{i}"] for i in range(1, count + 1))]),
        "linear_prediction": "yes" if axis.get("lp") else "no",
    }
