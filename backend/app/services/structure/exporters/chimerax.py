"""ChimeraX exporter: ``.defattr`` attribute files plus ``view.cxc``.

``<metric>.defattr`` always holds the metric as it is. What the view derives
from it has a file of its own: the value on the colour scale when the colour
follows |value| or its log, and the tube width when width shows the metric.

ChimeraX cannot take arbitrary colour stops in ``color byattribute``, so the
chosen palette is translated to its named equivalent; where ChimeraX has no
such palette the script falls back to viridis and says so in a comment.
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable, Dict, List

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .base import ScriptExporter
from .camera import chimerax_view_command
from .model import MAX_WIDTH, MIN_WIDTH, ResolvedExport

_TEMPLATE_DIR = Path(__file__).parent / "templates"

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATE_DIR)),
    undefined=StrictUndefined,
    keep_trailing_newline=True,
    trim_blocks=True,
    lstrip_blocks=True,
)

ATTRIBUTE_NAME = "resoFlow_metric"
COLOR_ATTRIBUTE_NAME = "resoFlow_color"
WIDTH_ATTRIBUTE_NAME = "resoFlow_width"

#: ChimeraX's own ``noValueRadius``, used when the script does not set one.
_NO_VALUE_RADIUS = 0.1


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


def _attribute_file(
    resolved: ResolvedExport, attribute: str, number: Callable[[float], float]
) -> bytes:
    """One attribute per file.

    ChimeraX's reader keeps a single set of control lines for the whole file, so
    several attributes in one would all be read under the last name.
    """
    lines = [
        f"attribute: {attribute}",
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
        lines.append(f"\t{spec}\t{number(residue.value):.6f}")
    return ("\n".join(lines) + "\n").encode("utf-8")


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

        # file name -> (attribute, what it holds, number to write)
        attributes = {
            f"{resolved.metric_key}.defattr": (
                ATTRIBUTE_NAME, "metric value, with its sign", lambda value: value
            )
        }
        colour_attribute = ATTRIBUTE_NAME
        if resolved.color_folded:
            colour_attribute = COLOR_ATTRIBUTE_NAME
            attributes[f"{resolved.metric_key}_color.defattr"] = (
                COLOR_ATTRIBUTE_NAME,
                f"value on the colour scale ({resolved.color_scale_label})",
                resolved.color_value,
            )
        if resolved.width_encodes_metric:
            attributes[f"{resolved.metric_key}_width.defattr"] = (
                WIDTH_ATTRIBUTE_NAME, "tube width, from |value|", resolved.width_for
            )

        commands: List[str] = [
            f"# palette: {palette.key}{' (reversed)' if resolved.reverse else ''} "
            "as explicit colour stops"
        ]

        # Colour: always by attribute, on the scale of the view.
        # `range` (not minColorValue/maxColorValue) is the documented keyword.
        colour = (
            f"color byattribute r:{colour_attribute} palette \"{chimerax_palette}\" "
            f"range {self._fmt(resolved.color_limits[0])},"
            f"{self._fmt(resolved.color_limits[1])} "
            f"noValueColor {resolved.no_data_color}"
        )
        # No `midColorValue`: the range is already symmetric for a signed
        # metric, and the keyword does not exist in older ChimeraX builds.
        commands.append(colour)

        # Width: only when the spec asks for it.
        # `worm` is an alias for `cartoon byattribute` (it expands to the same
        # command), and that command needs two attr:radius way points. The
        # attribute already is the width, so they map it to itself: `min` and
        # `max` would stretch it to the data instead.
        if resolved.width_encodes_metric:
            worm = (
                f"cartoon byattribute r:{WIDTH_ATTRIBUTE_NAME} "
                f"{MIN_WIDTH}:{MIN_WIDTH} {MAX_WIDTH}:{MAX_WIDTH}"
            )
            # Residues without a value have a radius of their own, which the
            # way points do not reach.
            if (
                resolved.width_floor > _NO_VALUE_RADIUS
                and resolved.spec.color.no_data_style == "thin_grey"
            ):
                worm += f" noValueRadius {round(resolved.width_floor, 3)}"
            commands.append(worm)
        else:
            commands.append("cartoon")
        # A key/legend for the attribute colours, so the figure is readable
        # without the original script.
        commands.append("key")

        context = {
            "provenance": "# " + "\n# ".join(resolved.provenance.splitlines()),
            "structure_file": resolved.structure_filename.split("/")[-1],
            "attributes": [
                {"file": name, "attribute": attribute, "meaning": meaning}
                for name, (attribute, meaning, _number) in attributes.items()
            ],
            "representation": "\n".join(commands),
            "camera": (
                chimerax_view_command(resolved.camera) if resolved.camera else None
            ),
        }

        cxc = _env.get_template("chimerax.cxc.j2").render(**context)

        files = {"view.cxc": cxc.encode("utf-8")}
        for name, (attribute, _meaning, number) in attributes.items():
            files[name] = _attribute_file(resolved, attribute, number)
        # The script opens the structure by name, so ship it alongside: a zip
        # that references a file it does not contain cannot be run.
        if resolved.structure_path:
            from pathlib import Path as _Path

            structure_name = resolved.structure_filename.split("/")[-1]
            files[structure_name] = _Path(resolved.structure_path).read_bytes()
        return files
