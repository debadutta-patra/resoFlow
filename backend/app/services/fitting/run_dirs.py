"""Locate the on-disk run directory and saved config of any ChemEx analysis.

CEST, CPMG and EXCHANGE analyses all run ChemEx and expose the same Parameters/Methods
model, but historically live in different folders with different config filenames.
Callers that work across experiment types (parameter inheritance, compatibility
checks, reporting) resolve paths here instead of hard-coding ``cest_fitting``.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any, Callable, Optional

from ..path_auth import (
    PathAuthContext,
    PathCapability,
    assert_tree_confined,
    authorize_path,
    open_project_file,
    replace_project_file,
)
from ..path_utils import to_container_path
from .config_normalizer import normalize_chemex_config
from .config_paths import confine_config_paths

logger = logging.getLogger(__name__)

CHEMEX_ANALYSIS_TYPES = frozenset({"CEST", "15N-CEST", "CPMG", "EXCHANGE"})

_SUBDIR_BY_TYPE = {
    "CEST": "cest_fitting",
    "15N-CEST": "cest_fitting",
    "CPMG": "cpmg_fitting",
    "EXCHANGE": "exchange_fitting",
}

_CONFIG_FILENAMES_BY_TYPE = {
    "CPMG": ("cpmg_config.json", "config.json"),
    "EXCHANGE": ("config.json", "exchange_config.json"),
}


def is_chemex_analysis_type(analysis_type: Optional[str]) -> bool:
    return (analysis_type or "").upper() in CHEMEX_ANALYSIS_TYPES


def chemex_run_dir(
    analysis,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
    capability: PathCapability = PathCapability.READ,
) -> str:
    """Return the run directory for a CEST / CPMG / EXCHANGE analysis (not created)."""
    a_type = (analysis.analysis_type or "CEST").upper()
    subdir = _SUBDIR_BY_TYPE.get(a_type, "cest_fitting")
    project_dir = analysis.project.local_directory_path
    if a_type == "EXCHANGE":
        # Mirrors routers/exchange._get_exchange_run_dir
        project_dir = to_container_path(project_dir) or project_dir
    run_dir = os.path.join(project_dir, subdir, analysis.analysis_uuid)
    ctx = auth_ctx or getattr(analysis, "_path_auth_ctx", None) or getattr(analysis.project, "_path_auth_ctx", None)
    if ctx is not None:
        run_dir = authorize_path(ctx, run_dir, capability).str_path
        if ctx.is_multi_user and os.path.isdir(run_dir):
            assert_tree_confined(run_dir, authorize_path(ctx, project_dir, capability).canonical_path)
    return run_dir


def chemex_config_path(analysis) -> str:
    """Return the path of the saved config file (first existing candidate, else default)."""
    run_dir = chemex_run_dir(analysis)
    names = _CONFIG_FILENAMES_BY_TYPE.get((analysis.analysis_type or "").upper(), ("config.json",))
    for name in names:
        candidate = os.path.join(run_dir, name)
        if os.path.exists(candidate):
            return candidate
    return os.path.join(run_dir, names[0])


class ConfigDamagedError(Exception):
    """A saved config exists but cannot be read. Treating it as empty would let the next save erase it."""

    status_code = 409

    def __init__(self, path: "os.PathLike[str] | str"):
        location = "/".join(Path(path).parts[-3:])  # <type>_fitting/<uuid>/<file>
        super().__init__(
            "The saved configuration of this analysis is damaged and cannot be read. It was left as it is: "
            f"{location} in the project folder. Restore this file from a backup, "
            "or move it elsewhere to start with an empty configuration."
        )


def read_config_file(project, path: str) -> dict:
    """The config saved at ``path`` as it is on disk; ``{}`` only if there is none.

    Raises :class:`ConfigDamagedError` if the file is there but is not a readable JSON object.
    """
    if not os.path.exists(path):
        return {}
    try:
        with open_project_file(project, path, "r", encoding="utf-8") as f:
            config = json.load(f)
    except (OSError, ValueError) as exc:  # ValueError: bad JSON or bad UTF-8
        logger.error("Unreadable analysis config %s: %s", path, exc)
        raise ConfigDamagedError(path) from exc
    if not isinstance(config, dict):
        logger.error("Analysis config %s is not a JSON object", path)
        raise ConfigDamagedError(path)
    return config


def write_config_file(project, path: str, config: dict, *, default: Optional[Callable[[Any], Any]] = None) -> None:
    """Save a config whole or not at all; a failure leaves the previous file untouched."""
    replace_project_file(project, path, json.dumps(config, indent=2, default=default))


def load_chemex_config(analysis) -> dict:
    """Load and normalize the saved config of an analysis; ``{}`` if missing/unreadable."""
    path = chemex_config_path(analysis)
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r") as f:
            return confine_config_paths(normalize_chemex_config(json.load(f)), os.path.dirname(path))
    except Exception:
        return {}


def last_run_input_text(run_dir: "os.PathLike[str] | str", kind: str) -> str | None:
    """Text of the ``kind`` input files (``methods``, ``parameters``, …) ChemEx archived for the
    last run under ``Output/run_info/inputs/<kind>``; falls back to individual-fit residue
    folders (``Output/<residue>/run_info``). Several files are joined with a newline."""
    output = Path(run_dir) / "Output"
    candidates = [output / "run_info" / "inputs" / kind]
    if output.is_dir():
        candidates += sorted(d / "run_info" / "inputs" / kind for d in output.iterdir() if d.is_dir())
    for folder in candidates:
        files = sorted(folder.glob("*.toml")) if folder.is_dir() else []
        if files:
            return "\n".join(f.read_text(encoding="utf-8") for f in files)
    return None
