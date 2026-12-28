"""The data every exporter receives.

``ResolvedExport`` is the (ViewSpec, project, analysis) triple flattened into
explicit, per-residue rows plus the resolved colour scale. Exporters only ever
see this object, so they cannot disagree about which residues have data, what
the range is, or which palette applies.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import List, Optional, Tuple

from ..view_spec import ViewSpec
from .camera import CameraPose
from .colors import ColorRange, normalize_magnitude, scale_value
from .palettes import Palette, get_palette, stops_for

#: Tube width at the smallest and largest |value|, as a multiple of the radius.
MIN_WIDTH = 0.2
MAX_WIDTH = 1.5
#: The same for residues without a value: a trace thinner than any value.
TRACE_WIDTH = 0.125

#: Bump when the emitted script shape changes (goldens depend on it).
SCRIPT_FORMAT_VERSION = 3


@dataclass(frozen=True)
class ResolvedResidue:
    """One mapped residue, in the numbering the viewer used and in auth ids."""

    nmr_key: str
    nmr_res_num: int
    nmr_symbol: Optional[str]
    nmr_res_name: Optional[str]
    chain: str
    #: Number in the numbering the offset was applied in (what the screen shows).
    struct_res_num: int
    #: Same residue in auth numbering (what PyMOL/ChimeraX always expect).
    auth_res_num: Optional[int]
    label_res_num: Optional[int]
    ins_code: str
    res_name: str
    value: Optional[float]
    error: Optional[float]
    #: ok | failed | no_data | missing
    status: str
    probe: str
    scope: str

    @property
    def has_data(self) -> bool:
        return self.status == "ok" and self.value is not None

    @property
    def export_res_num(self) -> Optional[int]:
        """Residue number to emit: auth when available (both programs use it)."""
        return self.auth_res_num if self.auth_res_num is not None else self.struct_res_num


@dataclass
class ResolvedExport:
    spec: ViewSpec
    analysis_name: str
    analysis_uuid: str
    step: str
    metric_key: str
    metric_label: str
    metric_unit: str
    structure_filename: str
    #: Host/container path of the structure file, for the ZIP bundle.
    structure_path: str
    residues: List[ResolvedResidue]
    color_range: ColorRange
    palette: Palette
    #: Reverse the palette ramp (low/high swapped).
    reverse: bool
    #: "auth" | "label" — for the provenance header only.
    numbering: str
    #: Stored camera pose, or None to let the program frame the scene itself.
    camera: Optional[CameraPose] = None

    @property
    def no_data_color(self) -> str:
        return self.spec.color.no_data
    resoflow_version: str = "2026.12"
    generated_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
    )

    # --- convenience for templates -------------------------------------------

    @property
    def stops(self):
        return stops_for(self.palette, self.reverse)

    @property
    def data_residues(self) -> List[ResolvedResidue]:
        return [r for r in self.residues if r.has_data]

    @property
    def no_value_residues(self) -> List[ResolvedResidue]:
        """Mapped residues with no value: failed, no_data (missing ones have none)."""
        return [r for r in self.residues if r.status in ("failed", "no_data")]

    @property
    def missing_residues(self) -> List[ResolvedResidue]:
        return [r for r in self.residues if r.status == "missing"]

    @property
    def signed(self) -> bool:
        return self.color_range.diverging

    @property
    def diverging_palette(self) -> bool:
        return self.palette.diverging

    @property
    def color_folded(self) -> bool:
        """The colour needs a number of its own: |value| or its log.

        False for a magnitude scale without negative values, such as a rate.
        """
        return any(self.color_value(r.value) != r.value for r in self.data_residues)

    def color_value(self, value: float) -> float:
        """The number to colour a residue by, in the units of the colour range."""
        return scale_value(value, self.color_range)

    @property
    def color_limits(self) -> Tuple[float, float]:
        """The ends of the colour range, as the scripts need them.

        When every residue has the same |value| the range has no width. The view
        draws them in the middle colour, so the value goes to the middle here.
        """
        low, high = self.color_range.min, self.color_range.max
        return (low, high) if high > low else (low - 0.5, low + 0.5)

    @property
    def color_scale_label(self) -> str:
        if self.color_range.log:
            return "log10 of the magnitude"
        return "signed" if self.signed else "magnitude"

    @property
    def width_encodes_metric(self) -> bool:
        """False for a colour-only view, and for a surface, which has no width."""
        representation = self.spec.representation
        return (
            representation.data_mode == "width_and_color"
            and representation.base != "surface"
        )

    @property
    def magnitude_range(self) -> Tuple[float, float]:
        """Smallest and largest |value|: the ends of the width scale."""
        magnitudes = [
            abs(r.value)
            for r in self.data_residues
            if r.value is not None and math.isfinite(r.value)
        ]
        return (min(magnitudes), max(magnitudes)) if magnitudes else (0.0, 1.0)

    def width_for(self, value: float) -> float:
        """Tube width of a value. It follows |value|: a width has no sign."""
        t = normalize_magnitude(value, self.spec.color.scale, self.magnitude_range)
        low = self.data_min_width
        return low + t * (MAX_WIDTH - low)

    @property
    def width_floor(self) -> float:
        """Thinnest width the view asks for, on the MAX_WIDTH scale (0 = none)."""
        return self.spec.representation.min_width * MAX_WIDTH

    @property
    def data_min_width(self) -> float:
        """Width of the lowest value: a floor raises it, never lowers it."""
        return max(MIN_WIDTH, self.width_floor)

    @property
    def no_value_width(self) -> float:
        """Width of a residue without a value."""
        return max(TRACE_WIDTH, self.width_floor)

    @property
    def provenance(self) -> str:
        return (
            f"Analysis: {self.analysis_name} (UUID: {self.analysis_uuid})\n"
            f"Step: {self.step}\n"
            f"Metric: {self.metric_label} ({self.metric_key}) [{self.metric_unit}]\n"
            f"Structure: {self.structure_filename}\n"
            f"Numbering: {self.numbering}\n"
            f"Colour range: {self.color_range.min:.3f} .. {self.color_range.max:.3f}"
            f" ({self.color_scale_label})\n"
            f"Palette: {self.palette.key}{' (reversed)' if self.reverse else ''}\n"
            f"resoFlow version: {self.resoflow_version}\n"
            f"Script format: {SCRIPT_FORMAT_VERSION}\n"
            f"Generated: {self.generated_at}"
        )


def palette_for(spec: ViewSpec) -> Palette:
    return get_palette(spec.color.palette)
