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

"""Find the zero-order phases of both axes of a spectrum.

NMRPipe's own search (``basicAutoPhase.com``) covers the direct axis only and goes wrong while
the indirect one is out of phase. Here both are searched together: in phase, a plane whose
peaks are positive has the least negative intensity. First-order phases are left as they are.
"""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import numpy as np

from .errors import ProcessingError

# Only points this far above the noise count, and this high compared with the strongest one:
# noise and the baseline correction of a spectrum that was out of phase must not decide.
_ABOVE_NOISE = 20.0
_OF_STRONGEST = 0.2
_COARSE_STEP = 5
# With few or narrow peaks, phases some degrees apart leave next to nothing negative: this share
# of the whole intensity more than the least. The middle of them is taken, not one at the edge.
_AS_GOOD = 0.001
_NEAR = range(-24, 25, 2)


def _quarter_turned(plane: np.ndarray, axis: int) -> np.ndarray:
    """The plane with every peak 90° out of phase along ``axis`` (NMRPipe's ``HT``)."""
    n = plane.shape[axis]
    spectrum = np.fft.fft(plane, 2 * n, axis=axis)
    weights = np.zeros(2 * n)
    weights[0] = weights[n] = 1
    weights[1:n] = 2
    shape = [1, 1]
    shape[axis] = 2 * n
    turned = np.fft.ifft(spectrum * weights.reshape(shape), axis=axis).imag
    return turned[:n] if axis == 0 else turned[:, :n]


def find_phases(plane: np.ndarray) -> Tuple[int, int]:
    """Degrees to add to P0 of the direct (last) and of the indirect axis."""
    real = np.asarray(plane, dtype=float)
    turned_x = _quarter_turned(real, 1)
    parts = (real, turned_x, _quarter_turned(real, 0), _quarter_turned(turned_x, 0))
    strength = np.sqrt(sum(part * part for part in parts))
    noise = float(np.median(np.abs(real - np.median(real)))) * 1.4826
    signal = strength > max(_ABOVE_NOISE * noise, _OF_STRONGEST * strength.max())
    if noise == 0 or np.count_nonzero(signal) < 10:
        raise ProcessingError("There are no clear peaks to find the phases with.", 422)
    rr, ir, ri, ii = (part[signal] / strength.max() for part in parts)

    def negative(x: int, y: int) -> float:
        cx, sx = np.cos(np.radians(x)), np.sin(np.radians(x))
        cy, sy = np.cos(np.radians(y)), np.sin(np.radians(y))
        turned = cy * (cx * rr - sx * ir) - sy * (cx * ri - sx * ii)
        return float(-np.sum(np.minimum(turned, 0)))

    # Turning both axes by 180° changes nothing, so half of the indirect range is enough.
    x, y = min(
        (
            (x, y)
            for y in range(-90, 90, _COARSE_STEP)
            for x in range(-180, 180, _COARSE_STEP)
        ),
        key=lambda pair: negative(*pair),
    )
    left = np.array([[negative(x + i, y + j) for j in _NEAR] for i in _NEAR])
    as_good = left <= left.min() + _AS_GOOD * float(np.sum(strength[signal])) / strength.max()
    off_x, off_y = (np.asarray(_NEAR)[found].mean() for found in np.nonzero(as_good))
    return round(x + off_x), round(y + off_y)


def normalised(degrees: float) -> float:
    """The same phase within -180 (left out) to 180."""
    turned = -((-degrees + 180.0) % 360.0 - 180.0)
    return round(turned, 2) + 0.0


def strongest_plane(path: Path) -> np.ndarray:
    """The plane with the highest peak: a reference plane, or the first of a decay."""
    import nmrglue as ng

    _, data = ng.pipe.read(str(path))
    if data.ndim == 2:
        return data
    return data[int(np.argmax([np.abs(plane).max() for plane in data]))]
