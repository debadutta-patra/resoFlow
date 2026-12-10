"""Palette definitions shared by every export format.

One table drives the PyMOL ramps, the ChimeraX palette names and (later) the
legend PNG, so the three programs at least start from the same colours.

The stop lists mirror ``frontend/src/lib/structureViewer.ts`` (``PALETTE_COLORS``),
which is what the on-screen viewer interpolates. Positions are 0..1, colours
are RGB in 0..1 for PyMOL and ``#rrggbb`` for the legend.

Note on parity: Mol*, PyMOL and ChimeraX interpolate differently and ChimeraX
only accepts named palettes, so exact agreement is not achievable. These are
the same control points, which keeps the overall colour story identical.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Tuple

RGB = Tuple[float, float, float]


def _hex(value: str) -> RGB:
    value = value.lstrip("#")
    return (
        int(value[0:2], 16) / 255.0,
        int(value[2:4], 16) / 255.0,
        int(value[4:6], 16) / 255.0,
    )


def _stops(colours: List[str]) -> List[Tuple[float, RGB]]:
    """Spread the colours evenly over 0..1 (as the frontend does)."""
    if len(colours) == 1:
        return [(0.0, _hex(colours[0]))]
    step = 1.0 / (len(colours) - 1)
    return [(i * step, _hex(colour)) for i, colour in enumerate(colours)]


@dataclass(frozen=True)
class Palette:
    key: str
    label: str
    #: True when the ramp passes through a neutral midpoint (zero).
    diverging: bool
    #: (position, rgb) control points.
    stops: List[Tuple[float, RGB]]
    #: Name PyMOL uses for the ramp we generate.
    pymol_name: str
    #: ChimeraX palette name, or None when ChimeraX has no equivalent.
    chimerax_name: str | None


_PALETTES: Dict[str, Palette] = {
    "viridis": Palette(
        key="viridis",
        label="Viridis (sequential)",
        diverging=False,
        stops=_stops(["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"]),
        pymol_name="rw_viridis",
        chimerax_name="viridis",
    ),
    "plasma": Palette(
        key="plasma",
        label="Plasma (sequential)",
        diverging=False,
        stops=_stops(["#0d0887", "#6a00a8", "#b12a90", "#e16462", "#fca636", "#f0f921"]),
        pymol_name="rw_plasma",
        chimerax_name="plasma",
    ),
    "cividis": Palette(
        key="cividis",
        label="Cividis (colour-blind safe)",
        diverging=False,
        stops=_stops(["#00224e", "#3b6a8c", "#7ab285", "#bfd24a", "#ffea46"]),
        pymol_name="rw_cividis",
        chimerax_name="cividis",
    ),
    "inferno": Palette(
        key="inferno",
        label="Inferno (sequential)",
        diverging=False,
        stops=_stops(["#000004", "#410967", "#932567", "#dd513a", "#fb9a06", "#fcfea4"]),
        pymol_name="rw_inferno",
        chimerax_name="inferno",
    ),
    "magma": Palette(
        key="magma",
        label="Magma (sequential)",
        diverging=False,
        stops=_stops(["#000004", "#3b0f6f", "#8c2981", "#de4968", "#fe9f6d", "#fcfdbf"]),
        pymol_name="rw_magma",
        chimerax_name="magma",
    ),
    "blue_white_red": Palette(
        key="blue_white_red",
        label="Blue – white – red (diverging)",
        diverging=True,
        stops=_stops(["#374eb8", "#ffffff", "#df3b3b"]),
        pymol_name="rw_bwr",
        chimerax_name="blue white red",
    ),
    "red_white_blue": Palette(
        key="red_white_blue",
        label="Red – white – blue (diverging)",
        diverging=True,
        stops=_stops(["#df3b3b", "#ffffff", "#374eb8"]),
        pymol_name="rw_rwb",
        chimerax_name="red white blue",
    ),
}

#: Fallback used for an unknown palette name.
DEFAULT_PALETTE = _PALETTES["viridis"]


def get_palette(key: str) -> Palette:
    """Palette by key, falling back to viridis (never raise on a stored name)."""
    return _PALETTES.get(key, DEFAULT_PALETTE)


def all_palettes() -> List[Palette]:
    return list(_PALETTES.values())


def reverse_stops(palette: Palette) -> List[Tuple[float, RGB]]:
    """Mirror the ramp (low and high ends swapped)."""
    return [(1.0 - position, rgb) for position, rgb in reversed(palette.stops)]


def stops_for(palette: Palette, reverse: bool = False) -> List[Tuple[float, RGB]]:
    return reverse_stops(palette) if reverse else palette.stops


def sample_hex(palette: Palette, t: float, reverse: bool = False) -> str:
    """Interpolate the ramp at ``t`` and return ``#rrggbb`` (for legends)."""
    stops = stops_for(palette, reverse)
    clamped = min(1.0, max(0.0, t))
    if len(stops) == 1:
        r, g, b = stops[0][1]
        return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"

    for index in range(len(stops) - 1):
        left_pos, left_rgb = stops[index]
        right_pos, right_rgb = stops[index + 1]
        if clamped <= right_pos or index == len(stops) - 2:
            span = right_pos - left_pos
            local = 0.0 if span <= 0 else (clamped - left_pos) / span
            local = min(1.0, max(0.0, local))
            rgb = tuple(
                left_rgb[channel] + (right_rgb[channel] - left_rgb[channel]) * local
                for channel in range(3)
            )
            return "#" + "".join(f"{int(c * 255):02x}" for c in rgb)

    r, g, b = stops[-1][1]
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"
