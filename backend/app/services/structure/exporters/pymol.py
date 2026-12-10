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
from .model import ResolvedExport, ResolvedResidue

_TEMPLATE_DIR = Path(__file__).parent / "templates"

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATE_DIR)),
    undefined=StrictUndefined,
    keep_trailing_newline=True,
    trim_blocks=True,
    lstrip_blocks=True,
)


def _selector(residue: ResolvedResidue) -> str:
    return f"/{residue.chain}/{residue.export_res_num}{residue.ins_code or ''}"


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
        no_value_radius = 0.05 if resolved.spec.color.no_data_style == "thin_grey" else 0.0

        context = {
            "provenance": "# " + "\n# ".join(resolved.provenance.splitlines()),
            "structure_file": resolved.structure_filename.split("/")[-1],
            "data_residues": [
                {
                    "nmr_key": r.nmr_key,
                    "selector": _selector(r),
                    "value": self._fmt(r.value),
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
            "range_min": f"{resolved.color_range.min:.3f}",
            "range_max": f"{resolved.color_range.max:.3f}",
            "putty_min_radius": 0.2,
            "putty_max_radius": 1.5,
            "putty_range": f"{resolved.putty_range:.3f}",
            "hide_no_value": resolved.spec.color.no_data_style == "hidden",
            "no_value_radius": no_value_radius,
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
