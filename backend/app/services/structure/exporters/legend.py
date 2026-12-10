"""Colour-bar legend as a transparent PNG, rendered from the resolved stops.

Used by the ZIP bundle so a figure comes with the key that explains its
colours. Deliberately simple: a horizontal ramp, tick labels at the range ends
(and at zero for a signed metric), and the palette name.
"""

from __future__ import annotations

import io

from .colors import ColorRange
from .model import ResolvedExport
from .palettes import sample_hex


def build_legend_png(resolved: ResolvedExport, width_in: float = 4.0, height_in: float = 0.9) -> bytes:
    import matplotlib

    matplotlib.use("Agg")  # no display in a worker container
    from matplotlib.figure import Figure
    import numpy as np

    stops = resolved.stops
    # Sample the ramp densely and let matplotlib draw it as an image, so the
    # legend matches the frontend interpolation rather than a matplotlib map.
    samples = 512
    rgb = np.zeros((1, samples, 3), dtype=float)
    for index in range(samples):
        t = index / (samples - 1)
        hex_colour = sample_hex(resolved.palette, t, resolved.reverse)
        rgb[0, index] = [int(hex_colour[i : i + 2], 16) / 255.0 for i in (1, 3, 5)]

    figure = Figure(figsize=(width_in, height_in), dpi=200)
    figure.patch.set_alpha(0.0)
    axes = figure.add_axes([0.06, 0.45, 0.88, 0.34])
    axes.imshow(rgb, aspect="auto", extent=(resolved.color_range.min, resolved.color_range.max, 0, 1))
    axes.set_yticks([])
    for spine in axes.spines.values():
        spine.set_visible(False)

    color_range = resolved.color_range
    ticks = [color_range.min]
    if color_range.min < 0 < color_range.max:
        ticks.append(0.0)
    ticks.append(color_range.max)
    axes.set_xticks(ticks)
    axes.set_xticklabels([f"{tick:.2f}" for tick in ticks], fontsize=7)
    axes.tick_params(length=0, pad=2)

    label = resolved.metric_label
    if resolved.metric_unit:
        label = f"{label} ({resolved.metric_unit})"
    palette_note = resolved.palette.key + (" reversed" if resolved.reverse else "")
    figure.text(
        0.06, 0.93, label,
        fontsize=8, ha="left", va="top", color="#111111",
    )
    figure.text(
        0.94, 0.93, palette_note,
        fontsize=7, ha="right", va="top", color="#555555",
    )

    buffer = io.BytesIO()
    figure.savefig(buffer, format="png", transparent=True, dpi=200)
    return buffer.getvalue()
