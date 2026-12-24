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

"""Exit code 0 is no proof of a good spectrum, so look at what the scripts wrote."""

from __future__ import annotations

from pathlib import Path
from typing import List

import numpy as np

from .errors import ProcessingError

# Below this ratio of strongest point to noise, nothing in a plane is clearly a peak.
_CLEAR_SIGNAL = 10.0


def check_fids(run_dir: Path, planes: int) -> None:
    """Every plane was converted, and nothing else."""
    found = {path.name for path in (run_dir / "fid").glob("test*.fid") if path.stat().st_size > 2048}
    expected = {f"test{i:03d}.fid" for i in range(1, planes + 1)}
    if found != expected:
        raise ProcessingError(
            f"The conversion wrote {len(found & expected)} of {planes} planes. See the log."
        )


def check_spectrum(path: Path, planes: int) -> List[str]:
    """Raise when the spectrum cannot be used, return what the user should look at."""
    import nmrglue as ng

    if not path.is_file():
        raise ProcessingError("The script finished without writing a spectrum. See the log.")
    try:
        _, data = ng.pipe.read(str(path))
    except Exception as exc:
        raise ProcessingError(f"The spectrum cannot be read: {str(exc)[:200]}")
    if data.ndim == 2:
        data = data[np.newaxis]
    if data.ndim != 3 or data.shape[0] != planes:
        shape = " × ".join(str(n) for n in data.shape)
        raise ProcessingError(f"The spectrum has the shape {shape}, but {planes} planes were expected.")
    if not np.isfinite(data).all():
        raise ProcessingError("The spectrum contains values that are not numbers.")

    empty, weak = [], 0
    for i, plane in enumerate(data, start=1):
        strongest = float(np.abs(plane).max())
        if strongest == 0.0:
            empty.append(i)
            continue
        noise = float(np.median(np.abs(plane - np.median(plane)))) * 1.4826
        weak += noise > 0 and strongest / noise < _CLEAR_SIGNAL
    if empty:
        shown = ", ".join(map(str, empty[:10])) + ("…" if len(empty) > 10 else "")
        raise ProcessingError(f"Planes without any signal or noise: {shown}. Was the experiment stopped early?")
    if weak == planes:
        return ["No plane has a clear peak. Check the phases, the carriers and the conversion values."]
    return []
