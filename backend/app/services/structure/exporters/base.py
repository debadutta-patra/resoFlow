"""Base class for the structure-view exporters.

An exporter turns a :class:`ResolvedExport` into one or more files
``{filename: bytes}``. Everything it needs is already resolved, so an exporter
is pure, testable against golden files and independent of FastAPI.
"""

from __future__ import annotations

import abc
from typing import Dict

from .model import ResolvedExport


class ScriptExporter(abc.ABC):
    """Common interface for the PyMOL / ChimeraX / CSV exporters."""

    #: Short identifier used by the API route and the tests.
    key: str = ""
    #: Human label for error messages.
    label: str = ""

    @abc.abstractmethod
    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        """Return the files this exporter produces, keyed by filename."""

    # --- helpers shared by the subclasses -------------------------------------

    @staticmethod
    def _fmt(value: float) -> str:
        """Fixed precision without exponent noise (goldens compare textually)."""
        return f"{value:.6f}"

    @staticmethod
    def _sel_chain_res(chain: str, res_num: int) -> str:
        """PyMOL/ChimeraX chain+residue selector, e.g. ``/A/14`` or ``/A:14``."""
        chain = (chain or "").strip()
        return f"/{chain}/{res_num}" if chain else f"/{res_num}"
