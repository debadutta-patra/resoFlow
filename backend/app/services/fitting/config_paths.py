"""Keep the file references of a ChemEx config inside the analysis that owns it.

A saved config names files in four places: each experiment's ``path``/``filename``,
``experiments_dir``/``data_dir``, ``data_files``, and the ``[data]`` section of the experiment
TOML itself. The browser sends the config back on every save, so none of them can be trusted:
the first two are always re-derived from the run directory, the others are checked.
"""

from __future__ import annotations

import logging
import os
import tomllib
from pathlib import Path
from typing import Any, Iterator, Optional, Union

from ...features import is_multi_user_path_scoping
from ..path_auth import (
    PathAccessDeniedError,
    assert_tree_confined,
    is_sensitive_path,
    open_beneath,
    validate_clean_child_name,
)
from ..path_utils import resolve_existing_path

logger = logging.getLogger(__name__)

EXPERIMENT_LIST_KEYS = ("generatedExperiments", "experiments")


def project_root_of(run_dir: Union[Path, str]) -> Path:
    """The project directory of ``<project>/<type>_fitting/<uuid>``; else the run directory."""
    run = Path(run_dir).resolve()
    return run.parent.parent if run.parent.name.endswith("_fitting") else run


def experiment_filename(entry: Any, index: int) -> str:
    """A bare ``*.toml`` name for an experiment entry, dropping any directory part."""
    raw = ""
    if isinstance(entry, dict):
        raw = str(entry.get("filename") or entry.get("path") or "")
    name = os.path.basename(raw.replace("\\", "/").replace("\0", "")).strip()
    if name in ("", ".", ".."):
        name = f"exp_{index}.toml"
    return name if name.endswith(".toml") else f"{name}.toml"


def output_component(name: Any) -> str:
    """A residue name used as an output folder; rejects anything but one path component."""
    return validate_clean_child_name(str(name))


def data_file_allowed(path: Any, run_dir: Union[Path, str]) -> bool:
    if not isinstance(path, str) or not path.strip() or "\0" in path:
        return False
    resolved = Path(resolve_existing_path(path, str(run_dir)) or path).resolve()
    if is_sensitive_path(str(resolved)):
        return False
    return not is_multi_user_path_scoping() or resolved.is_relative_to(project_root_of(run_dir))


def confine_config_paths(cfg: dict, run_dir: Union[Path, str]) -> dict:
    """Return ``cfg`` with every file reference confined to ``run_dir`` (or its project)."""
    out = dict(cfg)
    exp_dir = os.path.join(str(run_dir), "experiments")
    for key in EXPERIMENT_LIST_KEYS:
        entries = out.get(key)
        if not isinstance(entries, list):
            continue
        confined = []
        for i, entry in enumerate(entries):
            if isinstance(entry, dict):
                name = experiment_filename(entry, i)
                entry = {**entry, "filename": name, "path": os.path.join(exp_dir, name)}
            confined.append(entry)
        out[key] = confined
    if "experiments_dir" in out:
        out["experiments_dir"] = exp_dir
    if "data_dir" in out:
        out["data_dir"] = os.path.join(str(run_dir), "data")
    if "data_files" in out:
        files = out["data_files"] if isinstance(out["data_files"], dict) else {}
        out["data_files"] = {k: v for k, v in files.items() if data_file_allowed(v, run_dir)}
        dropped = len(files) - len(out["data_files"])
        if dropped:
            logger.warning("Dropped %d data file(s) outside the project of %s", dropped, run_dir)
    return out


def read_experiment_toml(entry: dict, run_dir: Union[Path, str], index: int = 0) -> str:
    """TOML text of an experiment: inline, else its file in the run's experiment folders."""
    text = entry.get("toml_content") or ""
    if text:
        return str(text)
    name = experiment_filename(entry, index)
    for folder in ("experiments", "Experiments"):
        path = os.path.join(str(run_dir), folder, name)
        if os.path.isfile(path):
            with open_beneath(project_root_of(run_dir), path, "r", encoding="utf-8") as f:
                return f.read()
    return ""


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)


def _values(table: Any, key: str) -> list[Any]:
    """Values of ``key`` ignoring case, as ChemEx reads its keys."""
    return [v for k, v in table.items() if k.lower() == key] if isinstance(table, dict) else []


def _climbs_out(relative: str) -> bool:
    """Whether a path relative to ``experiments/`` leaves the run directory."""
    parts = [p for p in relative.split("/") if p not in ("", ".")]
    if parts and parts[0] == "..":
        parts = parts[1:]
    return ".." in parts


def check_experiment_toml(text: str, run_dir: Union[Path, str]) -> None:
    """Refuse an experiment whose ``[data]`` section reads outside the project (multi-user)."""
    if not text or not is_multi_user_path_scoping():
        return
    try:
        doc = tomllib.loads(text)
    except tomllib.TOMLDecodeError:
        return  # ChemEx uses the same parser and reports the syntax error itself.
    root = project_root_of(run_dir)
    base = Path(run_dir) / "Experiments"
    for data in _values(doc, "data"):
        folders = [p for v in _values(data, "path") for p in _strings(v)] or ["."]
        files = [f for prof in _values(data, "profiles") if isinstance(prof, dict)
                 for v in prof.values() for f in _strings(v)] or ["."]
        for folder in folders:
            for name in files:
                target = os.path.join(folder, name)
                escapes = not os.path.isabs(target) and _climbs_out(target)
                if escapes or not (base / target).resolve().is_relative_to(root):
                    raise PathAccessDeniedError(internal_reason="experiment_data_outside_project")


def check_run_inputs(run_dir: Union[Path, str], *, root: Optional[Path] = None) -> None:
    """Refuse a run folder holding symlinks that lead outside its project (multi-user)."""
    if is_multi_user_path_scoping() and os.path.isdir(run_dir):
        assert_tree_confined(run_dir, root or project_root_of(run_dir))


