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


"""What each plane of a spectrum was recorded with: offset, delay or CPMG frequency."""

from __future__ import annotations

import logging
import os
from typing import Any, List, Optional

from .experiments.cest_builder import _parse_f3list
from .experiments.cpmg_builder import cpmg_cycles
from .relaxation import get_relaxation_times

logger = logging.getLogger(__name__)

NO_AXIS = {"name": "Plane", "unit": "", "values": None}


def plane_axis(spectrum: Any, n_planes: int) -> dict:
    """``{name, unit, values}`` for the planes; a null value is a reference plane.

    ``values`` is null when the spectrum has no list or the list does not match the planes, so
    a plane is never shown with another plane's value.
    """
    kind = (spectrum.experiment_type or "").upper()
    try:
        if kind == "CEST":
            return _axis("Offset", "ppm", _offsets(spectrum, n_planes), n_planes)
        if kind.startswith("CPMG"):
            return _axis("νCPMG", "Hz", _cpmg_frequencies(spectrum), n_planes)
        if kind in ("T1", "T2", "R1", "R2"):
            times = get_relaxation_times(spectrum)
            return _axis("Delay", "s", None if times is None else [float(t) for t in times], n_planes)
    except (OSError, ValueError) as exc:
        logger.warning("No plane values for spectrum %s: %s", spectrum.spectrum_uuid, exc)
    return dict(NO_AXIS)


def _axis(name: str, unit: str, values: Optional[List[Optional[float]]], n_planes: int) -> dict:
    if not values or len(values) != n_planes:
        return dict(NO_AXIS)
    return {"name": name, "unit": unit, "values": values}


def _offsets(spectrum: Any, n_planes: int) -> Optional[List[Optional[float]]]:
    """Offsets, with the planes they do not cover taken as reference planes at the start."""
    if not spectrum.f3list_path or not os.path.exists(spectrum.f3list_path):
        return None
    offsets = _parse_f3list(spectrum.f3list_path)
    return [None] * (n_planes - len(offsets)) + offsets if offsets else None


def _cpmg_frequencies(spectrum: Any) -> Optional[List[Optional[float]]]:
    if not spectrum.t_relax or spectrum.t_relax <= 0:
        return None
    return [cycles / spectrum.t_relax or None for cycles in cpmg_cycles(spectrum, spectrum.t_relax)]
