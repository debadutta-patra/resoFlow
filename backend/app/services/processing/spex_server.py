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

"""A short-lived, view-only ``spex-server`` for one run folder.

It is started for a request and stopped after it. It sees one folder, cannot write or run
anything (``SPEX_ACCESS=view``), listens on loopback with a one-time token, and gets none of
resoFlow's environment.
"""

from __future__ import annotations

import logging
import os
import re
import secrets
import select
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, Optional

import httpx

from .errors import ProcessingError

logger = logging.getLogger(__name__)

_ADDRESS = re.compile(rb"listening on http://(127\.0\.0\.1:\d+)")
_START_SECONDS = 15.0
_CALL_SECONDS = 60.0


def spex_binary() -> Optional[str]:
    """Path of the ``spex-server`` program, or None when it is not installed."""
    return shutil.which(os.getenv("RESOFLOW_SPEX_SERVER") or "spex-server")


class SpexServer:
    """``with SpexServer(run_dir) as spex: spex.inspect_conversion(...)``"""

    def __init__(self, root: Path):
        self.root = Path(root)
        self.version: Optional[str] = None
        self._process: Optional[subprocess.Popen] = None
        self._client: Optional[httpx.Client] = None

    def __enter__(self) -> "SpexServer":
        binary = spex_binary()
        if binary is None:
            raise ProcessingError("spex-server is not installed on this server.", 503)
        token = secrets.token_urlsafe(32)
        self._process = subprocess.Popen(
            [binary],
            env={
                "SPEX_ACCESS": "view",
                "SPEX_ADDR": "127.0.0.1:0",
                "SPEX_DATA_ROOT": str(self.root),
                "SPEX_TOKEN": token,
            },
            cwd="/",
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        try:
            address = self._wait_for_address()
            self._client = httpx.Client(
                base_url=f"http://{address}/api/v1",
                headers={"Authorization": f"Bearer {token}"},
                timeout=_CALL_SECONDS,
                trust_env=False,
            )
            self.version = self._client.get("/health").json().get("version")
        except BaseException:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_exc: object) -> None:
        if self._client is not None:
            self._client.close()
        process = self._process
        if process is not None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            if process.stdout is not None:
                process.stdout.close()

    def _wait_for_address(self) -> str:
        assert self._process is not None and self._process.stdout is not None
        fd = self._process.stdout.fileno()
        output = b""
        deadline = time.monotonic() + _START_SECONDS
        while (left := deadline - time.monotonic()) > 0:
            if not select.select([fd], [], [], left)[0]:
                break
            chunk = os.read(fd, 4096)
            if not chunk:
                break
            output += chunk
            if match := _ADDRESS.search(output):
                return match[1].decode()
        logger.error("spex-server did not start: %s", output[-2000:].decode(errors="replace"))
        raise ProcessingError("spex-server did not start. See the server log.", 503)

    def _call(self, method: str, path: str, **options: Any) -> httpx.Response:
        assert self._client is not None
        try:
            response = self._client.request(method, path, **options)
        except httpx.HTTPError as exc:
            logger.error("spex-server call %s failed: %s", path, exc)
            raise ProcessingError("spex-server stopped answering. See the server log.", 503)
        if response.is_success:
            return response
        # The data folder is resoFlow's own copy: "forbidden" and "not found" mean the same.
        if response.status_code in (401, 403, 404):
            raise ProcessingError("spex did not find the files it needs in the run folder.", 422)
        try:
            reason = str(response.json()["error"])
        except (ValueError, KeyError, TypeError):
            reason = f"HTTP {response.status_code}"
        raise ProcessingError(reason.removeprefix("bad request: ")[:500], 422)

    def _post(self, path: str, body: Dict[str, Any]) -> Dict[str, Any]:
        return self._call("POST", path, json=body).json()

    # The server's root is the run folder itself, so every path is relative to it.

    def inspect_conversion(self, calibration: str, temperature: Optional[float]) -> Dict[str, Any]:
        options = {"calibration": calibration, "temperature": temperature}
        return self._post("/conversion/inspect", {"dir": ".", "options": options})

    def conversion_script(self, spec: Dict[str, Any]) -> str:
        return self._post("/conversion/emit", spec)["text"]

    def processing_defaults(self, fid: str) -> Dict[str, Any]:
        return self._post("/processing/defaults", {"fid": fid})["params"]

    def processing_script(self, params: Dict[str, Any]) -> str:
        return self._post("/processing/emit", params)["text"]

    # Reading a spectrum. The id spex gives it is good for this process only.

    def health(self) -> Dict[str, Any]:
        return self._call("GET", "/health").json()

    def open_spectrum(self, path: str) -> Dict[str, Any]:
        return self._post("/spectra/open", {"path": path})

    def read_spectrum(
        self, path: str, part: str, query: Any = None, body: Optional[Dict[str, Any]] = None
    ) -> httpx.Response:
        """``part`` of the spectrum: ``plane``, ``slice1d``, ``header`` or ``projection``."""
        url = f"/spectra/{self.open_spectrum(path)['id']}/{part}"
        if body is None:
            return self._call("GET", url, params=query)
        return self._call("POST", url, json=body)
