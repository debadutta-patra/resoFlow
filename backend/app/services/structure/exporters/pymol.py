"""PyMOL ``.pml`` exporter.

The script is deliberately free of runtime Python data structures: every
residue's value is written into its own ``alter`` line, so the file can be read
(and audited) as a plain list of instructions.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .base import ScriptExporter
from .camera import pymol_set_view_command
from .model import MAX_WIDTH, TRACE_WIDTH, ResolvedExport, ResolvedResidue

_TEMPLATE_DIR = Path(__file__).parent / "templates"

#: Radius in Angstrom of a tube of width 1 (PyMOL's own default).
_PUTTY_RADIUS = 0.4

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATE_DIR)),
    undefined=StrictUndefined,
    keep_trailing_newline=True,
    trim_blocks=True,
    lstrip_blocks=True,
)


def _selector(residue: ResolvedResidue) -> str:
    """Select one residue of the loaded object.

    Spelled out, because the short form is easy to get wrong without an error:
    ``/A/14`` reads as object A, segment 14 and matches nothing. A negative
    number is escaped, or PyMOL reads it as a range (the backslash is doubled
    for the Python string it is written into).
    """
    number = str(residue.export_res_num).replace("-", "\\\\-")
    chain = (residue.chain or "").strip() or "''"
    return f"structure and chain {chain} and resi {number}{residue.ins_code or ''}"


def _hex_to_rgb(value: str):
    """'#rrggbb' -> (r, g, b) floats in 0..1."""
    value = value.lstrip("#")
    if len(value) != 6:
        value = "bbbbbb"
    return tuple(int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def _rgb(rgb) -> str:
    return ", ".join(f"{channel:.3f}" for channel in rgb)


class PyMOLExporter(ScriptExporter):
    key = "pymol"
    label = "PyMOL"

    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        palette = resolved.palette
        stops = [
            {
                "name": f"{palette.pymol_name}_{index}",
                "rgb": _rgb(rgb),
            }
            for index, (_position, rgb) in enumerate(resolved.stops)
        ]
        # `spectrum` accepts a space-separated list of colour names; a named
        # ramp does not work (PyMOL splits unknown palette names on "_").
        colour_list = " ".join(stop["name"] for stop in stops)

        context = {
            "provenance": "# " + "\n# ".join(resolved.provenance.splitlines()),
            "structure_file": resolved.structure_filename.split("/")[-1],
            "data_residues": [
                {
                    "nmr_key": r.nmr_key,
                    "selector": _selector(r),
                    "value": self._fmt(r.value),
                    "color_value": self._fmt(resolved.color_value(r.value)),
                    "width": f"{resolved.width_for(r.value):.3f}",
                }
                for r in resolved.data_residues
            ],
            "failed_residues": [
                {
                    "nmr_key": r.nmr_key,
                    "chain": r.chain,
                    "export_res_num": r.export_res_num,
                    "res_name": r.res_name,
                }
                for r in resolved.residues
                if r.status == "failed"
            ],
            "stops": stops,
            "colour_list": colour_list,
            "color_folded": resolved.color_folded,
            "color_scale_label": resolved.color_scale_label,
            "range_min": self._fmt(resolved.color_limits[0]),
            "range_max": self._fmt(resolved.color_limits[1]),
            "width_encodes_metric": resolved.width_encodes_metric,
            "putty_radius": _PUTTY_RADIUS,
            "max_width": MAX_WIDTH,
            "no_value_width": f"{TRACE_WIDTH:.3f}",
            "hide_no_value": resolved.spec.color.no_data_style == "hidden",
            "camera": (
                pymol_set_view_command(resolved.camera) if resolved.camera else None
            ),
            "background": "black" if resolved.spec.scene.background == "black" else "white",
            # PyMOL's set_color takes 0..1 floats, not 0..255 integers.
            "no_data_rgb": ", ".join(
                f"{channel:.3f}" for channel in _hex_to_rgb(resolved.no_data_color)
            ),
        }

        script = _env.get_template("pymol.pml.j2").render(**context)
        return {"view.pml": script.encode("utf-8")}
