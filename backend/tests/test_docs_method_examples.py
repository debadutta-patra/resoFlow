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

"""The method examples published in docs/reference/method-toml.md are pinned.

The examples live in `docs/examples/method/` and are docs-owned: nothing is
copied from `backend/tests/fixtures/`, because that data is not cleared for
distribution. Instead every example is held to the same standard as the
contract suite:

1. parsing it and emitting it again reproduces its own bytes exactly, so a
   hand edit that ChemEx would rewrite fails here;
2. ChemEx reads it, and our emission means what the file means;
3. the reference page includes it, so a file cannot be added or renamed
   without the page following.
"""

from __future__ import annotations

import pathlib
import re
import tempfile

import pytest
from chemex.configuration.methods import read_method_plan

from app.services.fitting.method_emitter import emit_method_toml_v2, parse_method_toml

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
EXAMPLES = REPO_ROOT / "docs" / "examples" / "method"
PAGE = REPO_ROOT / "docs" / "reference" / "method-toml.md"
FILES = sorted(EXAMPLES.glob("*.toml"))


def _plan(text: str):
    with tempfile.TemporaryDirectory() as td:
        path = pathlib.Path(td) / "method.toml"
        path.write_text(text, encoding="utf-8")
        return read_method_plan([path])


def test_there_are_examples_to_pin() -> None:
    assert FILES, f"no .toml files found in {EXAMPLES}"


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_emitting_a_docs_example_reproduces_its_bytes(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    assert emit_method_toml_v2(parse_method_toml(text)) == text


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_chemex_reads_every_docs_example(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    original = _plan(text)
    emitted = emit_method_toml_v2(parse_method_toml(text))
    ours = _plan(emitted)
    assert ours.format_origin.value == "v2"
    assert ours.render() == original.render()


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_every_docs_example_is_included_by_the_reference_page(path: pathlib.Path) -> None:
    page = PAGE.read_text(encoding="utf-8")
    include = f'--8<-- "docs/examples/method/{path.name}"'
    assert include in page, f"{path.name} is not included from {PAGE.relative_to(REPO_ROOT)}"


def test_the_reference_page_has_no_unpinned_example_slots() -> None:
    """A page edit that deletes an include must be caught too."""
    page = PAGE.read_text(encoding="utf-8")
    included = set(re.findall(r"--8<--\s+\"docs/examples/method/([^\"]+)\"", page))
    assert included == {p.name for p in FILES}, (
        "the reference page includes a different set of examples than docs/examples/method/ holds"
    )
