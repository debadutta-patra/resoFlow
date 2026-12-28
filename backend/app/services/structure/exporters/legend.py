"""Colour-bar legend as a transparent PNG, rendered from the resolved stops.

Used by the ZIP bundle so a figure comes with the key that explains its
colours. Deliberately simple: a horizontal ramp, tick labels at the range ends
(and at zero for a signed metric), and the palette name. The ends of a log
scale are labelled in the unit of the metric, as on screen.
"""

from __future__ import annotations

import io
from typing import List, Tuple

from .colors import ColorRange
from .model import ResolvedExport
from .palettes import sample_hex


def legend_ticks(color_range: ColorRange) -> List[Tuple[float, str]]:
    """Position and text of each label under the bar (as ``lib/legend.ts``)."""
    low, high = color_range.min, color_range.max
    if color_range.log:
        ends = [(end, f"{float(f'{10**end:.3g}'):.12g}") for end in (low, high)]
        return [ends[0], ((low + high) / 2, "log scale"), ends[1]]
    ticks = [low, 0.0, high] if low < 0 < high else [low, high]
    return [(tick, f"{tick:.2f}") for tick in ticks]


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

    ticks = legend_ticks(resolved.color_range)
    axes.set_xticks([position for position, _text in ticks])
    axes.set_xticklabels([text for _position, text in ticks], fontsize=7)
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
