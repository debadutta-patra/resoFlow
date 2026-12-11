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

"""Every installer flag in `install.sh --help` must be documented.

The installer is the first thing an administrator meets, and a flag they
cannot find in the docs is a flag they will not use. The page that documents
them is `docs/administration/installer-options.md`.
"""

from __future__ import annotations

import pathlib
import re
import subprocess

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
INSTALLER = REPO_ROOT / "deploy" / "install.sh"
PAGE = REPO_ROOT / "docs" / "administration" / "installer-options.md"

#: Long aliases the script accepts but does not list in `--help`.
DOCUMENTED_ALIASES = {"--no-admin"}


def _help_flags() -> set[str]:
    out = subprocess.run(
        ["bash", str(INSTALLER), "--help"],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    text = out.stdout + out.stderr
    assert "Usage:" in text, f"install.sh --help produced no usage text:\n{text}"
    return set(re.findall(r"--[a-z][a-z0-9-]+", text))


def _documented_flags() -> set[str]:
    return set(re.findall(r"`(--[a-z][a-z0-9-]+)", PAGE.read_text(encoding="utf-8")))


def test_every_installer_flag_is_documented() -> None:
    missing = sorted(_help_flags() - _documented_flags() - DOCUMENTED_ALIASES)
    assert not missing, (
        "install.sh offers flags that docs/administration/installer-options.md does not "
        "document:\n  " + "\n  ".join(missing)
    )


def test_documented_installer_flags_exist() -> None:
    """A documented flag the script no longer accepts sends readers to an error."""
    stale = sorted(_documented_flags() - _help_flags() - DOCUMENTED_ALIASES)
    assert not stale, (
        "docs/administration/installer-options.md documents flags install.sh --help "
        "does not list (add an alias to this test if the script accepts it under "
        "another spelling):\n  " + "\n  ".join(stale)
    )
