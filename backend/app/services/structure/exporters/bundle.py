"""ZIP bundle: everything needed to reproduce the figure elsewhere.

The scripts reference the structure by name, so the structure ships next to
them — that is the whole point of the bundle. The colour-bar legend is included
so the key travels with the image.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict

from .base import ScriptExporter
from .bfactor import BfactorExporter
from .chimerax import ChimeraXExporter
from .csv import CsvExporter
from .legend import build_legend_png
from .model import ResolvedExport, SCRIPT_FORMAT_VERSION
from .pymol import PyMOLExporter

README = """resoFlow structure export
=========================

Files
-----
{structure_name}
    The structure file the scripts load.

view.pml
    PyMOL script. Run it from this directory:  pymol view.pml
    (Its header says which atom properties hold the value and the width.)

view.cxc + {defattr_names}
    ChimeraX script and its attribute files. Run:  chimerax view.cxc
    (Its header says what each attribute holds.)

{metric_key}.csv
    The residue mapping: one row per probe with value, error, status, and both
    the auth and label residue numbers.

{bfactor_name}
    The structure with the metric written into the B-factor column (Q marks
    residues with a value), so it opens coloured in any viewer.

legend.png
    Colour bar for this view (transparent background).

Provenance
----------
{provenance}

Notes
-----
* Values are literal in the scripts: nothing is recomputed at run time.
* Relative paths assume you run the scripts from this directory.
"""


class BundleExporter(ScriptExporter):
    key = "bundle"
    label = "Bundle"

    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        files: Dict[str, bytes] = {}

        # Each sub-exporter owns its own filenames, so the bundle can never
        # drift from the single-format downloads.
        files.update(PyMOLExporter().build(resolved))
        files.update(ChimeraXExporter().build(resolved))
        files.update(CsvExporter().build(resolved))
        # The structure with values in B, ready to open anywhere.
        files.update(BfactorExporter().build(resolved))

        if resolved.structure_path:
            structure_name = resolved.structure_filename.split("/")[-1]
            files[structure_name] = Path(resolved.structure_path).read_bytes()

        files["legend.png"] = build_legend_png(resolved)
        bfactor_files = [name for name in files if "_bfactor." in name]
        files["README.txt"] = README.format(
            structure_name=resolved.structure_filename.split("/")[-1],
            bfactor_name=bfactor_files[0] if bfactor_files else "(not included)",
            defattr_names=", ".join(name for name in files if name.endswith(".defattr")),
            metric_key=resolved.metric_key,
            provenance=resolved.provenance,
        ).encode("utf-8")
        return files
