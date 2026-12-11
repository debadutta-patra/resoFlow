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

"""One version number, in every place that states it.

A citation names the version that was run, so a version found on the citation
page, in `CITATION.cff`, in the changelog, in either package manifest, or in a
report must all be the same string. This test is the single place that says
where those places are; add one here when you add another.
"""

from __future__ import annotations

import json
import pathlib
import re

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]


def _version_from_constant() -> str:
    text = (REPO_ROOT / "backend" / "app" / "services" / "reporting" / "provenance.py").read_text(
        encoding="utf-8"
    )
    match = re.search(r'^RESOFLOW_VERSION\s*=\s*"([^"]+)"', text, re.MULTILINE)
    assert match, "RESOFLOW_VERSION not found in provenance.py"
    return match.group(1)


def _version_from_package_json() -> str:
    return json.loads((REPO_ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))["version"]


def _version_from_pyproject() -> str:
    text = (REPO_ROOT / "backend" / "pyproject.toml").read_text(encoding="utf-8")
    match = re.search(r'^version\s*=\s*"([^"]+)"', text, re.MULTILINE)
    assert match, "version not found in backend/pyproject.toml"
    return match.group(1)


def _version_from_changelog() -> str:
    text = (REPO_ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    match = re.search(r"^## (\d{4}\.\d+\.\d+)", text, re.MULTILINE)
    assert match, "no dated '## YYYY.M.PATCH' entry at the top of CHANGELOG.md"
    return match.group(1)


def _version_from_citation_cff() -> str:
    text = (REPO_ROOT / "CITATION.cff").read_text(encoding="utf-8")
    match = re.search(r"^version:\s*(\S+)\s*$", text, re.MULTILINE)
    assert match, "version not found in CITATION.cff"
    return match.group(1).strip('"')


def _chemex_version() -> str:
    """The ChemEx version the backend advertises in its capability schema."""
    text = (REPO_ROOT / "backend" / "app" / "features.py").read_text(encoding="utf-8")
    match = re.search(r'"version":\s*"([^"]+)"', text)
    assert match, "no ChemEx version in backend/app/features.py capabilities()"
    return match.group(1)


def _versions_in_citing_page() -> set[str]:
    text = (REPO_ROOT / "docs" / "reference" / "citing.md").read_text(encoding="utf-8")
    return set(re.findall(r"\b(\d{4}\.\d+\.\d+)\b", text))


def test_every_stated_version_is_the_same() -> None:
    places = {
        "RESOFLOW_VERSION (reports and provenance)": _version_from_constant(),
        "frontend/package.json": _version_from_package_json(),
        "backend/pyproject.toml": _version_from_pyproject(),
        "CHANGELOG.md (top entry)": _version_from_changelog(),
        "CITATION.cff": _version_from_citation_cff(),
    }
    distinct = set(places.values())
    assert len(distinct) == 1, "version drift:\n  " + "\n  ".join(
        f"{where}: {version}" for where, version in places.items()
    )


def test_the_citation_page_states_the_right_versions() -> None:
    resoflow = _version_from_constant()
    chemex = _chemex_version()
    stated = _versions_in_citing_page()
    assert resoflow in stated, "docs/reference/citing.md never names the current resoFlow version"
    unexpected = stated - {resoflow, chemex}
    assert not unexpected, (
        "docs/reference/citing.md states a version that is neither the current resoFlow "
        "release nor the pinned ChemEx version:\n  " + "\n  ".join(sorted(unexpected))
    )
