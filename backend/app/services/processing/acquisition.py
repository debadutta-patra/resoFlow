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

"""How the indirect axis was recorded: what its Fourier transform and its carrier depend on.

spex, like NMRPipe's own dialogs, leaves ``FT -neg`` and ``FT -alt`` to the user. Without the
one that is needed the spectrum looks good, but every peak has the wrong shift.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from ..path_auth import PathAuthContext, PathAuthError, open_beneath, safe_open_read
from .recipe import ConversionForm

_MAX_BYTES = 1024 * 1024
_FNMODE = re.compile(r"^##\$FnMODE= *(\d+)", re.MULTILINE)
_REVERSE = re.compile(r"^##\$REVERSE= *yes", re.MULTILINE)
_FREQUENCY = re.compile(r"^##\$(BF|SFO)([1-8])= *(\d+(?:\.\d*)?)", re.MULTILINE)
_NOT_QUADRATURE = ("0", "1", "7")
_STATES_TPPI = "5"


def _quadrature_axis(run_dir: Path) -> tuple[Optional[int], str]:
    """Bruker's number (2 or 3) and ``FnMODE`` of the one axis that is not the series."""
    modes = {}
    for number in (2, 3):
        path = run_dir / f"acqu{number}s"
        if number == 3 and not path.is_file():
            return 2, modes.get(2, "")  # a 2D has no other
        with open_beneath(run_dir, path, encoding="utf-8", errors="replace") as f:
            found = _FNMODE.search(f.read(_MAX_BYTES))
        if found and found[1] not in _NOT_QUADRATURE:
            modes[number] = found[1]
    return next(iter(modes.items())) if len(modes) == 1 else (None, "")


def recorded_reversed(
    ctx: PathAuthContext, source: Path, run_dir: Path, *, db: Optional[Session] = None
) -> bool:
    """Whether TopSpin was told to mirror the axis (``REVERSE``), as some pulse programs need."""
    number, _ = _quadrature_axis(run_dir)
    path = source / "pdata" / "1" / f"proc{number}s"
    if number is None or not path.is_file():
        return False
    try:
        with safe_open_read(ctx, path, db=db) as f:
            return bool(_REVERSE.search(f.read(_MAX_BYTES).decode("utf-8", errors="replace")))
    except (OSError, PathAuthError):
        return False


def transform_flags(run_dir: Path, form: ConversionForm, is_reversed: bool) -> Dict[str, bool]:
    """``neg`` and ``alt`` for the indirect axis converted with ``form``."""
    mode = next(axis.mode for axis in form.dims[1:] if axis.mode != "Real")
    # spex names States-TPPI data "Complex" too.
    alternates = mode == "States-TPPI" or (
        mode == "Complex" and _quadrature_axis(run_dir)[1] == _STATES_TPPI
    )
    return {"neg": is_reversed, "alt": alternates}


def recorded_carrier(run_dir: Path, conversion: Dict[str, Any]) -> Optional[float]:
    """Carrier in ppm (``O/BF``) of the channel that the indirect axis was recorded on.

    Frequency lists in ``bf ppm`` use this scale. The axis of the spectrum can differ from it
    by some hundredths of a ppm, when its carrier was calculated from the water signal.
    """
    path = run_dir / "acqus"
    if not path.is_file():
        return None
    with open_beneath(run_dir, path, encoding="utf-8", errors="replace") as f:
        found = _FREQUENCY.findall(f.read(_MAX_BYTES))
    base = {channel: float(value) for name, channel, value in found if name == "BF"}
    observed = next(axis["obsMhz"] for axis in conversion["dims"][1:] if axis["mode"] != "Real")
    for name, channel, value in found:
        if name == "SFO" and abs(float(value) - observed) < 1e-6 and base.get(channel):
            return round((float(value) / base[channel] - 1) * 1e6, 4)
    return None


def with_flags(processing: Dict[str, Any], **flags: bool) -> Dict[str, Any]:
    y = processing["y"]
    return {**processing, "y": {**y, "ft": {**y["ft"], **flags}}}
