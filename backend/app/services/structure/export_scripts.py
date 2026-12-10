"""
Export script generators for Structure Viewer.

Generates PyMOL (.pml) and ChimeraX (.defattr + .cxc) scripts that reproduce
the in-app putty view exactly (same scale, range, palette, no-data styling).
"""

from __future__ import annotations

import math
import zipfile
import io
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from ...models import Analysis


# Viridis color stops (RGB 0-1) for custom PyMOL ramps
VIRIDIS_STOPS = [
    (0.0, (0.267004, 0.004874, 0.329415)),
    (0.1, (0.282800, 0.034441, 0.395087)),
    (0.2, (0.254682, 0.094578, 0.455263)),
    (0.3, (0.209293, 0.157945, 0.499901)),
    (0.4, (0.162882, 0.216166, 0.523622)),
    (0.5, (0.119307, 0.269703, 0.528922)),
    (0.6, (0.096489, 0.321101, 0.516167)),
    (0.7, (0.122390, 0.370962, 0.485606)),
    (0.8, (0.222674, 0.416837, 0.421326)),
    (0.9, (0.388240, 0.455870, 0.324658)),
    (1.0, (0.609932, 0.480962, 0.195812)),
]

# Palette definitions for different tools
PALETTES = {
    "viridis": {
        "pymol_name": "rw_viridis",
        "stops": VIRIDIS_STOPS,
        "chimerax": "viridis",
    },
    "plasma": {
        "pymol_name": "rw_plasma",
        "stops": [
            (0.0, (0.050383, 0.029803, 0.527975)),
            (1.0, (0.940015, 0.975158, 0.131326)),
        ],
        "chimerax": "plasma",
    },
    "cividis": {
        "pymol_name": "rw_cividis",
        "stops": [
            (0.0, (0.010651, 0.066769, 0.219704)),
            (1.0, (0.969225, 0.829004, 0.148136)),
        ],
        "chimerax": "cividis",
    },
    "inferno": {
        "pymol_name": "rw_inferno",
        "stops": [
            (0.0, (0.001462, 0.000466, 0.013866)),
            (1.0, (0.988386, 0.998257, 0.139847)),
        ],
        "chimerax": "inferno",
    },
    "magma": {
        "pymol_name": "rw_magma",
        "stops": [
            (0.0, (0.001079, 0.003789, 0.054488)),
            (1.0, (0.992708, 0.906157, 0.143936)),
        ],
        "chimerax": "magma",
    },
    "blue_white_red": {
        "pymol_name": "rw_bwr",
        "stops": [
            (0.0, (0.22, 0.33, 0.78)),
            (0.5, (1.0, 1.0, 1.0)),
            (1.0, (0.78, 0.22, 0.22)),
        ],
        "chimerax": "blue white red",
    },
    "red_white_blue": {
        "pymol_name": "rw_rwb",
        "stops": [
            (0.0, (0.78, 0.22, 0.22)),
            (0.5, (1.0, 1.0, 1.0)),
            (1.0, (0.22, 0.33, 0.78)),
        ],
        "chimerax": "red white blue",
    },
}


def normalize_value(
    value: float,
    scale: str,
    vmin: float,
    vmax: float,
    use_abs: bool = True
) -> float:
    """Normalize a value to [0, 1] based on scale."""
    if scale == "log":
        if use_abs:
            value = abs(value)
        if value <= 0:
            return 0.0
        value = math.log10(value)
        vmin = math.log10(max(vmin, 1e-10))
        vmax = math.log10(max(vmax, 1e-10))
    elif scale == "rank":
        # Rank normalization would need all values - simplified here
        pass
    
    if vmax <= vmin:
        return 0.5
    return max(0.0, min(1.0, (value - vmin) / (vmax - vmin)))


#: Palettes with a neutral midpoint (mirrors the frontend `PALETTES` flags).
DIVERGING_PALETTES = ("blue_white_red", "red_white_blue")


def _palette_diverges(palette: str) -> bool:
    return palette in DIVERGING_PALETTES


def reverse_stops(stops: List[Tuple[float, Tuple[float, float, float]]]):
    """Mirror a list of (position, rgb) stops."""
    return [(1.0 - pos, rgb) for pos, rgb in reversed(stops)]


def get_pymol_color_ramp(palette: str, diverging: bool = False, reverse: bool = False) -> str:
    """Generate PyMOL color ramp commands for a palette."""
    pal = PALETTES.get(palette, PALETTES["viridis"])
    name = pal["pymol_name"]
    stops = reverse_stops(pal["stops"]) if reverse else pal["stops"]
    
    lines = []
    for i, (pos, rgb) in enumerate(stops):
        color_name = f"{name}_{i}"
        lines.append(f'cmd.set_color("{color_name}", [{rgb[0]:.3f}, {rgb[1]:.3f}, {rgb[2]:.3f}])')
    
    # Build ramp_new command
    ramp_stops = ", ".join([f'({pos}, "{pal["pymol_name"]}_{i}")' for i, (pos, _) in enumerate(stops)])
    lines.append(f'cmd.ramp_new("{name}", "structure", [{ramp_stops}], "rgb")')
    
    return "\n".join(lines)


def _is_signed_presentation(
    transform: Optional[str],
    metric_key: str,
) -> bool:
    """Decide whether the exported view shows a signed (diverging) metric.

    Mirrors ``resolveTransform`` in ``frontend/src/lib/structureViewer.ts``:
    the caller's explicit choice wins, otherwise Δω metrics default to signed.
    """
    if transform in ("signed", "abs"):
        return transform == "signed"
    return metric_key.startswith("dw_")


def build_pymol_script(
    analysis: Analysis,
    step: str,
    metric_key: str,
    metric_label: str,
    metric_unit: str,
    structure_path: str,
    structure_filename: str,
    chain: str,
    offset: int,
    all_chains: bool,
    mapped_residues: List[Dict[str, Any]],
    match_report: Dict[str, Any],
    scale: str = "linear",
    range_mode: str = "auto",
    manual_min: Optional[float] = None,
    manual_max: Optional[float] = None,
    palette: str = "viridis",
    reverse: bool = False,
    no_data_style: str = "thin_grey",
    transform: Optional[str] = None,
    color_by_signed_value: bool = True,
    use_abs_for_thickness: bool = True,
) -> str:
    """Build PyMOL script (.pml) for the current view."""
    
    # Separate residues with and without data
    data_residues = [r for r in mapped_residues if r.get("has_data")]
    no_data_residues = [r for r in mapped_residues if not r.get("has_data")]
    
    # Determine value range
    values = [r["value"] for r in data_residues if r["value"] is not None]
    if not values:
        vmin, vmax = 0.0, 1.0
    else:
        if use_abs_for_thickness:
            abs_values = [abs(v) for v in values]
            vmin_abs, vmax_abs = min(abs_values), max(abs_values)
        else:
            vmin_abs, vmax_abs = min(values), max(values)
        
        if range_mode == "manual" and manual_min is not None and manual_max is not None:
            vmin, vmax = manual_min, manual_max
        else:
            vmin, vmax = vmin_abs, vmax_abs
    
    # For signed coloring (diverging palette)
    signed_vmin = min(values) if values else -vmax
    signed_vmax = max(values) if values else vmax
    
    # A signed presentation gets a range centred on zero, but the palette is
    # whatever the viewer chose: substituting a diverging ramp here would make
    # the export disagree with the app (and silently ignore most palettes).
    signed_presentation = _is_signed_presentation(transform, metric_key) and color_by_signed_value
    use_diverging = signed_presentation and _palette_diverges(palette)

    pal = PALETTES.get(palette, PALETTES["viridis"])
    if signed_presentation:
        color_range_min = -max(abs(signed_vmin), abs(signed_vmax))
        color_range_max = max(abs(signed_vmin), abs(signed_vmax))
    else:
        color_range_min = vmin
        color_range_max = vmax
    
    # Putty radius settings
    min_radius = 0.2
    max_radius = 1.5
    no_data_radius = min_radius * 0.1 if no_data_style == "thin_grey" else 0.0
    
    # Build data dict for script
    data_lines = []
    for r in data_residues:
        chain_id = r["chain"]
        resi = r["struct_res_num"]
        icode = r["struct_ins_code"]
        val = r["value"]
        
        # For B-factor: use absolute value for thickness, signed for color if diverging
        if scale == "log" and use_abs_for_thickness and val is not None and val != 0:
            bval = math.log10(abs(val))
        else:
            bval = val if val is not None else 0.0
        
        sel = f'/{chain_id}/{resi}/' + (f'{icode}/' if icode else '')
        data_lines.append(f'    ("{chain_id}", {resi}, "{icode}"): {bval},')
    
    no_data_lines = []
    for r in no_data_residues:
        chain_id = r["chain"]
        resi = r["struct_res_num"]
        icode = r["struct_ins_code"]
        sel = f'/{chain_id}/{resi}/' + (f'{icode}/' if icode else '')
        no_data_lines.append(f'    ("{chain_id}", {resi}, "{icode}"),')
    
    # Color ramp
    color_ramp = get_pymol_color_ramp(palette, diverging=use_diverging, reverse=reverse)
    
    # Spectrum palette name
    spectrum_palette = pal["pymol_name"]
    
    script = f'''# resoFlow Structure Export
# Analysis: {analysis.name} (UUID: {analysis.analysis_uuid})
# Step: {step}
# Metric: {metric_label} ({metric_key}) [{metric_unit}]
# Structure: {structure_filename} (chain {chain}, offset {offset})
# Scale: {scale}, values: {transform or "auto"} (colour range: {color_range_min:.3f} – {color_range_max:.3f})
# Palette: {palette}
# No-data style: {no_data_style}
# resoFlow version: 2026.12
# Date: {datetime.now(timezone.utc).isoformat()}

from pymol import cmd

# ---- Load structure ----
cmd.load("{structure_path}", "structure")
cmd.select("polymer", "polymer")
cmd.cartoon("auto", "polymer")

# ---- Prepare data ----
# Metric values per (chain, resi, icode)
data = {{
{chr(10).join(data_lines)}
}}

# Residues without data (for greying out)
no_data = [
{chr(10).join(no_data_lines)}
]

# ---- Write B-factors and Q column ----
for chain, resi, icode in data:
    val = data[(chain, resi, icode)]
    sel = f"/{{chain}}/{{resi}}/" + (f"{{icode}}/" if icode else "")
    cmd.alter(sel, f"b={{val}}")
    cmd.alter(sel, "q=1.0")

for chain, resi, icode in no_data:
    sel = f"/{{chain}}/{{resi}}/" + (f"{{icode}}/" if icode else "")
    cmd.alter(sel, "b=0.0")
    cmd.alter(sel, "q=0.0")

# ---- Putty settings ----
cmd.set("cartoon_putty", "on")
cmd.set("cartoon_putty_transform", 0)  # 0 = linear
cmd.set("cartoon_putty_scale_min", {min_radius})
cmd.set("cartoon_putty_scale_max", {max_radius})
cmd.set("cartoon_putty_range", 0)  # 0 = auto from data

# ---- Colour by B-factor ----
{color_ramp}
cmd.spectrum("b", "{spectrum_palette}", "polymer and q>0", minimum={color_range_min:.3f}, maximum={color_range_max:.3f})

# ---- No-data styling -'''
    
    if no_data_style == "thin_grey":
        script += f'''
cmd.color("grey70", "polymer and q=0")
cmd.set("cartoon_putty_radius", {no_data_radius}, "polymer and q=0")'''
    else:  # hidden
        script += '''
cmd.hide("cartoon", "polymer and q=0")'''
    
    script += '''

# ---- View ----
cmd.orient("polymer")
cmd.bg_color("white")
'''
    
    return script


def build_chimerax_files(
    analysis: Analysis,
    step: str,
    metric_key: str,
    metric_label: str,
    metric_unit: str,
    structure_path: str,
    structure_filename: str,
    chain: str,
    offset: int,
    all_chains: bool,
    mapped_residues: List[Dict[str, Any]],
    match_report: Dict[str, Any],
    scale: str = "linear",
    range_mode: str = "auto",
    manual_min: Optional[float] = None,
    manual_max: Optional[float] = None,
    palette: str = "viridis",
    reverse: bool = False,
    no_data_style: str = "thin_grey",
    transform: Optional[str] = None,
    color_by_signed_value: bool = True,
    use_abs_for_thickness: bool = True,
) -> Tuple[str, str]:
    """Build ChimeraX .defattr and .cxc files. Returns (defattr_content, cxc_content)."""
    
    data_residues = [r for r in mapped_residues if r.get("has_data")]
    no_data_residues = [r for r in mapped_residues if not r.get("has_data")]
    
    values = [r["value"] for r in data_residues if r["value"] is not None]
    if not values:
        vmin, vmax = 0.0, 1.0
    else:
        if use_abs_for_thickness:
            abs_values = [abs(v) for v in values]
            vmin_abs, vmax_abs = min(abs_values), max(abs_values)
        else:
            vmin_abs, vmax_abs = min(values), max(values)
        
        if range_mode == "manual" and manual_min is not None and manual_max is not None:
            vmin, vmax = manual_min, manual_max
        else:
            vmin, vmax = vmin_abs, vmax_abs
    
    signed_vmin = min(values) if values else -vmax
    signed_vmax = max(values) if values else vmax
    
    signed_presentation = _is_signed_presentation(transform, metric_key) and color_by_signed_value
    use_diverging = signed_presentation and _palette_diverges(palette)

    pal = PALETTES.get(palette, PALETTES["viridis"])
    if signed_presentation:
        color_min = -max(abs(signed_vmin), abs(signed_vmax))
        color_max = max(abs(signed_vmin), abs(signed_vmax))
    else:
        color_min = vmin
        color_max = vmax
    
    min_radius = 0.2
    max_radius = 1.5
    no_data_radius = min_radius * 0.1 if no_data_style == "thin_grey" else 0.0
    
    # Build .defattr content
    defattr_lines = [
        "attribute: resoFlow_metric",
        "recipient: residues",
        "match mode: 1-to-1",
    ]
    
    for r in data_residues:
        chain_id = r["chain"]
        resi = r["struct_res_num"]
        icode = r["struct_ins_code"]
        val = r["value"]
        
        # For attribute: use signed value for diverging, abs for sequential
        if use_diverging:
            attr_val = val
        elif use_abs_for_thickness:
            attr_val = abs(val) if val is not None else 0
        else:
            attr_val = val
        
        spec = f"/{chain_id}:{resi}"
        if icode:
            spec += f".{icode}"
        defattr_lines.append(f"{spec}  {attr_val:.6f}")
    
    # No-data residues get no attribute entry (will use noValueRadius/Color)
    
    defattr_content = "\n".join(defattr_lines)
    
    # Build .cxc content
    chimerax_palette = pal["chimerax"]
    if reverse:
        # ChimeraX only accepts named palettes here, so only the diverging pair
        # can be mirrored by name. Sequential reversal needs explicit stops,
        # which the Phase 3 exporter rework provides; the header notes it.
        chimerax_palette = {
            "blue white red": "red white blue",
            "red white blue": "blue white red",
        }.get(chimerax_palette, chimerax_palette)
    palette_direction_note = (
        "\n# Palette direction: reversed (this script does not reverse sequential palettes)"
        if reverse and not use_diverging
        else ""
    )
    
    cxc_content = f'''# resoFlow ChimeraX Export
# Analysis: {analysis.name} (UUID: {analysis.analysis_uuid})
# Step: {step}
# Metric: {metric_label} ({metric_key}) [{metric_unit}]
# Structure: {structure_filename} (chain {chain}, offset {offset})
# Scale: {scale}, values: {transform or "auto"} (colour range: {color_min:.3f} – {color_max:.3f})
# Palette: {chimerax_palette}{palette_direction_note}
# No-data style: {no_data_style}
# resoFlow version: 2026.12
# Date: {datetime.now(timezone.utc).isoformat()}

open "{structure_path}"
defattr "resoflow_metric.defattr"
'''
    
    if use_diverging:
        cxc_content += f'''worm #1 radius resoFlow_metric \\
    minRadius {min_radius} maxRadius {max_radius} \\
    colorByAttribute resoFlow_metric palette "{chimerax_palette}" \\
    minColorValue {color_min:.3f} maxColorValue {color_max:.3f} midColorValue 0 \\
    noValueRadius {no_data_radius} noValueColor grey
'''
    else:
        cxc_content += f'''worm #1 radius resoFlow_metric \\
    minRadius {min_radius} maxRadius {max_radius} \\
    colorByAttribute resoFlow_metric palette {chimerax_palette} \\
    minColorValue {color_min:.3f} maxColorValue {color_max:.3f} \\
    noValueRadius {no_data_radius} noValueColor grey
'''
    
    return defattr_content, cxc_content


def build_csv_export(
    mapped_residues: List[Dict[str, Any]],
    analysis: Analysis,
    step: str,
    metric_key: str,
    metric_label: str,
    metric_unit: str,
) -> str:
    """Build CSV mapping export."""
    import csv
    import io
    
    output = io.StringIO()
    writer = csv.writer(output)
    
    writer.writerow([
        "nmr_key", "nmr_res_num", "nmr_symbol", "chain",
        "struct_res_num", "struct_ins_code", "struct_res_name",
        "nmr_res_name", "value", "error", "has_data", "scope", "probe",
        "analysis_name", "analysis_uuid", "step", "metric_key", "metric_label", "metric_unit"
    ])
    
    for r in mapped_residues:
        writer.writerow([
            r.get("nmr_key", ""),
            r.get("nmr_res_num", ""),
            r.get("nmr_symbol", "") or "",
            r.get("chain", ""),
            r.get("struct_res_num", ""),
            r.get("struct_ins_code", "") or "",
            r.get("struct_res_name", ""),
            r.get("nmr_res_name", "") or "",
            r.get("value", "") if r.get("value") is not None else "",
            r.get("error", "") if r.get("error") is not None else "",
            r.get("has_data", False),
            r.get("scope", ""),
            r.get("probe", ""),
            analysis.name,
            analysis.analysis_uuid,
            step,
            metric_key,
            metric_label,
            metric_unit,
        ])
    
    return output.getvalue()


def build_chimerax_zip(
    defattr_content: str,
    cxc_content: str,
) -> bytes:
    """Package .defattr and .cxc into a ZIP file."""
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("resoflow_metric.defattr", defattr_content)
        zf.writestr("resoflow_view.cxc", cxc_content)
    return zip_buffer.getvalue()