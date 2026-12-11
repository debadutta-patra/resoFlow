"""Fail the build on a broken internal link or anchor in the built site.

Usage (from the repository root, after `zensical build --strict`):

    python3 scripts/docs/check_links.py            # checks site/
    python3 scripts/docs/check_links.py site

Zensical's strict mode catches missing pages and missing snippets, but not a
`#anchor` that no longer exists on the target page, nor an image that was never
added. This walks the generated HTML and resolves every relative link and
anchor against what is actually there. External URLs are not fetched.
"""

from __future__ import annotations

import html.parser
import pathlib
import sys
import tomllib
import urllib.parse

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_SITE = REPO_ROOT / "site"
CONFIG = REPO_ROOT / "zensical.toml"

#: `#only-light` / `#only-dark` are theme image suffixes, not anchors.
THEME_FRAGMENTS = {"only-light", "only-dark"}


class _Parser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.ids: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        for attr in ("href", "src"):
            value = a.get(attr)
            if value:
                self.links.append(value)


def _parse(path: pathlib.Path) -> _Parser:
    parser = _Parser()
    parser.feed(path.read_text(encoding="utf-8", errors="replace"))
    return parser


def site_base_path() -> str:
    """Path prefix of the published site, e.g. "/resoFlow/" for a Pages project URL.

    Root-relative links in the built HTML (the 404 page and every asset) start
    with it, because that is how the site is mounted.
    """
    config = tomllib.loads(CONFIG.read_text(encoding="utf-8"))
    url = config.get("project", {}).get("site_url", "")
    path = urllib.parse.urlsplit(url).path
    return path if path.endswith("/") else path + "/"


def check(site: pathlib.Path) -> list[str]:
    pages = {}
    for path in site.rglob("*.html"):
        pages[path] = _parse(path)

    base_path = site_base_path()
    problems: list[str] = []
    for page, parser in pages.items():
        base = page.parent
        for raw in parser.links:
            if raw.startswith(("http://", "https://", "mailto:", "data:", "javascript:")):
                continue
            if raw in ("", "#"):
                continue
            split = urllib.parse.urlsplit(raw)
            fragment = urllib.parse.unquote(split.fragment)
            if not split.path:
                # Same-page anchor.
                if fragment and fragment not in parser.ids and fragment not in THEME_FRAGMENTS:
                    problems.append(f"{page.relative_to(site)}: missing anchor '#{fragment}' on this page")
                continue

            path = urllib.parse.unquote(split.path)
            if path.startswith("/"):
                if base_path != "/" and path.startswith(base_path):
                    path = path[len(base_path):]
                else:
                    path = path.lstrip("/")
                target = (site / path).resolve()
            else:
                target = (base / path).resolve()
            if target.is_dir():
                target = target / "index.html"
            if not target.exists():
                problems.append(f"{page.relative_to(site)}: broken link '{raw}' (no {target.relative_to(site) if target.is_relative_to(site) else target})")
                continue
            if fragment and target.suffix == ".html" and target in pages:
                if fragment not in pages[target].ids and fragment not in THEME_FRAGMENTS:
                    problems.append(
                        f"{page.relative_to(site)}: broken anchor '{raw}' "
                        f"(no '#{fragment}' in {target.relative_to(site)})"
                    )
    return problems


def main() -> int:
    site = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SITE
    if not site.is_dir():
        print(f"no built site at {site}; run `zensical build --strict` first", file=sys.stderr)
        return 2
    problems = check(site)
    for problem in problems:
        print(problem)
    print(f"{len(problems)} broken link(s) or anchor(s) in {site}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
