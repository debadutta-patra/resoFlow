"""Structure-view exporters.

``resolve_export_payload`` flattens a ViewSpec + project into explicit
per-residue rows; ``EXPORTERS`` maps an API key to the exporter that renders
them. Routers should not build scripts themselves.
"""

from __future__ import annotations

from typing import Dict

from .base import ScriptExporter
from .bfactor import BfactorExporter
from .bundle import BundleExporter
from .chimerax import ChimeraXExporter
from .csv import CsvExporter
from .model import ResolvedExport, ResolvedResidue
from .payload import resolve_export_payload
from .pymol import PyMOLExporter

EXPORTERS: Dict[str, ScriptExporter] = {
    PyMOLExporter.key: PyMOLExporter(),
    ChimeraXExporter.key: ChimeraXExporter(),
    CsvExporter.key: CsvExporter(),
    BundleExporter.key: BundleExporter(),
    BfactorExporter.key: BfactorExporter(),
}


def get_exporter(key: str) -> ScriptExporter:
    try:
        return EXPORTERS[key]
    except KeyError:
        raise ValueError(f"Unknown exporter: {key}")


__all__ = [
    "EXPORTERS",
    "BfactorExporter",
    "BundleExporter",
    "ChimeraXExporter",
    "CsvExporter",
    "PyMOLExporter",
    "ResolvedExport",
    "ResolvedResidue",
    "ScriptExporter",
    "get_exporter",
    "resolve_export_payload",
]
