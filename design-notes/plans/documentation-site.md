# resoFlow documentation plan (Zensical)

Dec 11, 2026 · @Debadutta

## Summary and goals

The plan is a Zensical site built from `docs/` in the resoFlow repo and published to GitHub Pages. It splits today's 653-line README and 482-line user guide into 65 written pages plus 29 generated experiment pages, in seven sections. Writing proceeds in six phases, each ending at a gate, and no code is written until the open decisions below are settled.

The site should let each reader do one thing without reading source code:

- **Lab scientist:** create a project, fit CPMG or CEST data with ChemEx, judge the result, and export a report.
- **Scientist choosing settings:** understand what each experiment, parameter, bound, fitting step and uncertainty method means, through concept pages and parameter-setting guides.
- **Lab admin:** install, update, back up and troubleshoot on Linux, macOS or Windows (WSL 2), including air-gapped machines.
- **Contributor (human or AI agent):** learn the architecture and its invariants, and add an experiment module without breaking the TOML contract.

The docs must also stay true as the app changes: every TOML example is pinned by an existing contract test, generated pages come from the code, and CI builds the site on every pull request.

Out of scope: changes to application code, and rewriting the design plans in `docs/plans/`.

## What resoFlow is today

resoFlow is a self-hosted, multi-user web app (GPL-3.0). A React 19 front end talks to a FastAPI back end with 156 HTTP routes in 17 router modules. Celery workers on Redis run long jobs, and Postgres holds state. ChemEx 2026.9.2 now runs as a library through `resoflow.chemex_api` and `resoflow.engine`, started by a launcher: `local` or `podman` work today, and `slurm` is a stub.

The repo already holds much of the raw material. Most of it needs restructuring, not new writing.

| Area | Where it lives now | State | What the docs need |
| --- | --- | --- | --- |
| Install, update, backup | README (about 500 of its 653 lines) | Detailed and current | Split into Administration pages, one per platform and task |
| Peak fitting, relaxation, dashboard, projects | `docs/user-guide.md` | Short but adequate | Move into User guide pages and add screenshots |
| Spectral density mapping | `docs/user-guide.md` (about 180 lines) | Detailed, includes theory | Split into a how-to page and a Concepts page |
| Structure viewer | `docs/user-guide.md` (about 150 lines) | Detailed | Move as is and add screenshots |
| CPMG and CEST workflows | `docs/user-guide.md` (about 20 and 10 lines) | Thin; the UI has 40 Methods and 16 Parameters components | Largest writing gap: Parameters, Methods, Results pages |
| Experiment modules | `MODULE_METADATA` in `chemex_registry.py`: 29 modules (18 CPMG, 9 CEST and D-CEST, 2 relaxation), each with a display name, description and ChemEx docs link | Data only | Generate one reference page per module |
| Method and parameter TOML | 13 method examples in `backend/tests/fixtures/method_contract/docs_examples/`, plus parameter contract fixtures | Already contract-tested by backend and frontend | Include verbatim in reference pages |
| Architecture and invariants | `CLAUDE.md`, 13 skills in `.claude/skills/` | Written for agents, terse | Expand into Developer pages |
| Design plans | `docs/plans/` (3 files, 1,599 lines), `docs/reporting/weasyprint-design.md` | Internal working notes | Keep out of the public nav (decision below) |
| Python API | `resoflow/` (54 of 73 public definitions have docstrings); `backend/app/services` (514 of 854) | Partial | API reference for `resoflow/` only, at first |
| Screenshots | `dev/screenshots/seed_demo.py` and `shoot.cjs`, light and dark | Working pipeline, no images committed; the seed script loads the \`cest\_15n\` fixture | `shoot.cjs` for every UI page, on the published demo project |
| Fixture data | ChemEx baseline fixtures for `cest_15n` (B1 13 Hz and 26 Hz) and `cpmg_15n_ip` (500 and 800 MHz) | Test inputs; not cleared for distribution | Stay in tests only: not on the site, not as downloads, not in screenshots or figures |
| Releases | No git tags; frontend `0.0.0`, backend `0.1.0` with a placeholder description; 24-line CHANGELOG | None yet | A version number the site can show |

The repo has no docs-site configuration yet. The `docs-page` skill says so explicitly.

## Audiences

The site has four audiences. Each has its own entry page, and navigation is built around those entry points, not around the code layout.

| Audience | Typical person | What they need first | Entry page |
| --- | --- | --- | --- |
| Lab scientist | Graduate student or postdoc with CPMG or CEST data | A working first fit, then one how-to page per tab | Get started → Walkthrough: first CPMG fit |
| Method-minded scientist | PI, reviewer, or a user choosing kinetic models and bounds | What resoFlow computes, how uncertainty is chosen, how to reproduce a run | Concepts → Chemical exchange in NMR |
| Lab admin | The person who installs and maintains it, possibly on an air-gapped workstation | Platform-specific install, update and backup steps | Administration → Requirements |
| Contributor | Developer, ChemEx collaborator, or an AI coding agent | Architecture, invariants, the TOML contract, how to add an experiment | Developer → Architecture |

Two style rules follow from this. User-guide pages stay task-first and keep theory to one line plus a link to Concepts. Concepts pages explain the science once and link back to the tab where each setting is made.

## Information architecture

The site has seven top-level tabs, organised by reader and by kind of page: walkthroughs, how-to, explanation and reference. Get started is the default landing path for new users.

&#91;embedded content: site map · 7 top-level sections\]

Each box is a top-level tab; the page list for each is in the content plan below. Home sits above all seven, and the changelog, citing page and roadmap sit under Reference.

## Page-by-page content plan

The site has 65 written pages and 29 generated ones. P0 pages are needed for the first public launch, P1 follows soon after, and P2 is nice to have. "New" means no usable source text exists.

### Home and Get started (walkthroughs)

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Home | What resoFlow does, a screenshot, links into the four entry points, how to cite | README intro and Core features | P0 |
| Quick install | One path only: a Linux workstation with Podman 5 and the default options; links to other platforms | README Installation, steps 1–2 | P0 |
| Walkthrough: first CPMG fit | The reader's own data: what spectra and metadata to have ready, create a project, import, inspect dispersion, run a two-step method, read results | New | P0 |
| Walkthrough: first CEST fit | The same arc for the reader's CEST data at one or more B1 fields, including Pick CEST | New | P1 |

### User guide (how-to, one page per screen or task)

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Accounts and signing in | Registration, admin approval, passwords | User guide | P0 |
| Dashboard | Active runs, recent analyses, cancelling | User guide | P1 |
| Projects and spectra | Create, import, file browser, Bruker pdata and NMRPipe `.ft2`, B0 extraction, `project.json` | User guide, README | P0 |
| Peak fitting | Clustering, lineshapes (Gaussian, Lorentzian, pseudo-Voigt, PV-PV), re-clustering, logs | User guide | P0 |
| Relaxation (R1, R2, hetNOE) | Decay fitting and statistics | User guide | P1 |
| Spectral density mapping | Inputs, hetNOE filter, exclusions, PDF report, experimental R\_ex correction | User guide (procedural parts) | P1 |
| CPMG analysis | Experiments tab, Inspect Dispersion, global vs individual fits, save and run | User guide, new | P0 |
| CEST analysis | Experiments, Pick CEST, profile filters, seeding from a previous run, "picks moved" resync | User guide, new | P0 |
| Parameters tab | Starting values, bounds, global parameters, inherit and import, resync, TAUC estimator, ChemEx defaults | New; `docs/plans/parameters-tab-chemex-2026.09.md` for facts | P0 |
| Methods tab | Steps, roles, selectors, constraints, grid and DE search, statistics, templates, science checks, TOML preview | New | P0 |
| Running and monitoring fits | Run, stop, live logs, progress, status badges, "config changed since last run" | User guide, new | P0 |
| Results and statistics | Parameter table, sparklines, grid landscape, MC, bootstrap and MCMC views, method comparison, residue browser, "use fitted as starting" | User guide, new | P0 |
| Structure viewer | Upload, mapping, colour scales, linked views, saved views, PyMOL, ChimeraX and B-factor export | User guide | P1 |
| Reports and export | PDF report, reproducible ZIP archive, plot export | User guide, new | P0 |

### Concepts (explanation)

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Chemical exchange in NMR | Two-state exchange, kex, pB, Δω, timescales, what each experiment is sensitive to | New | P0 |
| CPMG relaxation dispersion | R2,eff vs νCPMG, what the curve shape says, multi-field data | New | P1 |
| CEST and D-CEST | Saturation profiles, B1 fields, major and minor dips | New | P1 |
| How ChemEx models the data | Bloch–McConnell equations, kinetic models (two-state, three-state, binding), what resoFlow adds around ChemEx | New; links to ChemEx docs | P1 |
| Choosing starting values and bounds | Parameter-setting guide: which parameters to fix, share or fit; sensible ranges; seeding from profiles | New; parameter-tab plan | P0 |
| Fitting strategy | Multi-step methods, grid then fit, differential evolution, global vs per-residue fits | New | P0 |
| Uncertainty | Covariance, Monte Carlo, bootstrap, MCMC; resoFlow's precedence GRID → RESAMPLED → COVARIANCE → NONE; the ChemEx 2026.9 change to reduced χ² scaling | CLAUDE.md, CHANGELOG, new | P0 |
| Relaxation and spectral density theory | J(0), J(ωN), J(0.87ωH), the rigid-rotor line, tumbling time, the cost of the approximation | User guide (theory parts) | P1 |
| Reproducibility and provenance | Results bundle, fingerprints, run inputs, ChemEx version pinning, reading older 2026.6 runs | CHANGELOG, `docs/plans/chemex-2026.9-library.md` | P1 |

### Experiments (generated reference)

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Experiments index | One table of all 29 modules: family, probe, observed nucleus, link | `MODULE_METADATA` | P0 |
| One page per module (29) | Description, required data and spin-system format, default carrier and sanity range, Δω warning threshold, link to the ChemEx page, resoFlow-specific notes | `MODULE_METADATA` and the ChemEx schema introspection | P1 |
| `cpmg_15n_rc` | resoFlow's own relaxation-compensated 15N CPMG plugin, with its derivation | `resoflow/chemex_plugins/cpmg_15n_rc.py`, new | P1 |

### Administration

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Requirements | Platform matrix, Podman versions, disk, network | README | P0 |
| Install on Linux | subuid setup, Quadlet vs systemd, linger | README | P0 |
| Install on macOS | Podman machine, launchd, the macOS limits | README | P0 |
| Install on Windows (WSL 2) | WSL prep, PowerShell wrapper and parameter map, networking | README | P0 |
| Offline and air-gapped install | Building and using the offline bundle, static Podman | README | P0 |
| Installer options and first admin | Interactive prompts, all flags, creating the superuser | README | P0 |
| Managing the service | The `resoflow` command, raw systemd and launchd commands, the XDG\_DATA\_HOME trap | README | P0 |
| Extra browsable directories | `resoflow-browse-roots`, the two-halves rule | README | P0 |
| Users and approvals | Approval gate and admin console | User guide | P1 |
| Configuration and feature flags | Every environment variable, experimental flags | README, code | P0 |
| Execution backends | Local vs Podman launcher, worker and thread settings, HPC (planned) | New; launcher code | P1 |
| Updating and disk cleanup | Standard, config-changing and air-gapped updates; image pruning | README | P0 |
| Backup, restore and uninstall | Nightly dump, data directory archive, purge warning | README | P0 |
| Troubleshooting | Symptom table, logs, healthcheck | README | P0 |

### Developer

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Architecture | Components, queues, job lifecycle, data on disk (diagrams) | README, CLAUDE.md | P1 |
| Repository map | What lives where | CLAUDE.md | P1 |
| Development setup | uv, npm, `start_apps.sh`, ports, first admin | README | P1 |
| Conventions and invariants | Every rule in CLAUDE.md, with the reason for each | CLAUDE.md | P1 |
| Adding an experiment module | `ExperimentPlugin`, backend builder, registry entry, tests | `add-experiment-module` skill | P1 |
| TOML contract | `method_emitter.py` ↔ `methodToml.ts`, golden examples | `method-toml-change` skill | P1 |
| ChemEx integration | `chemex_api`, `engine`, launchers, progress events | Library plan | P2 |
| Results bundle and output parsing | `chemex_output/`, `results_bundle/`, lazy migration | Parser skill, library plan | P2 |
| Reporting pipeline | WeasyPrint templates, figures, number formatting | `docs/reporting/weasyprint-design.md` | P2 |
| Structure viewer internals | ViewSpec, the shared colour resolver, exporters and goldens | Structure-viewer skills and plan | P2 |
| Testing | pytest, vitest, golden files, export smoke tests, contrast audit | README, CI workflow | P1 |
| Contributing and releases | Branches, commits, PR checklist, release steps | `release` skill | P1 |
| Python API reference | `resoflow.chemex_api`, `resoflow.engine`, `resoflow.preflight` via mkdocstrings | Docstrings | P2 |
| REST API reference | All 156 routes from the FastAPI OpenAPI schema | OpenAPI export | P2 |

### Reference

| Page | Covers | Built from | Priority |
| --- | --- | --- | --- |
| Method TOML reference | Grammar, v1 vs v2 steps, all 13 pinned examples | Contract fixtures | P0 |
| Parameter TOML reference | Value forms, `[GLOBAL]` precedence, bounds, exclusions | Contract fixtures, parameter-tab plan | P0 |
| Project layout and files | Project directory, `project.json`, `{cest,cpmg}_fitting/<uuid>/Output`, bundle contents | CLAUDE.md, code | P1 |
| Environment variables | Complete table with defaults | Code, README | P0 |
| Command-line reference | `install.sh` flags, `resoflow` subcommands, `resoflow-browse-roots`, `create_superuser.py`, `app.cli` | README, scripts | P1 |
| Glossary | kex, pB, Δω, νCPMG, B1, R2,0, χ²red and others, also shown as hover tooltips site-wide | New | P0 |
| Changelog | Rendered from `CHANGELOG.md` | Include | P0 |
| Citing resoFlow | How to cite resoFlow, ChemEx and the methods used | New | P0 |
| Roadmap | Planned: NMRPipe processing module, multi-experiment fits, HPC launcher, NMRbox deployment | New | P2 |

## Zensical setup decisions

Use native `zensical.toml`, pin Zensical exactly, and stay within its supported-plugin list. Zensical is still pre-1.0 (0.1.6, released 8 December 2026, Python 3.11 or later), and it silently ignores configuration for plugins it does not support.

| Topic | Choice | Reason |
| --- | --- | --- |
| Config format | `zensical.toml` at the repo root | Native format; no mkdocs.yml to migrate later |
| Source folder | `docs/` (current files reorganised into section folders) | Keeps docs beside the code they describe |
| Python environment | A separate small uv project for docs (Zensical and mkdocstrings-python only) | Keeps the docs build free of ChemEx, WeasyPrint and Postgres dependencies; mkdocstrings reads source statically |
| Version pin | Exact pin, bumped deliberately in its own pull request | Pre-1.0 releases can change behaviour |
| Navigation | Explicit nav in the config; top-level tabs for the seven sections; section index pages | Order follows the reader's journey, not the file tree |
| Theme | Light and dark palette with a toggle, matching the app; resoFlow logo and favicon from `frontend/public/` | Screenshots exist in both themes |
| Theme features | Navigation tabs, sections and indexes; search suggestions; code copy; linked content tabs; edit-this-page links | Linked tabs keep the Linux, macOS and Windows choice in sync across install pages |
| Maths | `pymdownx.arithmatex` (enabled by default) | Bloch–McConnell, spectral density and χ² formulas in Concepts |
| Content extensions | Admonitions, details, tabbed, superfences with Mermaid, snippets, attr\_list, abbr, def\_list, tasklist, footnotes | Callouts for experimental features; OS tabs; diagrams; included fixtures; glossary tooltips; citations |
| Glossary tooltips | One abbreviations file appended to every page through snippets | kex, pB and Δω explained on hover everywhere |
| Images | glightbox (supported since 0.0.35) for click-to-zoom screenshots; `#only-light` and `#only-dark` image variants | Dense UI screenshots need zoom |
| Page dates | git-revision-date-localized (since 0.1.3) | Readers can see which pages are stale; needs full git history in CI |
| API reference | mkdocstrings with the Python handler (preliminary since 0.0.11: backlinks are not supported yet) | Only for `resoflow/`; see open decisions |
| REST API | A static page that renders an exported OpenAPI schema | Native OpenAPI support is on Zensical's roadmap but not shipped |
| Generated pages | A pre-build script writes the experiment pages; it runs before `zensical build` | Zensical does not support the gen-files plugin or MkDocs hooks |
| Other plugins | redirects (old README anchors), llmstxt (an agent-readable index), offline (for docs inside air-gapped installs), social cards later | All on the supported list |
| Versioning | One "latest" site until the first tagged release; mike later if needed (it works only through a compatible fork) | No releases exist yet |

## Keeping docs honest

Every fact that the code can check should come from the code or be tested against it. The repo already does this for method TOML, so the docs extend that pattern.

| What could drift | Mechanism | Status |
| --- | --- | --- |
| Method TOML examples | Include the emitted fixtures from `docs_examples/emitted/` with snippets, never pasted copies | Tests exist: `test_method_docs_examples.py`, `docsExamples.contract.test.ts` |
| Parameter TOML examples | Include from `parameter_contract` fixtures the same way | Tests exist: `test_parameter_contract.py`, `parameterToml.contract.test.ts` |
| Experiment pages | Generated from `MODULE_METADATA` at build time | New generator |
| Environment variables | A test that lists every `RESOFLOW_*` name read in the code and fails if the reference page lacks one | New test |
| Installer flags | A test that compares `install.sh --help` with the CLI reference | New test |
| Broken links and anchors | Build in CI and fail on warnings; add a link checker if the build does not cover anchors | New CI job |
| Screenshots | Regenerated from a manifest with the existing seed and shoot scripts | Script exists |
| Pages that need updating with a change | A "docs impact" box in the pull-request template; the `docs-page` skill names the page for each area | New |

The agent tooling needs the same update. The `docs-page` skill and `CLAUDE.md` should point to the new site layout, the build command and the nav rule. The skill's image syntax (`{: .light-only }`) should change to the theme's `#only-light` convention.

## Screenshots, figures and media

Screenshots come from a demo project with published data (doi.org/10.1021/jacs.5c02057), processed from the raw data in resoFlow. `shoot.cjs` captures the views listed in `dev/screenshots/docs-shots.json` in light and dark themes. The raw data are not distributed.

`seed_demo.py` builds its project from the `cest_15n` fixture, which is not cleared for distribution. Its screenshots are for reviewing changes, never for the site.

- **One manifest.** `docs-shots.json` lists every view of the site, so one command regenerates all images, or some of them with `--only`.
- **Naming.** `<page>-<view>-light.png` and `-dark.png` under `docs/assets/screens/`, shown with `#only-light` and `#only-dark`.
- **When to regenerate.** Before each release and after UI changes to a tab, not on every pull request, to avoid binary churn in git.
- **Size.** A fixed 1440-wide viewport, cropped to the element named in the manifest; the optimize plugin compresses the images (it needs `pngquant` on the build machine).
- **Diagrams.** Mermaid for the architecture, the job lifecycle and the analysis workflow, so they stay editable in Markdown.
- **Science figures.** Dispersion curves and CEST profiles for Concepts pages, simulated with ChemEx from stated parameters, with the script kept in the repo; never from the fixtures.
- **Short recordings.** Optional and P2: a few GIFs for the Methods tab, where order of clicks matters.

## Build, deploy and CI

The site builds on every pull request and deploys to GitHub Pages from `main`. Zensical has no `gh-deploy` command, so deployment uses GitHub's Pages actions.

1. **Local writing.** `zensical serve` previews with live reload; `zensical build` writes `site/` (added to `.gitignore`).
2. **Pull requests.** A new `docs` job in `.github/workflows/ci.yml` runs the experiment-page generator, then the build. Warnings fail the job. It checks out full history so page dates are correct.
3. **Main branch.** The same job uploads `site/` as a Pages artifact and deploys it. The site URL is an open decision.
4. **Inside the app (phase 5).** Build the site into the `resoflow-web` image and serve it at `/docs` through Caddy, with the offline plugin enabled. Air-gapped labs then get the docs with the offline bundle, and each tab can link to its own help page.
5. **Release.** The `release` skill gains one step: check that the changelog page and the version shown on the site match the tag.

## Gaps and inconsistencies to resolve first

The audit found ten places where the current docs disagree with the code or with each other. Each needs a decision or a one-line fix before its text moves into the new site, or the site will copy the error.

| Issue | Where | Proposed resolution |
| --- | --- | --- |
| Says ChemEx always runs in ephemeral Podman containers; the code picks a launcher (`RESOFLOW_LAUNCHER`, else `podman` when `RESOFLOW_USE_CONTAINER` or `RESOFLOW_SELINUX_MOUNT` is set, else `local`) | README architecture; user guide CPMG and CEST sections | Describe the engine and the launcher choice; state which one the installer configures |
| Nine variables read in the code are missing from the configuration table: `RESOFLOW_LAUNCHER`, `RESOFLOW_USE_CONTAINER`, `RESOFLOW_CHEMEX_WORKERS`, `RESOFLOW_CHEMEX_NATIVE_THREADS`, `RESOFLOW_ENABLE_STRUCTURE_VIEWER`, `RESOFLOW_SELINUX_MOUNT`, `RESOFLOW_KEEP_IMAGES`, `RESOFLOW_IMAGE_CLEANUP`, `PROJECTS_STORAGE_PATH` | README Configuration | Complete the reference page and add the test from "Keeping docs honest" |
| Troubleshooting row says "Podman 4.0 or higher is required" and to avoid Ubuntu 22.04; the installer now requires 3.4 and the prerequisites support 22.04 | README Troubleshooting | Replace with the installer's current message |
| Project index called `resoFlow.json`; the code writes `project.json` | README Architecture | Use `project.json` |
| `docs/REPO_GRAPH.md` is referenced but does not exist | `CLAUDE.md`, `docs-page` skill | Create it as the Repository map page, or drop the reference |
| Skill says no docs site exists; light and dark image syntax differs from the theme's | `docs-page` skill | Rewrite the skill when the site lands |
| `SlurmLauncher` raises NotImplementedError | `launchers/slurm.py` | Mark HPC as planned, on the Roadmap page only |
| No version: no git tags, frontend `0.0.0`, backend `0.1.0` with "Add your description here" | `package.json`, `pyproject.toml` | Choose a version scheme before launch |
| CPMG and CEST guides are thin relative to the UI | `docs/user-guide.md` | The P0 writing in the content plan |
| Voice differs: the guide uses "you can", the skill asks for imperative mood | Guide vs `docs-page` skill | Adopt imperative mood for how-to pages and second person for Concepts |

Experimental and feature-flagged items (spectral density R\_ex correction, the structure viewer flag) get a standard "Experimental" callout naming the variable that enables them.

## Phased plan

Work runs in six phases. Migrating existing text comes before new writing, so a usable site exists early. No dates are set; each phase closes on a checkable gate.

&#91;embedded content: roadmap · 6 phases, 6 gates\]

Phases 3 and 4 can run in parallel once phase 2 has passed its gate. Phase 0 is the only one that blocks on your answers:

- [x] Answer the open decisions
- [x] Agree the nav and the site address
- [x] Fix the ten gaps in README, user guide, CLAUDE.md and the docs-page skill
- [x] Scaffold zensical.toml, section folders and page stubs
- [x] Add the docs job to CI and confirm a green build

## Starting the first working session

Run phase 0 as one opencode session in the repo, on a new branch, with this plan saved as a file the agent can read. The session ends when the phase 0 checklist is done and a pull request is open.

**Before the session**

1. Answer the open decisions in this doc: type your choice into the Recommendation column, or leave the recommendation to accept it.
2. Download this doc as Markdown and save it as `docs/plans/documentation-site.md`. It moves with the other plans during phase 0.
3. Start from an up-to-date `main` with a clean working tree. After creating the branch below, unzip resoflow-docs.zip at the repository root: it adds zensical.toml, the drafted pages under docs/, and scripts/docs/.

**Start the session**

```bash
cd resoFlow
git switch main && git pull
git switch -c docs/zensical-site
opencode
```

The kickoff prompt points opencode at `CLAUDE.md` and the skills in `.claude/skills/` directly, so it does not depend on which instruction files opencode loads on its own.

**Kickoff prompt** (paste as the first message)

```text
Read docs/plans/documentation-site.md, CLAUDE.md and .claude/skills/docs-page/SKILL.md.
We are doing Phase 0 only. Work through the Phase 0 checklist in order and stop after each item to show me the diff.

Rules:
- Do not change application code: backend/app, frontend/src, resoflow/, containers/ and deploy/ stay untouched.
- Text-only fixes to README.md, docs/user-guide.md, CLAUDE.md and the docs-page skill are allowed, for the ten listed gaps only.
- Never copy, include or reference anything from backend/tests/fixtures in docs/, screenshots or figures. That data is not cleared for distribution.
- Use zensical.toml, a separate docs uv project with Zensical pinned to an exact version, and only plugins on Zensical's supported list.
- Drafted pages already exist (from resoflow-docs.zip). Keep their text; only scaffold, fix build errors, and leave every "Screenshot placeholder" block in place.
- Use the choices in the "Open decisions" table; ask me if any are unclear.

Finish with: zensical build passing locally, the docs CI job added, and a short list of what is left for Phase 1.
```

**During the session**

- Run `zensical serve`, open the preview and click through every tab.
- Check the nav against the site map above.
- Check that no file under `docs/` came from `backend/tests/fixtures/`.

**End of the session**

- Commit one checklist item at a time, open a pull request from `docs/zensical-site`, and tick the phase 0 checklist here.
- Start each later phase as a fresh session with the same prompt: change the phase name, and paste that phase's gate as the finish line.

## Open decisions

Eleven choices needed an answer before phase 0 ended. All eleven were accepted as recommended on Dec 11, 2026.

| Decision | Options | Recommendation | Accepted |
| --- | --- | --- | --- |
| Site address | GitHub Pages project URL, or a custom domain | Start on the Pages URL; add a domain later with a redirect | Pages URL: `https://debadutta-patra.github.io/resoFlow/`; a custom domain later |
| Design plans in `docs/plans/` and `docs/reporting/` | Leave them out of the site, or publish as Developer → Design notes | Move them to a folder outside the docs source; they contain open questions and "decisions I need from you" | Moved to `design-notes/`, outside `docs/` |
| README after the move | Keep as is, or shrink to an overview with links | Shrink to about 80 lines: what it is, a screenshot, quick install, links | Shrink in phase 1, once the site is published and can be linked |
| Versioning | One latest site, or versioned docs with mike | Latest only until tags exist | Latest only; mike again only when the first tag exists |
| Release version scheme | SemVer, or calendar versions like ChemEx (2026.9.2) | Calendar versions, to match ChemEx and make provenance obvious | Calendar versions (`YYYY.M.PATCH`). Not applied in phase 0: version bumping is phase 1 |
| Python API scope | `resoflow/` only, or `backend/app/services` too | `resoflow/` only; services docstrings are 60% complete and internal | `resoflow/` only |
| REST API page | Link to a running instance's `/docs`, or a static page from an exported schema | A static page, so readers need no running server | A static page; export in phase 1, the placeholder stays for now |
| Docs inside the app | Serve at `/docs` from the web image | Yes, in phase 5 | Yes, in phase 5 |
| Demo data for screenshots and figures | Profiles simulated with ChemEx, or wait for permission to use the fixtures | Simulate now; the docs ship no downloadable data, and walkthroughs use the reader's own spectra | Screenshots: the published demo project. Figures: simulated with ChemEx. Both follow the fixture rule below |
| Docs licence | Same GPL-3.0 as code, or CC BY 4.0 for prose | CC BY 4.0 for text and figures, stated in the footer | CC BY 4.0 for text and figures; the footer statement is phase 1 work |
| Writing voice | Imperative throughout, or by page type | Imperative for how-to and admin, plain second person for Concepts | Imperative for how-to and admin; plain second person for Concepts |

### Phase 0 amendments

Two rules changed while phase 0 ran. They override the mechanism named elsewhere in this document.

1. **Fixture data is not referenced from `docs/` at all.** The "Keeping docs honest" table proposed including the contract-tested TOML examples from `backend/tests/fixtures/method_contract/docs_examples/emitted/`. That conflicts with the distribution rule, so the pages no longer include or cite anything under `backend/tests/fixtures/`. The methods behind them are unchanged: the reference pages carry marked placeholders until docs-owned, test-pinned examples exist (phase 1), and the CI docs job fails if `docs/` references that directory.
2. **`docs/REPO_GRAPH.md` moves to `design-notes/REPO_GRAPH.md`.** It is committed there rather than kept gitignored, so `CLAUDE.md` and the skills resolve it on every clone. The public site's map stays at `docs/developer/repository-map.md`.

### Phase 5 amendment: the offline plugin

The plan asked for the in-app build to enable Zensical's `offline` plugin.
That plugin works by disabling directory URLs, so `/reference/citing/` becomes
`/reference/citing.html`. Shipping that as the published build breaks the
Pages URL scheme and every README link.

The in-app site is served over HTTP by Caddy, so it does not need `file://`
support; phase 5 therefore serves the normal build at `/docs`. If an
air-gapped lab needs documentation it can open from disk, that is a separate
offline artifact built for the bundle, not the image.

## Risks

The biggest risk is the UI changing under the docs: the Methods and Parameters tabs are being redesigned, and they are the largest P0 pages.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Methods and Parameters tabs still changing | Screenshots and steps go stale within weeks | Write those pages last in phase 2; screenshots regenerate from manifests; test-pinned TOML |
| Zensical is pre-1.0 | A version bump changes config or rendering | Exact pin; bumps in their own pull requests with a preview |
| Unsupported plugin set in config | Silently ignored, so a feature quietly disappears | Use only plugins on the compatibility list; check the built site, not just the build log |
| mkdocstrings support is preliminary | API pages lack backlinks or break on bumps | Keep the API reference small (P2) and outside the main reader path |
| Scientific errors in Concepts pages | Users choose wrong models or bounds | Cite ChemEx docs and primary papers; get one external NMR reviewer before launch |
| One maintainer | Writing stalls | Phases ship on their own; the `docs-page` skill lets agents draft pages for review |
| Shallow CI clones | Wrong "last updated" dates | Full-history checkout in the docs job |

Fixture data must not reach the site by accident. Screenshots show the published demo project and figures simulated data, and the docs CI job fails if any file under `docs/` comes from `backend/tests/fixtures/`.

## Sources

- [resoFlow repository](https://github.com/debadutta-patra/resoFlow) (main at commit 4880460)
- [Zensical roadmap](https://zensical.org/roadmap/)
- [Zensical: supported MkDocs plugins](https://zensical.org/compatibility/plugins/)
- [Zensical: mkdocstrings support](https://zensical.org/docs/setup/extensions/mkdocstrings/)
- [Zensical: Markdown extensions](https://zensical.org/docs/setup/extensions/about/)
- [Zensical: configuration compatibility](https://zensical.org/compatibility/configuration/)
- [zensical on PyPI](https://pypi.org/project/zensical/)
