"""Export the FastAPI OpenAPI schema into the docs source.

Usage (from the repository root, with the backend environment):

    PYTHONPATH=backend uv run --project backend python scripts/docs/export_openapi.py

Writes ``docs/assets/openapi.json``, which the documentation site serves for
download. The schema is committed so the site can be built without FastAPI.
"""

from __future__ import annotations

import json
import pathlib
import sys
from typing import Any

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "docs" / "assets" / "openapi.json"


def canonicalize_schema(value: Any) -> Any:
    """Normalize order-insensitive JSON Schema composition arrays."""
    if isinstance(value, list):
        return [canonicalize_schema(item) for item in value]
    if isinstance(value, dict):
        normalized = {key: canonicalize_schema(item) for key, item in value.items()}
        for key in ("allOf", "anyOf", "oneOf"):
            branches = normalized.get(key)
            if isinstance(branches, list):
                normalized[key] = sorted(
                    branches,
                    key=lambda item: json.dumps(item, sort_keys=True, separators=(",", ":")),
                )
        return normalized
    return value


def export(out: pathlib.Path = DEFAULT_OUT) -> dict:
    from app.main import app  # imported here so --help style runs stay cheap

    schema = canonicalize_schema(app.openapi())
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(schema, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return schema


if __name__ == "__main__":
    target = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    schema = export(target)
    print(f"wrote {target.relative_to(REPO_ROOT) if target.is_relative_to(REPO_ROOT) else target} "
          f"({len(schema['paths'])} paths)")
