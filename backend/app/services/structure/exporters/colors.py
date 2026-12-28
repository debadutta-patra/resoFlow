"""Colour-scale resolution for exports.

A faithful port of ``resolveColorRange`` / ``normalizeValue`` in
``frontend/src/lib/structureViewer.ts``. If the two drift, an exported script
colours a residue differently from the screen, so keep them in step.

Rules (same as the app):
  * ``abs`` transform      - range over the magnitudes, sequential.
  * ``signed`` transform   - symmetric range ``[-M, +M]``; zero is centred.
  * ``log`` scale          - range over ``log10|value|``, always sequential.
  * ``manual``             - the given bound(s) win; a missing bound keeps its
                             automatic value; signed bounds are read as ±max.
                             On a log scale they are still plain values.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Optional


@dataclass(frozen=True)
class ColorRange:
    min: float
    max: float
    #: Centred on zero (signed transform).
    diverging: bool
    #: Values are folded to |value| before normalising.
    use_abs: bool
    #: ``min`` and ``max`` are log10 of the magnitude.
    log: bool = False


def _log10(value: float) -> float:
    return math.log10(max(abs(value), 1e-10))


def resolve_color_range(
    values: Iterable[float],
    transform: str,
    scale: str = "linear",
    mode: str = "auto",
    manual_min: Optional[float] = None,
    manual_max: Optional[float] = None,
) -> ColorRange:
    clean = [float(v) for v in values if v is not None and math.isfinite(float(v))]

    log_scale = scale == "log"
    signed = transform == "signed" and not log_scale

    fallback = (
        ColorRange(-1.0, 1.0, diverging=True, use_abs=False)
        if signed
        else ColorRange(0.0, 1.0, diverging=False, use_abs=True, log=log_scale)
    )

    def auto_range() -> ColorRange:
        if not clean:
            return fallback

        if log_scale:
            logs = [_log10(v) for v in clean if abs(v) > 0]
            if not logs:
                return fallback
            return ColorRange(
                min(logs), max(logs), diverging=False, use_abs=True, log=True
            )

        if signed:
            magnitude = max(abs(v) for v in clean) or 1.0
            return ColorRange(-magnitude, magnitude, diverging=True, use_abs=False)

        magnitudes = [abs(v) for v in clean]
        return ColorRange(min(magnitudes), max(magnitudes), diverging=False, use_abs=True)

    auto = auto_range()
    if mode != "manual":
        return auto

    def bound(manual: Optional[float], automatic: float) -> float:
        # On a log scale the automatic value already is a logarithm, and zero
        # has none, so it counts as not given.
        if manual is None or (log_scale and manual == 0):
            return automatic
        return _log10(manual) if log_scale else float(manual)

    lo = bound(manual_min, auto.min)
    hi = bound(manual_max, auto.max)
    if lo > hi:
        lo, hi = hi, lo
    if signed:
        magnitude = max(abs(lo), abs(hi))
        lo, hi = -magnitude, magnitude
    if not hi > lo:
        hi = lo + 1.0
    return ColorRange(
        lo, hi, diverging=signed and lo < 0 < hi, use_abs=not signed, log=log_scale
    )


def scale_value(value: float, color_range: ColorRange) -> float:
    """The value in the units of the range: signed, |value| or log10|value|."""
    if color_range.log:
        return _log10(value)
    return abs(value) if color_range.use_abs else value


def normalize_magnitude(
    value: float, scale: str, magnitudes: tuple[float, float]
) -> float:
    """Map |value| into [0, 1] for a width; port of ``normalizeMagnitude``.

    ``magnitudes`` is the smallest and largest |value| of the view. A manual
    colour range does not change it, as on screen.
    """
    low, high = magnitudes
    magnitude = abs(value)
    if not math.isfinite(magnitude):
        return 0.0
    if scale == "log":
        if magnitude <= 0:
            return 0.0
        magnitude, low, high = _log10(magnitude), _log10(low), _log10(high)
    if high <= low:
        return 0.5
    return max(0.0, min(1.0, (magnitude - low) / (high - low)))


def normalize_value(value: float, color_range: ColorRange) -> float:
    """Map a value into [0, 1] for the resolved range."""
    if not math.isfinite(value):
        return 0.5
    if color_range.max <= color_range.min:
        return 0.5
    v = scale_value(value, color_range)
    return max(0.0, min(1.0, (v - color_range.min) / (color_range.max - color_range.min)))
