# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Run a generated script with NMRPipe in a throwaway container.

The flags are ChemEx's: no network, no capabilities, only the run folder mounted. The ChemEx
launchers themselves do not fit, because they wait for the files the ChemEx engine writes.
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import IO, Callable, List

from ..path_utils import to_host_path
from .errors import ProcessingError

logger = logging.getLogger(__name__)

DEFAULT_IMAGE = "localhost/resoflow-nmrpipe:latest"
RUN_LABEL = "io.resoflow.processing_run"

# A safety stop for a script that hangs, not a limit on use: a series takes seconds to minutes.
MAX_SECONDS = 6 * 3600

COMMANDS = {
    "convert": ["csh", "-f", "fid.com"],
    # The second script joins the planes into one file, which is what resoFlow reads.
    "process": ["csh", "-f", "-c", "csh -f nmrproc.com && csh -f join.com"],
}


class Stopped(Exception):
    """``should_stop`` asked for the end of the job."""


def image_name() -> str:
    return os.getenv("RESOFLOW_NMRPIPE_IMAGE") or DEFAULT_IMAGE


def container_command(stage: str, run_dir: Path, run_uuid: str, task_id: str) -> List[str]:
    selinux = os.getenv("RESOFLOW_SELINUX_MOUNT", "").lower() not in ("false", "0", "no")
    suffix = ":z" if selinux and sys.platform != "darwin" else ""
    return [
        "podman",
        "run",
        "--name",
        f"rf-nmrpipe-{task_id}",
        "--label",
        f"{RUN_LABEL}={run_uuid}",
        "--rm",
        "--stop-signal=KILL",  # csh as the first process ignores the default, so a cancel waits 10 s
        "--pull=never",
        "--network=none",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--userns=keep-id",
        "-v",
        f"{to_host_path(run_dir)}:/work{suffix}",
        image_name(),
        *COMMANDS[stage],
    ]


def remove_containers(label: str) -> None:
    """Stop and remove the job containers that carry ``label``."""
    try:
        found = subprocess.run(
            ["podman", "ps", "-aq", "--filter", f"label={label}"],
            capture_output=True,
            text=True,
            timeout=30,
        )
        for container in found.stdout.split():
            subprocess.run(["podman", "rm", "-f", container], capture_output=True, timeout=30)
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Could not remove containers labelled %s: %s", label, exc)


def run_script(
    stage: str,
    run_dir: Path,
    run_uuid: str,
    task_id: str,
    log: IO[bytes],
    should_stop: Callable[[], bool],
) -> int:
    """Run one stage and return its exit code. ``log`` receives everything it prints."""
    label = f"{RUN_LABEL}={run_uuid}"
    remove_containers(label)  # one that outlived its task must not write into this run
    command = container_command(stage, run_dir, run_uuid, task_id)
    logger.info("Starting NMRPipe container: %s", " ".join(command))
    try:
        process = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT
        )
    except OSError as exc:
        logger.error("Could not start Podman: %s", exc)
        raise ProcessingError("Podman, which runs NMRPipe, is not available on this server.")

    deadline = time.monotonic() + MAX_SECONDS
    try:
        while True:
            try:
                code = process.wait(timeout=1.0)
                break
            except subprocess.TimeoutExpired:
                pass
            if should_stop():
                raise Stopped
            if time.monotonic() > deadline:
                raise ProcessingError("The script was stopped because it ran for six hours.")
    finally:
        if process.poll() is None:
            remove_containers(label)
            try:
                process.wait(timeout=30)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
    if code == 125:  # Podman itself failed; the usual reason is the image
        raise ProcessingError(
            f"The container with NMRPipe did not start. Check that the image {image_name()} "
            "exists (./containers/build.sh --nmrpipe builds it) and see the log."
        )
    return code
