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

"""The environment reference must list every variable the code reads.

The docs claim to be the complete set (`docs/reference/environment-variables.md`
says "Every variable resoFlow reads, with its default"). This test keeps the
claim true: a new `os.getenv("RESOFLOW_...")` without a matching table row fails
here rather than shipping an undocumented knob.
"""

from __future__ import annotations

import pathlib
import re

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DOC = REPO_ROOT / "docs" / "reference" / "environment-variables.md"

# Backend and library code. `backend/tests` is excluded on purpose: tests set
# variables, they do not define the interface.
CODE_ROOTS = [
    REPO_ROOT / "backend" / "app",
    REPO_ROOT / "resoflow",
]

# Reads only. A variable that is written for the installer to consume (for
# example PODMAN_BIN) is not part of what the application reads.
READ_PATTERNS = [
    re.compile(r"""os\.getenv\(\s*["']([A-Z][A-Z0-9_]*)["']"""),
    re.compile(r"""os\.environ\.get\(\s*["']([A-Z][A-Z0-9_]*)["']"""),
    re.compile(r"""os\.environ\[\s*["']([A-Z][A-Z0-9_]*)["']"""),
    re.compile(r"""["']([A-Z][A-Z0-9_]*)["']\s+in\s+os\.environ"""),
]

# Application-owned variables without the RESOFLOW_ prefix. Everything else a
# process reads (TERM, SOURCE_DATE_EPOCH, ...) is the runtime's business, not
# resoFlow configuration.
APP_OWNED = {
    "SECRET_KEY",
    "ALGORITHM",
    "ACCESS_TOKEN_EXPIRE_MINUTES",
    "DATABASE_URL",
    "DB_POOL_SIZE",
    "DB_MAX_OVERFLOW",
    "DB_POOL_RECYCLE",
    "REDIS_URL",
    "CORS_ORIGINS",
    "CONTAINER_HOST",
    "PROJECTS_STORAGE_PATH",
}


def app_read_names() -> set[str]:
    return {n for n in read_names_in_code() if n.startswith("RESOFLOW_") or n in APP_OWNED}


def read_names_in_code() -> set[str]:
    names: set[str] = set()
    for root in CODE_ROOTS:
        for path in root.rglob("*.py"):
            source = path.read_text(encoding="utf-8")
            for pattern in READ_PATTERNS:
                names.update(pattern.findall(source))
    return names


def documented_names() -> set[str]:
    text = DOC.read_text(encoding="utf-8")
    # Table rows start with a backticked name; a row may list several.
    rows = re.findall(r"^\|\s*(.+?)\s*\|", text, flags=re.MULTILINE)
    names: set[str] = set()
    for row in rows:
        names.update(re.findall(r"`([A-Z][A-Z0-9_]+)`", row))
    return names


def test_environment_reference_covers_every_variable_the_code_reads() -> None:
    missing = sorted(app_read_names() - documented_names())
    assert not missing, (
        "These variables are read in backend/app or resoflow/ but are missing from "
        "docs/reference/environment-variables.md:\n  " + "\n  ".join(missing)
    )
