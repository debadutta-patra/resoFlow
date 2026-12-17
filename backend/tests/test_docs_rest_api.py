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

"""The published REST reference and schema match the live FastAPI app.

`docs/developer/rest-api.md` is a promise that every route is documented, so
the committed schema and the rendered endpoint tables must be what
`app.openapi()` produces. Adding a router without regenerating fails here.
"""

from __future__ import annotations

import importlib.util
import json
import pathlib

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPTS = REPO_ROOT / "scripts" / "docs"
SCHEMA_FILE = REPO_ROOT / "docs" / "assets" / "openapi.json"
PAGE_FRAGMENT = REPO_ROOT / "docs" / "includes" / "rest-endpoints.md"


def _load(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_committed_schema_matches_the_application() -> None:
    exporter = _load("export_openapi", SCRIPTS / "export_openapi.py")
    from app.main import app

    expected = exporter.canonicalize_schema(app.openapi())
    committed = exporter.canonicalize_schema(
        json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    )
    assert committed == expected, (
        "docs/assets/openapi.json is stale: regenerate with "
        "`PYTHONPATH=backend uv run --project backend python scripts/docs/export_openapi.py`"
    )


def test_committed_endpoint_tables_match_the_schema() -> None:
    generator = _load("generate_rest_api_page", SCRIPTS / "generate_rest_api_page.py")
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    expected = generator.build_page(schema)
    committed = PAGE_FRAGMENT.read_text(encoding="utf-8")
    assert committed == expected, (
        "docs/includes/rest-endpoints.md is stale: regenerate with "
        "`python3 scripts/docs/generate_rest_api_page.py`"
    )
