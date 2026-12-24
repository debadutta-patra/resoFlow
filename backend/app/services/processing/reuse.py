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
"""Using the values of one run for another experiment.

What a run was given by hand is told apart from what spex read out of the data: only the
former is carried over. Sizes, frequencies and widths of the new experiment are its own.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from ... import models
from ..path_auth import (
    PathAuthContext,
    PathAuthError,
    PathCapability,
    authorize_existing_path,
    safe_open_read,
)
from .acquisition import with_flags
from .errors import ProcessingError
from .recipe import ConversionForm

# The sizes stay out: they say how long one experiment ran.
_AXIS_FIELDS = ("mode", "swHz", "obsMhz", "carPpm", "label")
_FORM_FIELDS = ("aq2d", "scale")
_OPTION_FIELDS = ("bigEndian", "float64", "dmx")


def _series_index(dims: List[Dict[str, Any]]) -> int:
    # spex leaves it open for some data; the user then sets the mode, which counts as an edit.
    return next((i for i in (1, 2) if dims[i]["mode"] == "Real"), 1)


def _axes(form: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """The axes by what they are, since Y and Z change places with the order of the loops."""
    series = _series_index(form["dims"])
    return {"x": form["dims"][0], "indirect": form["dims"][3 - series], "series": form["dims"][series]}


def reusable_values(
    read: Dict[str, Any], used: ConversionForm, flags: Dict[str, bool]
) -> Dict[str, Any]:
    """What differs between the form as ``read`` from the data and as it was ``used``."""
    form = used.model_dump()
    axes, read_axes = _axes(form), _axes(read)
    edits: Dict[str, Any] = {
        "axes": {
            role: changed
            for role, axis in axes.items()
            if (changed := {k: axis[k] for k in _AXIS_FIELDS if axis[k] != read_axes[role].get(k)})
        },
        "form": {k: form[k] for k in _FORM_FIELDS if form[k] != read.get(k)},
        "options": {
            k: form["options"][k]
            for k in _OPTION_FIELDS
            if form["options"][k] != read["options"].get(k, False)
        },
    }
    if _series_index(form["dims"]) != _series_index(read["dims"]):
        edits["series_index"] = _series_index(form["dims"])
    return {"nuclei": _nuclei(read), "edits": edits, "flags": flags}


def _nuclei(form: Dict[str, Any]) -> List[str]:
    """What the two axes were recorded with. Labels will not do: 15N is also 15Ny or 15Nz."""
    choices = form.get("choices", {}).get("obsMhz", [])

    def nucleus(axis: Dict[str, Any]) -> str:
        return next(
            (c["nucleus"] for c in choices if c["value"] == axis["obsMhz"] and c.get("nucleus")),
            axis["label"],
        )

    axes = _axes(form)
    return [nucleus(axes["x"]), nucleus(axes["indirect"])]


def snapshot(source: models.ProcessingRun) -> Dict[str, Any]:
    """The values of a processed run, kept with the new run: the source may be deleted."""
    if not source.reusable:
        raise ProcessingError(f"{source.name} has no finished processing to take values from.", 409)
    return {
        "run_uuid": source.run_uuid,
        "name": source.name,
        "carriers": source.recipe["carriers"],
        "processing": source.recipe["processing"],
        **source.recipe["reuse"],
    }


def processing_for(values: Dict[str, Any], flags: Dict[str, bool]) -> Dict[str, Any]:
    """The other run's processing form.

    A flag of the transform is turned around where the two were not recorded alike.
    """
    form = values["processing"]
    theirs, used = values.get("flags", flags), form["y"]["ft"]
    return with_flags(form, **{k: used[k] != (flags[k] != theirs[k]) for k in flags})


def apply_to(
    form: Dict[str, Any], values: Dict[str, Any], carriers: Dict[str, Any]
) -> Dict[str, Any]:
    """spex's form for the new data with the edits of the other run."""
    if _nuclei(form) != values["nuclei"]:
        theirs, ours = " and ".join(values["nuclei"]), " and ".join(_nuclei(form))
        raise ProcessingError(
            f"{values['name']} was recorded with {theirs}, this experiment with {ours}. "
            "Its values do not fit."
        )
    edits = values["edits"]
    # A carrier typed by hand belongs to the source it corrected.
    same_carriers = carriers == values["carriers"]
    axes = {
        role: {
            **axis,
            **{
                k: v
                for k, v in edits["axes"].get(role, {}).items()
                if k != "carPpm" or same_carriers
            },
        }
        for role, axis in _axes(form).items()
    }
    series = edits.get("series_index", _series_index(form["dims"]))
    dims = [axes["x"], axes["indirect"], axes["indirect"]]
    dims[series] = axes["series"]
    return {
        **form,
        **edits["form"],
        "dims": dims,
        "options": {**form["options"], **edits["options"]},
    }


# --- experiments beside the source ------------------------------------------------------

MAX_FOLDERS = 1000
_MAX_BYTES = 1024 * 1024
_PULSE_PROGRAM = re.compile(r"^##\$PULPROG= *<([^>\n]*)>", re.MULTILINE)
_NUCLEUS = re.compile(r"^##\$NUC1= *<([^>\n]*)>", re.MULTILINE)


def _read_text(ctx: PathAuthContext, path: Path, db: Session) -> str:
    if not path.is_file():
        return ""
    try:
        with safe_open_read(ctx, path, db=db) as f:
            return f.read(_MAX_BYTES).decode("utf-8", errors="replace")
    except (OSError, PathAuthError):
        return ""


def _signature(ctx: PathAuthContext, folder: Path, db: Session) -> Optional[tuple[str, str]]:
    text = _read_text(ctx, folder / "acqus", db)
    program, nucleus = _PULSE_PROGRAM.search(text), _NUCLEUS.search(text)
    return (program[1], nucleus[1]) if program and nucleus else None


def _number(name: str) -> tuple[int, str]:
    return (int(name), "") if name.isdecimal() else (2**31, name)


def related_experiments(
    db: Session, run: models.ProcessingRun, ctx: PathAuthContext
) -> List[Dict[str, Any]]:
    """The pseudo-3D experiments in the folder this run's data came from, likely ones first."""
    source = Path(run.source_path)
    try:
        parent = authorize_existing_path(
            ctx, str(source.parent), PathCapability.READ, db=db, audit_denial=False
        )
        if parent is None:
            return []
        with os.scandir(parent.canonical_path) as entries:
            names = [e.name for e in entries if e.is_dir(follow_symlinks=False)][:MAX_FOLDERS]
    except (OSError, PathAuthError):
        return []  # a grant may cover one experiment only; others can still be browsed to

    own = _signature(ctx, parent.canonical_path / source.name, db)
    used = {
        path: (uuid, name)
        for path, uuid, name in db.query(
            models.ProcessingRun.source_path,
            models.ProcessingRun.run_uuid,
            models.ProcessingRun.name,
        ).filter(models.ProcessingRun.project_id == run.project_id)
    }
    found = []
    for name in sorted(names, key=_number):
        folder = parent.canonical_path / name
        path = str(Path(parent.str_path) / name)
        if path == run.source_path or not all((folder / f).is_file() for f in ("ser", "acqu3s")):
            continue
        signature = _signature(ctx, folder, db)
        if signature is None:
            continue
        title = _read_text(ctx, folder / "pdata" / "1" / "title", db).strip().splitlines()
        found.append(
            {
                "path": path,
                "name": name,
                "title": title[0][:200] if title else "",
                "pulse_program": signature[0],
                "alike": signature == own,
                "used_by": used[path][1] if path in used else None,
            }
        )
    return sorted(found, key=lambda item: not item["alike"])
