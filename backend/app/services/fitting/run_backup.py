"""The previous run of a ChemEx analysis: kept when a new run starts, swapped back on request.

An analysis has one run and at most one kept run. Everything that belongs to a run moves
together, so that results, log and run record are never those of two different runs.
"""

from __future__ import annotations

import json
import logging
import os
import shutil

from ..path_auth import open_project_file, replace_project_file
from ..results_bundle.fingerprint import invalidate_fingerprint_cache
from .run_dirs import read_config_file, write_config_file

logger = logging.getLogger(__name__)

# What the page compares its settings with, for "Config changed since last run".
RECORD_KEYS = ("last_run_hash", "last_run_timestamp")
RECORD_BACKUP = "last_run_bak.json"

_PARTS = (
    ("Output", "Output_bak"),
    ("results", "results_bak"),
    ("results.json", "results_bak.json"),
    ("chemex.log", "chemex_bak.log"),
)


class NoPreviousRunError(Exception):
    """The analysis has no kept run."""


def _record_of(config: dict) -> dict:
    return {key: config.get(key) or "" for key in RECORD_KEYS}


def _remove(path: str) -> None:
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.remove(path)


def has_files(folder: str) -> bool:
    """Every start makes the output folders; only a fit puts files in them."""
    return any(files for _, _, files in os.walk(folder))


def has_kept_run(run_dir: str) -> bool:
    return has_files(os.path.join(run_dir, "Output_bak")) or os.path.exists(os.path.join(run_dir, "results_bak.json"))


def backup_run(project, run_dir: str, config: dict, stopped: bool = False) -> None:
    """Keep the run in ``run_dir`` as the previous one, in place of the run kept before.

    ``config`` is the saved config of the run that is there now. Without any output there is no
    run to keep: it failed or was stopped, or it is only starting, since a start calls this in
    the API and again in the worker. What a run ``stopped`` by the user had finished is kept
    only if there is nothing better to go back to.
    """
    invalidate_fingerprint_cache(run_dir)
    there = has_files(os.path.join(run_dir, "Output")) or any(
        os.path.exists(os.path.join(run_dir, name)) for name in ("results", "results.json")
    )
    if there and not (stopped and has_kept_run(run_dir)):
        for name, kept in _PARTS:
            current_path, kept_path = os.path.join(run_dir, name), os.path.join(run_dir, kept)
            try:
                _remove(kept_path)
                if os.path.exists(current_path):
                    os.rename(current_path, kept_path)
            except OSError as exc:
                logger.warning("Failed to keep %s of the previous run: %s", name, exc)
        record_path = os.path.join(run_dir, RECORD_BACKUP)
        try:
            _remove(record_path)  # no record is better than the one of another run
            replace_project_file(project, record_path, json.dumps(_record_of(config)))
        except OSError as exc:
            logger.warning("Failed to keep the record of the previous run: %s", exc)
    else:
        for name in ("Output", "results", "results.json"):
            try:
                _remove(os.path.join(run_dir, name))
            except OSError as exc:
                logger.warning("Failed to remove %s of an unfinished run: %s", name, exc)
    try:
        _remove(os.path.join(run_dir, "progress.json"))
    except OSError:
        pass


def _kept_record(project, path: str) -> dict:
    """The record of the kept run; empty if it was kept before records were."""
    try:
        with open_project_file(project, path, "r", encoding="utf-8") as f:
            record = json.load(f)
    except (OSError, ValueError):
        record = None
    return _record_of(record if isinstance(record, dict) else {})


def restore_run(project, run_dir: str, config_path: str) -> dict:
    """Swap the run in ``run_dir`` with the kept one and return the record of the restored run.

    The settings in the config stay as they are; only its run record changes.
    """
    if not has_kept_run(run_dir):
        raise NoPreviousRunError
    if not has_files(os.path.join(run_dir, "Output")):
        _remove(os.path.join(run_dir, "Output"))  # nothing to come back to

    config = read_config_file(project, config_path)
    record_path = os.path.join(run_dir, RECORD_BACKUP)
    restored = _kept_record(project, record_path)

    for name, kept in _PARTS:
        current_path, kept_path = os.path.join(run_dir, name), os.path.join(run_dir, kept)
        aside = f"{kept_path}.tmp"
        _remove(aside)
        if os.path.exists(current_path):
            os.rename(current_path, aside)
        if os.path.exists(kept_path):
            os.rename(kept_path, current_path)
        if os.path.exists(aside):
            os.rename(aside, kept_path)

    replace_project_file(project, record_path, json.dumps(_record_of(config)))
    if config:
        write_config_file(project, config_path, {**config, **restored})
    # Last, since every step above changes the fingerprint.
    invalidate_fingerprint_cache(run_dir)
    return restored
