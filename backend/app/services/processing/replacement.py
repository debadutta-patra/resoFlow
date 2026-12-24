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

"""Which spectra of the project a run can replace: those made from the same raw data.

The spectrum keeps its settings and everything that refers to it; only its file changes. That
is refused where something already depends on the old file, because a report would then
describe a processing its results do not come from.
"""

from __future__ import annotations

from pathlib import Path
from typing import List, NamedTuple, Optional

from sqlalchemy.orm import Session

from ... import models
from ..analysis_paths import locate_analysis_run_dir
from ..path_auth import open_beneath
from .lists import SPECTRUM_FIELD
from .records import analysis_spectra

_ACTIVE_JOBS = ("PENDING", "RUNNING")


class Candidate(NamedTuple):
    spectrum: models.Spectrum
    obstacle: Optional[str]


def candidates(db: Session, run: models.ProcessingRun) -> List[Candidate]:
    """The spectra made from the raw data of ``run``, and why one cannot be replaced."""
    found = (
        db.query(models.Spectrum)
        .join(models.ProcessingRun, models.Spectrum.processing_run_id == models.ProcessingRun.id)
        .filter(
            models.Spectrum.project_id == run.project_id,
            models.ProcessingRun.project_id == run.project_id,
            models.ProcessingRun.source_path == run.source_path,
            models.ProcessingRun.id != run.id,
        )
        .order_by(models.Spectrum.id.desc())
        .all()
    )
    return [Candidate(spectrum, _obstacle(db, run, spectrum)) for spectrum in found]


def _obstacle(
    db: Session, run: models.ProcessingRun, spectrum: models.Spectrum
) -> Optional[str]:
    old, new = spectrum.processing_run.recipe.get("planes"), run.recipe.get("planes")
    if old != new:
        return f"It has {old} planes and the new spectrum has {new}, so its list would not fit."
    fitting = db.query(models.Job.id).filter(
        models.Job.spectrum_id == spectrum.id, models.Job.status.in_(_ACTIVE_JOBS)
    )
    if fitting.first():
        return "Its peaks are being fitted."
    analyses = (
        db.query(models.Analysis)
        .filter(models.Analysis.project_id == run.project_id)
        .order_by(models.Analysis.id)
    )
    names = [
        analysis.name
        for analysis in analyses
        if spectrum in analysis_spectra(db, analysis, locate_analysis_run_dir(analysis))
    ]
    if names:
        others = f" and {len(names) - 1} more" if len(names) > 1 else ""
        return f"The analysis “{names[0]}”{others} uses it."
    return None


def move_lists(spectrum: models.Spectrum, old_dir: Path, new_dir: Path) -> None:
    """Take along the lists that lie in the folder of the old run, which may be deleted later."""
    for field in set(SPECTRUM_FIELD.values()):
        path = Path(getattr(spectrum, field) or "")
        if path.parent != old_dir / "lists" or not path.is_file():
            continue
        with open_beneath(old_dir, path, encoding="utf-8") as f:
            text = f.read()
        (new_dir / "lists").mkdir(exist_ok=True)
        moved = new_dir / "lists" / path.name
        with open_beneath(new_dir, moved, "w", encoding="utf-8") as f:
            f.write(text)
        setattr(spectrum, field, str(moved))
