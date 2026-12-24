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


"""Data and model of a fitted cluster in one plane, and how well each plane was fitted.

Works from the saved fit and the spectrum alone: the saved rows hold every shape parameter and
the fitting window, so neither the peak list nor the options of the fit are needed again.
"""

from __future__ import annotations

import math
import os
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

import nmrglue as ng
import numpy as np

from ..spectrum.plotting import estimate_noise_mad
from .fitting import (
    deal_with_peaks_on_edge_of_spectrum,
    get_limits_for_axis_in_points,
)
from .io import Pseudo3D
from .lineshapes import Lineshape, get_lineshape_function

Rows = List[Dict[str, Any]]


class SurfaceError(ValueError):
    """The surface cannot be drawn; the message is meant for the user."""


# --- Saved fit ---------------------------------------------------------------


def flatten_results(results: Rows) -> Rows:
    """One row per peak and plane, from the nested format or the older flat one."""
    rows: Rows = []
    for peak in results:
        planes = peak.get("planes")
        if isinstance(planes, list):
            shared = {k: v for k, v in peak.items() if k != "planes"}
            rows.extend({**shared, **plane} for plane in planes)
        else:
            rows.append(peak)
    return rows


def group_by_cluster(rows: Rows) -> Dict[int, Dict[int, Rows]]:
    """``{cluster: {plane: rows}}``."""
    clusters: Dict[int, Dict[int, Rows]] = defaultdict(lambda: defaultdict(list))
    for row in rows:
        if row.get("clustid") is not None:
            clusters[int(row["clustid"])][int(row.get("plane") or 0)].append(row)
    return clusters


# --- Spectrum ----------------------------------------------------------------


def read_planes(spectrum_path: str) -> Pseudo3D:
    """The spectrum as planes x F1 x F2; a 2D spectrum is one plane."""
    if os.path.isdir(spectrum_path):
        dic, data = ng.bruker.read_pdata(spectrum_path)
    else:
        dic, data = ng.pipe.read(spectrum_path)
    if data.ndim not in (2, 3):
        raise SurfaceError("The spectrum must be 2D or pseudo-3D.")
    return Pseudo3D(dic, data, list(range(data.ndim)))


def spectrum_noise(data: np.ndarray) -> Optional[float]:
    """Noise (one standard deviation) shared by all planes: the median of the planes' estimates."""
    estimates = [float(estimate_noise_mad(plane)) for plane in data]
    estimates = [value for value in estimates if math.isfinite(value) and value > 0]
    return float(np.median(estimates)) if estimates else None


# --- Model -------------------------------------------------------------------


@dataclass
class ClusterWindow:
    """Box around a cluster and, inside it, the points the fit used."""

    x: slice
    y: slice
    mask: np.ndarray
    grid: np.ndarray

    @property
    def empty(self) -> bool:
        return not self.mask.any()


def cluster_window(peaks: Rows, plane_shape: Tuple[int, int]) -> ClusterWindow:
    """The fitting window: one ellipse per peak around its starting position."""
    ellipses = []
    for peak in peaks:
        ellipses.append((
            _first(peak, "X_AXISf", "center_x"),
            _first(peak, "Y_AXISf", "center_y"),
            _first(peak, "x_radius", "X_RADIUS"),
            _first(peak, "y_radius", "Y_RADIUS"),
        ))
    if not ellipses or any(value is None for ellipse in ellipses for value in ellipse):
        raise SurfaceError("The saved fit has no fitting window for this cluster. Run the fit again.")
    xs, ys, rxs, rys = zip(*ellipses)
    max_x, min_x = get_limits_for_axis_in_points(xs, max(rxs))
    max_y, min_y = get_limits_for_axis_in_points(ys, max(rys))
    max_x, min_x, max_y, min_y = deal_with_peaks_on_edge_of_spectrum(
        plane_shape, max_x, min_x, max_y, min_y
    )
    grid = np.array(np.meshgrid(np.arange(min_x, max_x), np.arange(min_y, max_y)))
    mask = np.zeros(grid.shape[1:], dtype=bool)
    for x, y, rx, ry in ellipses:
        mask |= ((grid[0] - x) / (rx or 1.0)) ** 2 + ((grid[1] - y) / (ry or 1.0)) ** 2 <= 1.0
    return ClusterWindow(slice(min_x, max_x), slice(min_y, max_y), mask, grid)


def model_surface(peaks: Rows, grid: np.ndarray) -> np.ndarray:
    """Sum of the fitted peaks on ``grid``."""
    total = np.zeros(grid.shape[1:])
    for peak in peaks:
        lineshape = Lineshape(peak.get("lineshape") or "PV")
        shape = [peak["amp"], peak["center_x"], peak["center_y"], peak["sigma_x"], peak["sigma_y"]]
        if lineshape == Lineshape.PV_PV:
            shape += [peak["fraction_x"], peak["fraction_y"]]
        elif lineshape != Lineshape.V:
            shape.append(peak["fraction"])
        if any(value is None for value in shape):
            raise SurfaceError("The saved fit has no line shape for this cluster. Run the fit again.")
        total += get_lineshape_function(lineshape)(grid, *shape).reshape(total.shape)
    return total


def cluster_surface(spectrum: Pseudo3D, planes: Dict[int, Rows], cluster_id: int, plane: int) -> dict:
    """Data, model and residual of a cluster in ``plane``; points outside the fit are null."""
    _check_planes(spectrum, planes)
    peaks = planes[plane]
    window = _checked_window(peaks, spectrum)
    data = spectrum.data[:, window.y, window.x]
    model = model_surface(peaks, window.grid)
    residual = data[plane] - model

    inside = data[:, window.mask]
    decimals = _decimals(float(np.abs(inside).max()))
    noise = _noise(spectrum, planes)

    def grid(values: np.ndarray) -> list:
        rounded = np.round(values.astype(float), decimals)
        return np.where(window.mask, rounded, None).tolist()

    return {
        "cluster_id": cluster_id,
        "plane": plane,
        "x_ppm": [float(spectrum.uc_f2.ppm(i)) for i in range(window.x.start, window.x.stop)],
        "y_ppm": [float(spectrum.uc_f1.ppm(i)) for i in range(window.y.start, window.y.stop)],
        "xlabel": f"{str(spectrum.f2_label).strip() or 'F2'} (ppm)",
        "ylabel": f"{str(spectrum.f1_label).strip() or 'F1'} (ppm)",
        "experimental": grid(data[plane]),
        "model": grid(model),
        "residuals": grid(residual),
        "intensity_range": [float(inside.min()), float(inside.max())],
        "noise_sigma": noise,
        "misfit": _misfit(residual[window.mask], noise),
        "largest_residual": _largest(residual[window.mask], data[plane][window.mask]),
        "peaks": [
            {
                "assignment": str(peak.get("assignment") or ""),
                "x_ppm": peak.get("center_x_ppm"),
                "y_ppm": peak.get("center_y_ppm"),
                "height": peak.get("height"),
            }
            for peak in peaks
        ],
    }


def cluster_misfits(spectrum: Pseudo3D, clusters: Dict[int, Dict[int, Rows]]) -> Dict[int, List[Optional[float]]]:
    """Misfit of every cluster in every plane."""
    noise = _noise(spectrum, next(iter(clusters.values()))) if clusters else None
    misfits: Dict[int, List[Optional[float]]] = {}
    for cluster_id, planes in clusters.items():
        _check_planes(spectrum, planes)
        values: List[Optional[float]] = [None] * spectrum.data.shape[0]
        window = _checked_window(next(iter(planes.values())), spectrum)
        for plane, peaks in planes.items():
            residual = spectrum.data[plane, window.y, window.x] - model_surface(peaks, window.grid)
            values[plane] = _misfit(residual[window.mask], noise)
        misfits[cluster_id] = values
    return misfits


def _noise(spectrum: Pseudo3D, planes: Dict[int, Rows]) -> Optional[float]:
    """The noise the fit was judged by; older fits did not save it."""
    saved = next(iter(planes.values()))[0].get("noise_sigma")
    return saved or spectrum_noise(spectrum.data)


def _check_planes(spectrum: Pseudo3D, planes: Dict[int, Rows]) -> None:
    if max(planes) >= spectrum.data.shape[0]:
        raise SurfaceError("The spectrum has fewer planes than the saved fit. Run the fit again.")


def _checked_window(peaks: Rows, spectrum: Pseudo3D) -> ClusterWindow:
    window = cluster_window(peaks, spectrum.data.shape[1:])
    if window.empty:
        raise SurfaceError("This cluster lies outside the spectrum. Run the fit again.")
    return window


def _misfit(residual: np.ndarray, noise: Optional[float]) -> Optional[float]:
    """Root-mean-square residual in units of the noise: about 1 when only noise is left."""
    return float(np.sqrt(np.mean(np.square(residual, dtype=float))) / noise) if noise else None


def _largest(residual: np.ndarray, data: np.ndarray) -> Optional[float]:
    """Largest residual as a fraction of the strongest point of the cluster."""
    top = float(np.abs(data).max())
    return float(np.abs(residual).max()) / top if top else None


def _decimals(largest: float) -> int:
    """Decimals that keep six significant digits of ``largest``."""
    return 5 - math.floor(math.log10(largest)) if largest > 0 else 0


def _first(row: Dict[str, Any], *keys: str) -> Optional[float]:
    for key in keys:
        if row.get(key) is not None:
            return float(row[key])
    return None
