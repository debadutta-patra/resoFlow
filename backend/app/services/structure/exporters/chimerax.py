"""ChimeraX exporter: a ``<metric>.defattr`` attribute file plus ``view.cxc``.

ChimeraX cannot take arbitrary colour stops in ``color byattribute``, so the
chosen palette is translated to its named equivalent; where ChimeraX has no
such palette the script falls back to viridis and says so in a comment.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .base import ScriptExporter
from .camera import chimerax_view_command
from .model import ResolvedExport, ResolvedResidue

_TEMPLATE_DIR = Path(__file__).parent / "templates"

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATE_DIR)),
    undefined=StrictUndefined,
    keep_trailing_newline=True,
    trim_blocks=True,
    lstrip_blocks=True,
)

ATTRIBUTE_NAME = "resoFlow_metric"


def _colormap_argument(resolved: ResolvedExport) -> str:
    """Colon-separated ``position,#rrggbb`` stops, the form ChimeraX parses.

    Every stop carries an explicit position: ChimeraX rejects a map that mixes
    valued and unvalued entries ("Number of values and color must match"), and
    hex avoids the commas inside ``rgb(...)`` that its parser also splits on.
    """
    parts = []
    for position, rgb in resolved.stops:
        r, g, b = (int(round(channel * 255)) for channel in rgb)
        parts.append(f"{position:.3f},#{r:02x}{g:02x}{b:02x}")
    return ":".join(parts)


def _attribute_lines(resolved: ResolvedExport) -> List[str]:
    lines = [
        f"attribute: {ATTRIBUTE_NAME}",
        "recipient: residues",
        "match mode: 1-to-1",
    ]
    # A ChimeraX atom spec has no slot for a PDB insertion code, so the value is
    # attached to the residue number alone. Say so rather than failing silently.
    inserted = [r for r in resolved.data_residues if r.ins_code]
    if inserted:
        listed = ", ".join(f"{r.chain}{r.export_res_num}{r.ins_code}" for r in inserted[:10])
        lines.append(
            "# note: insertion codes are not supported in a ChimeraX atom spec "
            f"and were dropped: {listed}"
        )

    for residue in resolved.data_residues:
        spec = f"/{residue.chain}:{residue.export_res_num}"
        # ChimeraX requires "<tab> atomspec <tab> value" for a data line: the
        # leading tab is what marks the line as data rather than a control.
        lines.append(f"\t{spec}\t{residue.value:.6f}")
    return lines


class ChimeraXExporter(ScriptExporter):
    key = "chimerax"
    label = "ChimeraX"

    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        palette = resolved.palette
        # ChimeraX accepts an explicit colour map as colon-separated colours, so
        # the exported ramp is exactly the one on screen. Using a named palette
        # would either miss our stops or make ChimeraX fetch a palette from
        # colourlovers.com (a network call inside an export script).
        palette_arg = _colormap_argument(resolved)
        chimerax_palette = palette_arg

        attribute_name = f"{resolved.metric_key}.defattr"
        commands: List[str] = [
            f"# palette: {palette.key}{' (reversed)' if resolved.reverse else ''} "
            "as explicit colour stops"
        ]

        # Colour: always by attribute, centred on zero for a signed metric.
        # `range` (not minColorValue/maxColorValue) is the documented keyword.
        colour = (
            f"color byattribute r:{ATTRIBUTE_NAME} palette \"{chimerax_palette}\" "
            f"range {resolved.color_range.min:.3f},{resolved.color_range.max:.3f} "
            f"noValueColor {resolved.no_data_color}"
        )
        # No `midColorValue`: the range is already symmetric for a signed
        # metric, and the keyword does not exist in older ChimeraX builds.
        commands.append(colour)

        # Width: only when the spec asks for it.
        # `worm` is an alias for `cartoon byattribute` (it expands to the same
        # command), and that command needs two attr:radius way points.
        if resolved.spec.representation.data_mode == "width_and_color":
            commands.append(
                f"cartoon byattribute r:{ATTRIBUTE_NAME} min:0.2 max:1.5"
            )
        else:
            commands.append("cartoon")
        # A key/legend for the attribute colours, so the figure is readable
        # without the original script.
        commands.append("key")

        context = {
            "provenance": "# " + "\n# ".join(resolved.provenance.splitlines()),
            "structure_file": resolved.structure_filename.split("/")[-1],
            "defattr_file": attribute_name,
            "representation": "\n".join(commands),
            "camera": (
                chimerax_view_command(resolved.camera) if resolved.camera else None
            ),
        }

        cxc = _env.get_template("chimerax.cxc.j2").render(**context)
        defattr = "\n".join(_attribute_lines(resolved)) + "\n"

        files = {
            "view.cxc": cxc.encode("utf-8"),
            attribute_name: defattr.encode("utf-8"),
        }
        # The script opens the structure by name, so ship it alongside: a zip
        # that references a file it does not contain cannot be run.
        if resolved.structure_path:
            from pathlib import Path as _Path

            structure_name = resolved.structure_filename.split("/")[-1]
            files[structure_name] = _Path(resolved.structure_path).read_bytes()
        return files
