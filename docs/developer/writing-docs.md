# Writing documentation

These docs are Markdown in `docs/`, built into a static site with [Zensical](https://zensical.org/) from `zensical.toml` at the repository root. This page is the style and maintenance guide for anyone, human or agent, who edits them.

## Build and preview

The site builds in its own uv project under `scripts/docs/`, so it needs no ChemEx, WeasyPrint or database:

```bash
uv run --project scripts/docs zensical serve -a localhost:8081   # preview with live reload
uv run --project scripts/docs zensical build --strict            # writes site/
python3 scripts/docs/check_links.py                              # broken links and anchors
```

Run both from the repository root, because snippet includes resolve from there. `site/` is generated and git-ignored. A strict build must report no issues before a pull request. Port 8081 avoids the backend API on 8000.

The dependencies are pinned exactly in `scripts/docs/pyproject.toml`; bump them in their own pull request. `--strict` turns a warning into an error, and one of them is expected locally: a page that has never been committed has no Git history for the "last updated" date. Commit the page, or build without `--strict` while drafting. CI always has history, so it always builds strictly.

## The build that ships in the app

`containers/Containerfile.web` builds these pages inside the web image and
serves them at `/docs` (Caddy maps `/srv/docs`). That build has no `.git`, so
page dates fall back to the build date; it is the only reason it is not
strict. Anything that changes the URL scheme — the `offline` plugin, for
example, which turns pages into `page.html` — is wrong for this site: the
published URLs and the README links depend on directory style.

The app's content security policy allows only scripts that are files of the site.
The image build therefore runs `scripts/docs/externalize_scripts.py`, which moves
the theme's inline scripts into files. The preview and the published site have no
such policy, so check changes to the theme or its scripts in the app too.

## Layout

| Folder | Kind of page | Write it as |
| --- | --- | --- |
| `get-started/` | Walkthroughs | One path from start to finish, numbered steps |
| `user-guide/` | How-to, one page per screen or task | Task first; theory in one line plus a link |
| `concepts/` | Explanation | The science, once; link to the screen where each setting lives |
| `experiments/` | Generated reference | Do not edit by hand (see below) |
| `administration/` | How-to and reference for admins | Platform-specific steps, commands in code blocks |
| `developer/` | Explanation and how-to for contributors | Name the files and the skill for each task |
| `reference/` | Lookup tables | Complete, terse, sorted for scanning |
| `includes/` | Shared snippets | The glossary abbreviations |
| `assets/screens/` | Screenshots | See below |

Add every new page to `nav` in `zensical.toml`.

## Voice

- Imperative for steps: "Choose **Run ChemEx**", not "You can click Run ChemEx".
- Bold for UI labels, exactly as they appear in the app.
- Code formatting for file names, parameters (`KEX_AB`), commands and values.
- Lead each page and section with its point. Keep sentences short.
- State facts the code can check, and check them in the code before writing.

## Screenshot placeholders

Pages mark every place a screenshot belongs with an admonition in this exact form:

```markdown
!!! example "Screenshot placeholder · `cpmg-experiments`"
    **Experiments** with two fields selected, the per-field settings, and the generated experiment preview open.
    Save as `assets/screens/cpmg-experiments-light.png` and `-dark.png`.
```

Find all of them with:

```bash
grep -rn "Screenshot placeholder" docs/
```

To fill one, capture the light and dark images, save them under `docs/assets/screens/`, and replace the admonition with:

```markdown
![Experiments with two fields selected](../assets/screens/cpmg-experiments-light.png#only-light)
![Experiments with two fields selected](../assets/screens/cpmg-experiments-dark.png#only-dark)
```

The views of this site are listed in `dev/screenshots/docs-shots.json`: page, window size, and the clicks before each picture. Point its `base` and `vars` at a resoFlow with the demo project, then take all of them, or some with `--only`:

```bash
SHOTS_PASSWORD=… NODE_PATH=frontend/node_modules \
  node dev/screenshots/shoot.cjs dev/screenshots/docs-shots.json /tmp/shots --only cest-pick,home-hero
```

Every view is taken in both themes, 1440 pixels wide. Look at each picture before you add it: no private names, no loading message, no half-drawn plot. Add a view to the list when you add a picture, so that it can be taken again.

!!! danger "No test fixture data in the docs"
    The spectra-derived data in the repository's test fixtures is not cleared for distribution. Never copy, include or reference it from `docs/`, a screenshot or a figure; the docs CI job fails if a page so much as names the fixtures directory. `seed_demo.py` seeds from the `cest_15n` fixture, so its screenshots are for reviewing changes only.

    Pictures in the docs show published data ([doi.org/10.1021/jacs.5c02057](https://doi.org/10.1021/jacs.5c02057)) or profiles simulated with ChemEx (`resoflow.chemex_api.simulate`). The raw data of the published spectra are not distributed: never add them to the repository.

## Examples that cannot drift

- **Method TOML**: reference a docs-owned example file with a snippet directive, never paste it. For example, in `reference/method-toml.md`:

    ```markdown
    \--8<-- "docs/examples/method/07_grid.toml"
    ```

    Drop the leading backslash: it escapes the directive so this page can show it without including the file. The file is pinned by `test_docs_method_examples.py`, which parses it, emits it back to the same bytes and has ChemEx read it, so the published example is exactly what the emitters produce. See [TOML contract](toml-contract.md#documentation-examples-are-tested).

- **Numbers from tests**: the spectral density bias table is generated by `test_round_trip_bias_table`. Update the page when that test changes.

## Generated pages

The 29 pages in `experiments/` are generated from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`:

```bash
python3 scripts/docs/generate_experiment_pages.py \
  backend/app/services/fitting/chemex_registry.py docs/experiments
```

Edit the registry or the generator, not the pages. The hand-written section of `cpmg_15n_rc` lives in the generator.

## Glossary tooltips

`docs/includes/abbreviations.md` defines abbreviations once, and the snippets extension appends it to every page, so hovering over a term such as kex shows its definition. Add new terms there and to the [Glossary](../reference/glossary.md).

## Maths

Write inline maths as `\(k_{ex}\)` and display maths in `$$` blocks. MathJax renders them.

MathJax is in `docs/javascripts/mathjax-3.2.2/`, so equations also work in the app, where the security policy allows no other site, and without a network. It holds three things from the `mathjax` package on npm: `es5/tex-chtml.js`, `es5/output/chtml/fonts/woff-v2/` and the licence. To update it, replace them, rename the folder and change the path in `zensical.toml`. An extension that `tex-chtml.js` does not include, such as `mhchem`, must be added there too.
