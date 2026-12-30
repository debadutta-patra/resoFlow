# resoFlow documentation drafts

Drafted Markdown pages for the resoFlow Zensical site, written from the code at commit 4880460 on `main`.

## Contents

| Path | What it is |
| --- | --- |
| `zensical.toml` | Site configuration with the full nav. Tested with Zensical 0.1.6 |
| `docs/` | 102 pages in seven sections, plus `includes/abbreviations.md` (glossary tooltips) and `javascripts/` (MathJax and its settings) |
| `docs/assets/screens/` | Empty folder for screenshots |
| `scripts/docs/generate_experiment_pages.py` | Regenerates the 29 pages in `docs/experiments/` from `MODULE_METADATA` |

## Installing into the repository

From the repository root, on a branch:

1. Move the old files out of `docs/`: `docs/user-guide.md` (its content is now split across `user-guide/` and `concepts/`), and `docs/plans/` and `docs/reporting/` (internal design notes; keep them outside the site source).
2. Unzip this archive at the repository root.
3. Build: `uv run --project scripts/docs zensical build --strict`, from the repository root. Run it from there, because snippet includes resolve from that directory.

## Still to do

Status after phase 1: the four `TODO(docs)` comments are resolved, `site_url` is set, and the
method and parameter examples are docs-owned files pinned by tests.

- **36 screenshot placeholders.** Find them with `grep -rn "Screenshot placeholder" docs/`. Each says what to show and the file names to use. Do not use the current `dev/screenshots/seed_demo.py` as is: it seeds from the `cest_15n` test fixture.
- **Science review** of the Concepts pages by an NMR colleague before publishing.
- **Publishing**: push the branch and enable GitHub Pages (Settings → Pages → GitHub Actions).

See `docs/developer/writing-docs.md` for the conventions these pages follow.
