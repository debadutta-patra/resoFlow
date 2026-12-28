"""Correlations of the fitted parameters that ChemEx 2026.9 records from the covariance of a fit."""

from __future__ import annotations

import json
import logging
import math
import re
from pathlib import Path
from typing import Any, Mapping, Optional

logger = logging.getLogger(__name__)

#: Order of the conditions in the ids of ChemEx.
_ID_CONDITIONS = ("T", "B0", "[P]", "[L]", "D2O")

#: A matrix of correlations; None where ChemEx could not work one out.
Matrix = list[list[Optional[float]]]


def _number(value: Any) -> Optional[float]:
    """A number of an evidence file, which has them as {"binary64": "0x1.8p-1"}."""
    try:
        number = float.fromhex(value["binary64"]) if isinstance(value, dict) else float(value)
    except (KeyError, TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def read_covariance_correlations(step_dir: Path) -> Optional[tuple[list[str], Matrix]]:
    """The ids of the fitted parameters of a step and their correlations, or None if there are none.

    Older ChemEx versions and fits without a usable covariance record none.
    """
    path = step_dir / "Statistics" / "Covariance" / "evidence.json"
    if not path.is_file():
        return None
    try:
        recorded = json.loads(path.read_text(encoding="utf-8")).get("correlations") or {}
        ids = [str(i) for i in recorded.get("output_ids") or []]
        matrix = [
            [_number(cell.get("value")) if cell.get("outcome") == "AVAILABLE" else None for cell in row]
            for row in recorded.get("entries") or []
        ]
    except (OSError, ValueError, AttributeError, TypeError) as exc:
        logger.warning("Cannot read the correlations in %s: %s", path, exc)
        return None
    if not ids or len(matrix) != len(ids) or any(len(row) != len(ids) for row in matrix):
        return None
    return ids, matrix


def parameter_id(name: str, residue: str = "") -> str:
    """The id that ChemEx makes of a name: ("R2_A, B0->500.0MHZ", "15N") -> "__R2_A_15N_500_0MHZ".

    An id cannot be turned back into a name, since "-", "+" and "." all became "_".
    """
    base, *qualifiers = (part.strip() for part in name.split(","))
    given = dict(q.upper().split("->", 1) for q in qualifiers if "->" in q)
    conditions = "_".join(given[c] for c in _ID_CONDITIONS if c in given)
    return "__" + re.sub(r"[-+.]", "_", "_".join((base, residue, conditions)).strip("_").upper())


def full_name(name: str, residue: str = "") -> str:
    """("R2_A, B0->500.0MHZ", "15N") -> "R2_A, NUC->15N, B0->500.0MHZ"."""
    base, *qualifiers = (part.strip() for part in name.split(","))
    return ", ".join([base, *([f"NUC->{residue}"] if residue else []), *qualifiers])


def fitted_correlations(step_dir: Path, fitted: Mapping[str, Mapping[str, Any]]) -> Optional[dict[str, Any]]:
    """{"names": [...], "matrix": [[...]]} for the parameters in ``fitted`` (section -> key), or None.

    A parameter whose correlations are all unavailable is left out.
    """
    recorded = read_covariance_correlations(step_dir)
    if recorded is None:
        return None
    ids, matrix = recorded
    names: dict[str, str] = {}
    for section, entries in fitted.items():
        for key in entries:
            parts = (key, "") if section.strip().upper() == "GLOBAL" else (section, key)
            names[parameter_id(*parts)] = full_name(*parts)
    kept = [i for i, id_ in enumerate(ids) if id_ in names]
    kept = [i for i in kept if any(matrix[i][j] is not None for j in kept if j != i)]
    if len(kept) < 2:
        return None
    return {"names": [names[ids[i]] for i in kept], "matrix": [[matrix[i][j] for j in kept] for i in kept]}
