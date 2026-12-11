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

"""The parameter file published in the reference is docs-owned and ChemEx-readable.

Same rule as the method examples: nothing comes from `backend/tests/fixtures/`,
because that data is not cleared for distribution. The published file must be
one ChemEx actually accepts, and the reference page must show that same file,
so a page edit and a file edit cannot part ways.
"""

from __future__ import annotations

import pathlib
import re

import pytest
from chemex.configuration.parameters import read_defaults

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
EXAMPLES = REPO_ROOT / "docs" / "examples" / "parameters"
PAGE = REPO_ROOT / "docs" / "reference" / "parameter-toml.md"
FILES = sorted(EXAMPLES.glob("*.toml"))


def test_there_are_examples_to_pin() -> None:
    assert FILES, f"no .toml files found in {EXAMPLES}"


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_chemex_reads_every_docs_parameter_example(path: pathlib.Path) -> None:
    settings = list(read_defaults([path]))
    assert settings, f"{path.name} produced no parameter settings"


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_every_docs_parameter_example_is_included_by_the_reference_page(path: pathlib.Path) -> None:
    page = PAGE.read_text(encoding="utf-8")
    assert f'--8<-- "docs/examples/parameters/{path.name}"' in page


def test_the_reference_page_includes_exactly_the_published_parameters() -> None:
    page = PAGE.read_text(encoding="utf-8")
    included = set(re.findall(r"--8<--\s+\"docs/examples/parameters/([^\"]+)\"", page))
    assert included == {p.name for p in FILES}
