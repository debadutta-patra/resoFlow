"""Generate the endpoint reference included by docs/developer/rest-api.md.

Usage (from the repository root):

    python3 scripts/docs/generate_rest_api_page.py                       # read docs/assets/openapi.json
    python3 scripts/docs/generate_rest_api_page.py path/to/openapi.json   # or another export

Writes ``docs/includes/rest-endpoints.md``, which the page pulls in with a
snippet line. ``includes/`` is excluded from the built site by zensical.toml,
so this file is a source fragment, not a page.
"""

from __future__ import annotations

import json
import pathlib
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_SCHEMA = REPO_ROOT / "docs" / "assets" / "openapi.json"
DEFAULT_OUT = REPO_ROOT / "docs" / "includes" / "rest-endpoints.md"

METHODS = ("get", "post", "put", "patch", "delete")
UNTAGGED = "other"


def _security_label(op: dict) -> str:
    return "" if not op.get("security") else "🔒"


def build_page(schema: dict) -> str:
    grouped: dict[str, list[tuple[str, str, str, str]]] = {}
    for path, item in schema.get("paths", {}).items():
        for method in METHODS:
            op = item.get(method)
            if not op:
                continue
            tag = (op.get("tags") or [UNTAGGED])[0]
            summary = (op.get("summary") or "").replace("|", "\\|").strip()
            grouped.setdefault(tag, []).append((path, method.upper(), summary, _security_label(op)))

    lines: list[str] = [
        "Every route the OpenAPI schema exports, grouped by tag. 🔒 marks a route that",
        "requires a bearer token.",
        "",
    ]
    counts = ", ".join(f"{tag} {len(ops)}" for tag, ops in sorted(grouped.items()))
    total = sum(len(ops) for ops in grouped.values())
    lines += [f"{total} operations in {len(grouped)} groups: {counts}.", ""]

    for tag in sorted(grouped):
        lines += [f"## {tag}", "", "| Method | Path | Summary | |", "| --- | --- | --- | --- |"]
        for path, method, summary, lock in sorted(grouped[tag], key=lambda r: (r[0], r[1])):
            lines.append(f"| `{method}` | `{path}` | {summary} | {lock} |")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


if __name__ == "__main__":
    schema_path = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SCHEMA
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    page = build_page(schema)
    DEFAULT_OUT.parent.mkdir(parents=True, exist_ok=True)
    DEFAULT_OUT.write_text(page, encoding="utf-8")
    print(f"wrote {DEFAULT_OUT.relative_to(REPO_ROOT)}")
