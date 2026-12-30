#!/usr/bin/env python3
"""Move the inline scripts of the built documentation site into files.

The app serves the site under /docs/ with a content security policy that allows no inline
scripts. The theme has a few on every page, and without them its own code stops: the sidebar
runs over the footer, and the colour switch and the copy buttons are missing. As files they are
allowed, so the policy stays as strict as it is.

    python3 scripts/docs/externalize_scripts.py [site]
"""

from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

#: Scripts without attributes. Those with a type, such as the theme's JSON settings, are data.
INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.DOTALL)
#: The theme's own script gives the way from a page to the assets, also on 404.html.
THEME_SCRIPT = re.compile(r"<script src=\"?([^\"\s>]*assets/javascripts/)bundle\.")


def externalize(site: Path) -> int:
    """Rewrite all pages below ``site``; returns the number of pages changed."""
    folder = site / "assets" / "javascripts"
    changed = 0
    for page in sorted(site.rglob("*.html")):
        html = page.read_text(encoding="utf-8")
        if not INLINE_SCRIPT.search(html):
            continue
        theme = THEME_SCRIPT.search(html)
        if theme is None:
            raise SystemExit(f"{page}: has inline scripts, but not the script of the theme")

        def to_file(match: re.Match[str], prefix: str = theme.group(1)) -> str:
            code = match.group(1)
            name = f"inline.{hashlib.sha256(code.encode()).hexdigest()[:8]}.js"
            (folder / name).write_text(code, encoding="utf-8")
            # Not deferred: the page needs them in their order, before it is drawn
            return f'<script src="{prefix}{name}"></script>'

        page.write_text(INLINE_SCRIPT.sub(to_file, html), encoding="utf-8")
        changed += 1
    return changed


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "site")
    pages = externalize(root)
    if not pages:
        raise SystemExit(f"No page with inline scripts in {root}: has the theme changed, or is the site not built?")
    print(f"Moved the inline scripts of {pages} pages into files")
