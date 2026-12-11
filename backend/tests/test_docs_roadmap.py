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

"""The roadmap may only call planned what is actually missing.

A roadmap that quietly lists shipped work is worse than none. The two items
the code can check are pinned here: the Slurm launcher really does refuse to
run, and no CEST seeder is registered. When either lands, this test fails and
the page moves on to the changelog.
"""

from __future__ import annotations

import pathlib
import re

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
ROADMAP = REPO_ROOT / "docs" / "reference" / "roadmap.md"
FRONTEND_SRC = REPO_ROOT / "frontend" / "src"


def test_the_slurm_launcher_is_still_a_stub() -> None:
    from app.services.fitting.launchers import SlurmLauncher

    launcher = SlurmLauncher()
    with pytest.raises(NotImplementedError):
        launcher.submit(pathlib.Path("."), None, None)


def test_no_cest_seeder_ships() -> None:
    """A registered seeder would make the roadmap's 'no seeder' claim false."""
    registered: list[str] = []
    for path in FRONTEND_SRC.rglob("*.ts"):
        if path.name == "cestSeeder.ts" or ".test." in path.name:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in re.finditer(r"registerCestSeeder\(\s*([^)]*)\)", text):
            argument = match.group(1).strip()
            if argument and argument != "null":
                registered.append(f"{path.relative_to(REPO_ROOT)}: {match.group(0)}")
    assert not registered, (
        "a CEST seeder is registered now, so docs/reference/roadmap.md must stop "
        "calling the feature missing:\n  " + "\n  ".join(registered)
    )


def test_the_roadmap_does_not_list_shipped_work() -> None:
    text = ROADMAP.read_text(encoding="utf-8")
    shipped_elsewhere = {
        "Static REST API reference": "docs/developer/rest-api.md renders the exported schema",
    }
    stale = [item for item, why in shipped_elsewhere.items() if item in text]
    assert not stale, "the roadmap still lists shipped work (move it to CHANGELOG.md):\n  " + "\n  ".join(
        f"{item} ({why})" for item, why in shipped_elsewhere.items() if item in stale
    )


def test_the_roadmap_is_no_longer_a_todo() -> None:
    assert "TODO(docs)" not in ROADMAP.read_text(encoding="utf-8")
