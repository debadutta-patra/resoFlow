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


"""Data and model of a fitted cluster in one plane, and the residual of every peak in every plane.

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


def _starting_ellipse(peak: Dict[str, Any]) -> tuple:
    return (
        _first(peak, "X_AXISf", "center_x"),
        _first(peak, "Y_AXISf", "center_y"),
        _first(peak, "x_radius", "X_RADIUS"),
        _first(peak, "y_radius", "Y_RADIUS"),
    )


def _ellipse(grid: np.ndarray, x: float, y: float, rx: float, ry: float) -> np.ndarray:
    return ((grid[0] - x) / (rx or 1.0)) ** 2 + ((grid[1] - y) / (ry or 1.0)) ** 2 <= 1.0


def cluster_window(peaks: Rows, plane_shape: Tuple[int, int]) -> ClusterWindow:
    """The fitting window: one ellipse per peak around its starting position."""
    ellipses = [_starting_ellipse(peak) for peak in peaks]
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
    for ellipse in ellipses:
        mask |= _ellipse(grid, *ellipse)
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


def peak_residuals(spectrum: Pseudo3D, clusters: Dict[int, Dict[int, Rows]]) -> Dict[int, List[dict]]:
    """Data minus model of every peak, per cluster in the order in which the saved rows name the peaks.

    ``at_top`` has one value per plane. It does not see a wrong shape or an unknown neighbour, so
    ``largest`` is the residual farthest from zero in the peak's own window, over all planes.
    ``q`` is the quality factor rms(data - model) / rms(data) of that window, over all planes: in a
    single plane it would be near 1 wherever a CEST dip leaves no signal. ``q_noise`` is the value
    that noise alone would give, so a weak peak with ``q`` close to it is fitted as well as it can be.
    """
    noise = fit_noise(spectrum, clusters)
    residuals: Dict[int, List[dict]] = {}
    for cluster_id, planes in clusters.items():
        _check_planes(spectrum, planes)
        window = _checked_window(next(iter(planes.values())), spectrum)
        found: Dict[Tuple[Any, int], dict] = {}
        for plane, peaks in planes.items():
            data = spectrum.data[plane, window.y, window.x].astype(float)
            residual = data - model_surface(peaks, window.grid)
            seen: Dict[Any, int] = defaultdict(int)
            for peak in peaks:
                name = peak.get("assignment")
                key = (name, seen[name])  # two peaks may carry one name
                seen[name] += 1
                entry = found.setdefault(key, {
                    "at_top": [None] * spectrum.data.shape[0], "largest": None, "sums": np.zeros(3),
                })
                entry["at_top"][plane] = _at_top(residual, window, peak)
                ellipse = _ellipse(window.grid, *_starting_ellipse(peak))
                inside = residual[ellipse]
                entry["sums"] += np.square(inside).sum(), np.square(data[ellipse]).sum(), inside.size
                if inside.size:
                    value = float(inside[np.abs(inside).argmax()])
                    if entry["largest"] is None or abs(value) > abs(entry["largest"]["residual"]):
                        entry["largest"] = {"plane": plane, "residual": value}
        for entry in found.values():
            misses, signal, points = entry.pop("sums")
            entry["q"] = math.sqrt(misses / signal) if signal else None
            entry["q_noise"] = noise * math.sqrt(points / signal) if signal and noise else None
        residuals[cluster_id] = list(found.values())
    return residuals


def _at_top(residual: np.ndarray, window: ClusterWindow, peak: Dict[str, Any]) -> Optional[float]:
    """The value at the data point nearest to the peak.

    A lost peak can lie outside the window; its picked position shows what the fit misses there.
    """
    for keys in (("center_x", "center_y"), ("X_AXISf", "Y_AXISf")):
        x, y = _first(peak, keys[0]), _first(peak, keys[1])
        if x is None or y is None or not (math.isfinite(x) and math.isfinite(y)):
            continue
        row, column = round(y) - window.y.start, round(x) - window.x.start
        if 0 <= row < window.mask.shape[0] and 0 <= column < window.mask.shape[1] and window.mask[row, column]:
            return float(residual[row, column])
    return None


def fit_noise(spectrum: Pseudo3D, clusters: Dict[int, Dict[int, Rows]]) -> Optional[float]:
    return _noise(spectrum, next(iter(clusters.values()))) if clusters else None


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
