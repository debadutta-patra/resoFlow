"""Start a new ChemEx analysis (CEST, CPMG or EXCHANGE) from the final state of a finished one.

The new run folder is complete in itself: experiment, data and method files are copied, and
every path that names the source run is moved to the new folder. Its starting values are those
of the source's ``restart.toml``. They are written to the saved config too, because the page
shows the config, and a run writes ``Parameters/`` from it.
"""

from __future__ import annotations

import json
import logging
import math
import re
import shutil
import tomllib
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from sqlalchemy.orm import Session

from ... import models
from ..path_auth import PathCapability, copy_beneath, open_beneath
from .config_normalizer import merge_chemex_config, normalize_chemex_config
from .config_paths import confine_config_paths, project_root_of
from .run_backup import RECORD_KEYS
from .run_dirs import chemex_config_path, chemex_run_dir, read_config_file, write_config_file

logger = logging.getLogger(__name__)

# Generate writes the lower-case folders and a run the others; experiment files name either.
INPUT_FOLDERS = ("Experiments", "experiments", "Data", "data", "Methods")
EXPERIMENT_FOLDERS = ("Experiments", "experiments")

# What analysis.parameters says about the queued task, which the new analysis does not have.
TASK_KEYS = ("task_id", "queued_at")


class ContinueRunError(Exception):
    """The run cannot be continued. The message is meant for the user."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def continue_run(db: Session, source: models.Analysis, name: Optional[str] = None) -> models.Analysis:
    """Create an analysis that starts from the restart parameters of ``source``.

    The analysis is only added once its folder is complete; a failure leaves neither behind.
    """
    source_dir = Path(chemex_run_dir(source))
    restart = _restart_file(source_dir)
    config = read_config_file(source.project, chemex_config_path(source))

    new = models.Analysis(
        analysis_uuid=str(uuid.uuid4()),
        name=name or f"{source.name} (continued)",
        analysis_type=source.analysis_type,
        project=source.project,
        status="NOT_STARTED",
        use_height=source.use_height,
    )
    # Pass the caller's rights on: the new analysis has none bound to it yet.
    auth_ctx = getattr(source, "_path_auth_ctx", None)
    new_dir = Path(chemex_run_dir(new, auth_ctx=auth_ctx, capability=PathCapability.WRITE))
    new.parameters = _moved_parameters(source.parameters, source.analysis_uuid, new_dir)

    try:
        new_dir.mkdir(parents=True)
        _copy_inputs(source_dir, new_dir, source.analysis_uuid)
        restart_toml = _copy_restart(restart, new_dir)
        write_config_file(
            source.project, chemex_config_path(new), _continued_config(config, source, restart_toml, new_dir)
        )
        new.spectra = list(source.spectra)
        db.add(new)
        db.commit()
    except BaseException as exc:
        db.rollback()
        shutil.rmtree(new_dir, ignore_errors=True)
        if isinstance(exc, OSError):
            logger.exception("Could not copy the files of analysis %s", source.analysis_uuid)
            raise ContinueRunError(
                "The files of this run could not be copied, so no new analysis was made. "
                "Check that the project folder is writable and has free space.",
                status_code=500,
            ) from exc
        raise
    db.refresh(new)
    return new


def _restart_file(source_dir: Path) -> Path:
    for folder in (source_dir, source_dir / "Output"):
        path = folder / "run_info" / "restart.toml"
        if path.is_file():
            return path
    raise ContinueRunError(
        "This run has no restart.toml to continue from. It must have completed or saved a checkpoint."
    )


def _copy_inputs(source_dir: Path, new_dir: Path, source_uuid: str) -> None:
    root = project_root_of(new_dir)
    for name in INPUT_FOLDERS:
        folder = source_dir / name
        if not folder.is_dir():
            continue
        (new_dir / name).mkdir(exist_ok=True)
        for item in folder.iterdir():
            if item.is_symlink() and not item.exists():
                continue  # Data/ may hold links to data files of an earlier setup; a run removes them
            copy_beneath(root, item, new_dir / name / item.name)
    for name in EXPERIMENT_FOLDERS:
        for path in sorted((new_dir / name).glob("*.toml")):
            with open_beneath(root, path, "r", encoding="utf-8") as f:
                text = f.read()
            moved = _moved(text, source_uuid, new_dir)
            if moved != text:
                with open_beneath(root, path, "w", encoding="utf-8") as f:
                    f.write(moved)


def _copy_restart(restart: Path, new_dir: Path) -> str:
    """Make ``restart.toml`` the parameter file of the new run and return its text."""
    root = project_root_of(new_dir)
    target = new_dir / "Parameters" / "parameters.toml"
    target.parent.mkdir(exist_ok=True)
    copy_beneath(root, restart, target)
    with open_beneath(root, target, "r", encoding="utf-8") as f:
        return f.read()


def _moved(value: Any, source_uuid: str, new_dir: Path) -> Any:
    """``value`` with every path into the run folder of the source leading into ``new_dir``.

    Recognised by the UUID in the path, not by its beginning: the same folder has different
    names on the host and in a container, and a project may have been moved since. In the text
    of an experiment file, a quoted path becomes relative to the experiment folder.
    """
    if isinstance(value, dict):
        return {key: _moved(item, source_uuid, new_dir) for key, item in value.items()}
    if isinstance(value, list):
        return [_moved(item, source_uuid, new_dir) for item in value]
    if not isinstance(value, str) or source_uuid not in value:
        return value
    folder = re.escape(source_uuid)
    if "\n" in value:
        return re.sub(rf"""(["'])[^"'\n]*[/\\]{folder}(?=[/\\"'])""", r"\1..", value)
    inside = re.fullmatch(rf".*[/\\]{folder}(?:[/\\]+(.*))?", value)
    if inside is None:
        return value
    return str(new_dir / (inside[1] or "").replace("\\", "/"))


def _moved_parameters(raw: Optional[str], source_uuid: str, new_dir: Path) -> Optional[str]:
    """``analysis.parameters`` for the new analysis."""
    try:
        parameters = json.loads(raw) if raw else None
    except ValueError:
        parameters = None
    if not isinstance(parameters, dict):
        return None
    kept = {key: value for key, value in parameters.items() if key not in TASK_KEYS}
    return json.dumps(_moved(kept, source_uuid, new_dir))


def _continued_config(config: dict, source: models.Analysis, restart_toml: str, new_dir: Path) -> dict:
    normalized = normalize_chemex_config(config)
    old = normalized.get("parameter_config")
    excluded = (old.get("excludedResidues") if isinstance(old, dict) else None) or normalized.get("excluded_residues")
    moved = _moved(normalized, source.analysis_uuid, new_dir)
    for key in RECORD_KEYS:  # the new analysis has not run yet
        moved.pop(key, None)
    return confine_config_paths(
        merge_chemex_config(
            moved,
            {
                "parameter_toml": restart_toml,
                "parameter_config": _parameter_config(restart_toml, source, excluded),
            },
        ),
        new_dir,
    )


def _parameter_config(restart_toml: str, source: models.Analysis, excluded: Any) -> dict:
    """The restart parameters as the Parameters page keeps them (``ParameterConfig``).

    The page shows this and writes the parameter file from it. Its units are those of ChemEx.
    """
    try:
        tables = tomllib.loads(restart_toml)
    except tomllib.TOMLDecodeError as exc:
        raise ContinueRunError("The restart.toml of this run is damaged and cannot be read.") from exc
    global_values: dict[str, dict] = {}
    residues: dict[str, dict] = {}
    for section, entries in tables.items():
        if not isinstance(entries, dict):
            continue
        for key, raw in entries.items():
            value = _parameter_value(raw)
            if value is None:
                continue
            if section.strip().upper() == "GLOBAL":
                global_values[key.lower()] = value
            else:
                residues.setdefault(key, {})[section.strip().lower()] = value
    out: dict[str, Any] = {
        "globals": global_values,
        "residues": residues,
        "inheritedFrom": {
            "sourceRunId": source.analysis_uuid,
            "sourceRunLabel": source.name,
            "at": datetime.now(timezone.utc).isoformat(),
        },
    }
    if isinstance(excluded, list) and excluded:
        out["excludedResidues"] = excluded
    return out


def _parameter_value(raw: Any) -> Optional[dict]:
    """A ChemEx value, ``x`` or ``[x, lower, upper, brute_step]``; an infinite bound is no bound."""
    numbers = raw if isinstance(raw, list) else [raw]
    if not numbers or any(isinstance(n, bool) or not isinstance(n, (int, float)) for n in numbers):
        return None
    if not math.isfinite(numbers[0]):
        return None
    out: dict[str, Any] = {"value": numbers[0], "source": {"kind": "imported"}}
    for key, number in zip(("lower", "upper", "bruteStep"), numbers[1:]):
        if math.isfinite(number):
            out[key] = number
    return out
