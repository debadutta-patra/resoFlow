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


"""Finds fitted peaks that are no longer the peak that was picked.

A solver can end with a line that moved away, collapsed or flattened out. Its height and
amplitude look like any other, so the saved values are checked whenever a fit is read. Fits
saved before this check are covered too.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

Rows = List[Dict[str, Any]]

# Full width at half maximum in units of sigma. The Voigt model has gamma equal to sigma.
FWHM_PER_SIGMA = 2.0
VOIGT_FWHM_PER_SIGMA = 3.6013

# In points. Even a signal cut off at the end of the acquisition is wider than this. Such a line can
# match all points of a peak that lies between two of them, so its residuals look good.
NARROWEST_LINE = 1.0


def peak_problem(row: Dict[str, Any]) -> Optional[str]:
    """Why this row, one peak in one plane, does not describe its peak; None when it does.

    Rows without a fitting window or shape cannot be judged and give None.
    """
    offsets, widths, relative_widths = [], [], []
    for axis in "xy":
        start = _number(row, f"{axis.upper()}_AXISf")
        radius = _number(row, f"{axis}_radius", f"{axis.upper()}_RADIUS")
        centre = _number(row, f"center_{axis}")
        sigma = _number(row, f"sigma_{axis}")
        if start is None or not radius or centre is None or sigma is None:
            return None
        width = sigma * (VOIGT_FWHM_PER_SIGMA if row.get("lineshape") == "V" else FWHM_PER_SIGMA)
        offsets.append((centre - start) / radius)
        widths.append(width)
        relative_widths.append(width / (2 * radius))
    if math.hypot(*offsets) > 1:
        return "The fitted position is outside the fitting window of the peak."
    if min(widths) < NARROWEST_LINE:
        return (
            "The fitted line is narrower than one point of the spectrum. It can match the points "
            "and still be far too high between them."
        )
    if max(relative_widths) > 1:
        return "The fitted line is wider than the fitting window of the peak."
    return None


def mark_problems(results: Rows) -> Rows:
    """Add ``problem`` to every plane with one, in the nested format or the older flat one."""
    for peak in results:
        planes = peak.get("planes")
        for plane in planes if isinstance(planes, list) else [peak]:
            problem = peak_problem({**peak, **plane})
            if problem:
                plane["problem"] = problem
    return results


def _number(row: Dict[str, Any], *keys: str) -> Optional[float]:
    for key in keys:
        value = row.get(key)
        if isinstance(value, (int, float)) and math.isfinite(value):
            return float(value)
    return None
