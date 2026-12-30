---
name: docs-page
description: |
  Procedures for writing or updating the resoFlow documentation site.
  Use when modifying: docs/**/*.md, design-notes/*, zensical.toml, the site nav,
  screenshot placeholders, or scripts/docs/generate_experiment_pages.py.
---

# When to use / when not to

**Use for:**
- Adding or editing a page under `docs/` (the Zensical site source)
- Adding a page to the `nav` in `zensical.toml`
- Documenting new features, workflows or configuration options for users
- Keeping the generated experiment pages and the glossary in step with the code
- Writing design notes under `design-notes/`

**Do not use for:**
- Code comments or docstrings (those stay in source)
- API reference prose: the REST page renders an exported schema, the Python page renders `resoflow/` docstrings
- CHANGELOG entries (use `release` skill)

---

# Before you start

Read:
1. `docs/developer/writing-docs.md` — the published style guide for the site
2. The page you are changing, and the sibling pages in its section
3. `CLAUDE.md` — invariants the page must not contradict
4. `design-notes/REPO_GRAPH.md` — where the module you are documenting lives

The site exists: `zensical.toml` at the repository root, pages under `docs/`, built with
Zensical. There is no `mkdocs.yml` and there will not be one.

---

# Documentation locations

| Content | Location |
|---------|----------|
| Site config, nav, theme, plugins | `zensical.toml` |
| Site source | `docs/` (sections: `get-started/`, `user-guide/`, `concepts/`, `experiments/`, `administration/`, `developer/`, `reference/`) |
| Shared snippets | `docs/includes/abbreviations.md` (appended to every page) |
| Screenshots | `docs/assets/screens/` |
| Generated experiment pages | `docs/experiments/` — edit the generator, not the pages |
| Design notes and plans (not on the site) | `design-notes/` |
| Repository graph for agents | `design-notes/REPO_GRAPH.md` |

# Which page a change touches

Start from what changed, not from the folder. A change that users cannot see
needs no page; a change to a documented default always does.

| Change | Update |
|--------|--------|
| A route in `backend/app/routers/` | `developer/rest-api.md` — regenerate, never hand-edit the tables |
| A new environment variable read in the code | `reference/environment-variables.md`, and `administration/configuration.md` if an admin sets it |
| An installer flag in `deploy/install.sh` | `administration/installer-options.md` and `reference/cli.md` |
| A `resoflow` or maintenance subcommand | `reference/cli.md` |
| Method or parameter TOML grammar | `reference/method-toml.md` / `reference/parameter-toml.md` (add a pinned example) and `developer/toml-contract.md` |
| A new experiment in `chemex_registry.py` | regenerate `experiments/`; touch `concepts/` only if the physics changes |
| A feature flag | `administration/configuration.md`, with an "Experimental" callout naming the variable |
| Uncertainty, resolution order or statistics | `concepts/uncertainty.md` and `user-guide/results-and-statistics.md` |
| Project files or `project.json` | `reference/project-layout.md` |
| The structure viewer | `user-guide/structure-viewer.md`, `developer/structure-viewer-internals.md` |
| Report templates or figures | `developer/reporting.md` and `user-guide/reports-and-export.md` |
| A user-visible screen | its `user-guide/` page, plus a screenshot placeholder if none exists |
| A release or a version bump | `reference/changelog.md` renders `CHANGELOG.md`; `reference/citing.md` and `CITATION.cff` state the version; the `release` skill lists the steps |

---

# Build and preview

The build runs in its own uv project, so it needs no ChemEx, WeasyPrint or database:

```bash
uv run --project scripts/docs zensical serve -a localhost:8081   # preview
uv run --project scripts/docs zensical build --strict            # writes site/
```

- Run both from the repository root: snippet paths resolve from there.
- `site/` is generated and git-ignored; never commit it.
- Port 8081 avoids the backend API on 8000. A strict build must report no issues before a pull request.
- Regenerate the experiment pages first when the registry changed:

```bash
python3 scripts/docs/generate_experiment_pages.py \
  backend/app/services/fitting/chemex_registry.py docs/experiments
```

---

# Writing guidelines

## Voice and style

- **How-to and administration: imperative, present tense.** "Configure the experiment", not "You can configure".
- **Concepts: plain second person.** "You measure R₂,eff at several ν_CPMG values" — explanation, not steps.
- **Reference: terse, complete, scannable.** Tables over prose.
- **Concrete over abstract**: "Set `time_t2 = 0.04`" not "Choose an appropriate delay".
- **Bold for UI elements**: "Click **Run Analysis**" not "Click Run Analysis".
- **Code fencing** for commands, paths and TOML, with a language hint.
- **Paths relative to repo root**: `backend/app/...`, `frontend/src/...`, or relative links between pages.
- **Add every new page to `nav` in `zensical.toml`.** The nav follows the reader's journey, not the file tree; page order in `nav` is the order in the sidebar.

## Page structure

How-to pages: **Prerequisites** → **Steps** (numbered, each with its expected outcome) →
**Verification** → **Troubleshooting** (optional) → **See also**.

## Counting as tested

Some facts are pinned by tests and must come from them, not from memory: the spectral
density bias table, the method TOML examples, the environment-variable list, the installer
flags. If a page states a number or a default, check the test or the code that owns it.

---

# Screenshot placeholders

Every place a screenshot belongs carries an admonition in this exact form, so they are
findable and fillable:

```markdown
!!! example "Screenshot placeholder · `cpmg-experiments`"
    **Experiments** with two fields selected, the per-field settings, and the generated experiment preview open.
    Save as `assets/screens/cpmg-experiments-light.png` and `-dark.png`.
```

Find them all:

```bash
grep -rn "Screenshot placeholder" docs/
```

Leave a placeholder in place until its images exist. Do not delete one, and do not drop a
comment that says the same thing.

## Capturing

Every view of the site is an entry of `dev/screenshots/docs-shots.json`; add one for a new
picture. `dev/screenshots/shoot.cjs` takes them in both themes, 1440 pixels wide (`--only a,b`
for some; password in `SHOTS_PASSWORD`). Take them on a copy of the demo project with a demo
account, one browser at a time, and look at each: no private names, no loading message.

!!! danger "No test fixture data in the docs"
    Nothing under `backend/tests/fixtures/` is cleared for distribution. Never copy, include
    or reference it from `docs/`, a screenshot or a figure. `seed_demo.py` seeds from the
    `cest_15n` fixture, so its screenshots are for UI review only. Docs pictures show the
    published demo data (doi.org/10.1021/jacs.5c02057) or profiles simulated with ChemEx; the
    raw data of the demo project are never distributed. The docs CI job fails if a page
    mentions the fixtures directory.

## Embedding

Save the light and dark images under `docs/assets/screens/`, then replace the admonition with:

```markdown
![Experiments with two fields selected](../assets/screens/cpmg-experiments-light.png#only-light)
![Experiments with two fields selected](../assets/screens/cpmg-experiments-dark.png#only-dark)
```

`#only-light` and `#only-dark` are the theme's own suffixes, driven by the palette toggle.
Do not use the older `{: .light-only }` attribute form: it is not a class the theme defines,
so both images show at once.

---

# Keeping examples honest

Method and parameter TOML in the reference pages is contract-tested: one test per codec
parses each example, emits it and compares bytes. The examples are docs-owned files kept
outside the test fixtures, and the CI docs job fails if a page reaches into
`backend/tests/fixtures/`. When adding one:

1. Add the example as a docs-owned file under `docs/examples/method/`, and pin it with
   `test_docs_method_examples.py`, which re-emits it to its own bytes and has ChemEx read it.
2. Reference it with a snippet line, never a pasted copy:

    ```markdown
    --8<-- "docs/examples/method/07_grid.toml"
    ```

3. Run `uv run pytest tests/test_docs_method_examples.py`, then a strict site build.

The table of contracts and test names is in `docs/developer/toml-contract.md`.

---

# Traps

| Trap | Why it bites |
|------|--------------|
| **Example TOML pasted into a page** | Drifts silently; nothing parses it |
| **Page not in `nav`** | Exists in the build but is unreachable; strict builds warn about orphans |
| **Fixture path in prose** | Leaks undistributed data; the CI docs job fails |
| **Screenshot shows dev-only UI** | `--with-run` needed for committed results |
| **Placeholder deleted before the image exists** | The page silently ships without its screenshot |
| **`{: .light-only }` instead of `#only-light`** | Both images render; dark readers get the light shot |
| **Paths absolute instead of relative** | Breaks when the repo is cloned elsewhere |
| **Voice drift** | Steps written as prose stop being scannable; Concepts written as steps over-instruct |

---

# Done when

- [ ] Page written under `docs/` and listed in `nav` in `zensical.toml`
- [ ] Contract-tested examples referenced by snippet, not pasted
- [ ] Screenshot placeholders left in place (or light and dark images added)
- [ ] No reference to `backend/tests/fixtures/` anywhere in `docs/`
- [ ] `uv run --project scripts/docs zensical build --strict` reports no issues
- [ ] `python3 scripts/docs/check_links.py` reports no broken links or anchors
- [ ] Cross-references to skills use the skill name: "see `api-endpoint` skill"

---

# References

- `docs/developer/writing-docs.md` — published style guide
- `zensical.toml` — nav, theme, extensions, plugins
- `scripts/docs/pyproject.toml` — the pinned docs environment
- `scripts/docs/generate_experiment_pages.py` — experiment page generator
- `dev/screenshots/seed_demo.py`, `dev/screenshots/shoot.cjs` — screenshot pipeline
- `design-notes/REPO_GRAPH.md` — repository structure
- `ui-change-review` skill — contrast audit and screenshot procedure
