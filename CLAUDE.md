# resoFlow
NMR relaxation/exchange analysis. React SPA → FastAPI → Celery → ChemEx engine (a `local` child process or an ephemeral Podman container, chosen by a launcher). Detail: `design-notes/REPO_GRAPH.md`.

## Map
`backend/app/`: `main.py` API · `celery_app.py` worker (queues chemex/peakfit/stats/processing) · `models.py` User/Project/Spectrum/Job/Analysis/PathGroup/PathGrant/PathAuditEvent/ProcessingRun · `security.py` JWT (`token_version` revocation)
`routers/` HTTP only, `deps.py` = ownership + `PathAuthContext` fetchers · `services/` fitting (`config_paths.py` confines ChemEx configs; `cluster_surfaces.py` rebuilds data and model of a saved peak fit), reporting, export, `path_auth`, `path_utils`, `json_sync`
`services/processing/`: raw Bruker → spectrum: `runs.py` (state) · `recipe.py` (allowed form values) · `spex_server.py` (spex writes and checks scripts and serves the viewer, in the API) · `reuse.py` (values of one run for others) · `acquisition.py` (transform flags and carrier from the raw data) · `phasing.py` (P0 of both axes) · `replacement.py` (a new run's spectrum for an existing one) · `records.py` (for reports) · `engine.py` (NMRPipe container) · `tasks.py`
`services/structure/`: `view_spec.py` (versioned ViewSpec + migration) · `mapping.py` · `metrics.py` · `exporters/` (payload → pymol/chimerax/csv/bfactor/bundle, `colors.py`, `camera.py`, `palettes.py`)
`frontend/src/`: `pages/` · `components/` (`*AnalysisManager.tsx` hold state and requests; their tabs are in `components/{relaxation,sdm,cest,cpmg,exchange}/`; the header, step bar, summary cards and residue table shared by every analysis page and `pages/SpectraAnalysis.tsx` are in `components/analysis/`, the results layout and plots shared by CEST, CPMG and Combined in `components/chemex/`, and custom theme-aware NMR SVG icons + `IconTile` in `components/icons/`) · `components/{structure,processing,peakfit}/` · `lib/` pure logic + TOML codecs + `viewSpec`/`structureViewer`/`legend` · `context/` state · `plugins/` experiments
`containers/` images+Caddy · `deploy/` installers · `backend/migrations/` Alembic · `.github/workflows/ci.yml`

## Stack
Python 3.13 + **uv**: FastAPI, SQLAlchemy 2, Celery+Redis, Postgres, chemex, lmfit, nmrglue, WeasyPrint, Jinja2, matplotlib.
Node 24 + **npm**: React 19 TS, Vite, Tailwind, Plotly, axios, Vitest, **molstar 5.x** (lazy chunk).

## Commands
```bash
./start_apps.sh   # ./dev.sh streams logs; ./stop_apps.sh [--all]
cd backend;  uv sync; uv run alembic upgrade head; uv run pytest
             uv run uvicorn app.main:app --reload
             uv run celery -A app.celery_app worker -Q chemex,peakfit,stats,processing,celery
cd frontend; npm run dev  # also: lint, test (vitest), build

uv run --project scripts/docs zensical build --strict   # docs site; then scripts/docs/check_links.py
PYTHONPATH=backend uv run --project backend python scripts/docs/export_openapi.py && python3 scripts/docs/generate_rest_api_page.py   # after route/schema changes
python3 dev/contrast_audit.py [--fix] [files...]   # WCAG AA; no files = the whole app
RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py
pymol -cq view.pml ; chimerax --nogui --exit --script view.cxc   # export smoke (optional)
```
Web :5173 (proxies /api,/auth→:8000) · PG :5433 · Redis :6380
Deployed stack: `./containers/build.sh && resoflow restart` (Podman; `restart` recreates containers so new images take effect). Unit, mount or `resoflow.env` template changes also need `deploy/install.sh` re-run (`docs/administration/updating.md`).

## Invariants
- UUIDs not PKs in URLs; routes are `/api/projects/{project_uuid}/…`; fetch via `routers/deps.py` (enforces ownership + `PathAuthContext`), never inline queries. In `RESOFLOW_PATH_SCOPING_MODE=multi_user`, superusers have **no** dataplane override.
- Routers thin: logic in `services/`; long work → Celery task routed in `celery_app.py`.
- Paths cross a container boundary — use `path_utils`; all filesystem access goes through `path_auth.py` (`PathGrant` + `O_NOFOLLOW`/`dir_fd` helpers + `SENSITIVE_PATTERNS`).
- Security baselines: `allow_pickle=False` for `.npz` loads (no `pd.read_pickle`), HTML-escape report inputs + WeasyPrint `_make_safe_url_fetcher`, report `<iframe>` without `allow-scripts`, bounded chunk uploads, sanitized HTTP 500 responses, domain-separated `jti` export tokens, and `--network=none --cap-drop=ALL --security-opt=no-new-privileges` on ephemeral ChemEx containers.
- User-supplied ChemEx configs go through `confine_config_paths` on save, load and run; open project files with `open_project_file`/`open_beneath` and run dirs with `authorized_run_dir`, never plain `open`.
- Account events (sign-in, password, admin rights) are audited with `record_audit_event`; anything that changes a password bumps `token_version`.
- Every pod container drops all capabilities; only `web-entrypoint.sh` decides whether proxy headers are trusted. Unit changes go in `deploy/quadlet`, `deploy/systemd` **and** `deploy/macos` (`test_deploy_scripts.py`).
- Processing scripts are written by spex from form values and stored in the DB; never accept, edit or run script text from a client or from the run folder. `frontend/vendor/` spex viewer and the server in `containers/images.env` are the same commit. NMRPipe is downloaded at image build: never add it to the source, the bundle or a registry.
- No per-user resource limits: a deliberate choice, do not add them. Accepted risks live in `docs/administration/security-risks.md`; update it when one is added or fixed.
- Dual-write DB + `project.json` (`json_sync.py`); results at `<project>/{cest,cpmg}_fitting/<uuid>/Output`.
- Uncertainty precedence GRID→RESAMPLED→COVARIANCE→NONE, via `UncertaintyResolver`.
- Residue keys via `SpinSystemKey` (mirror `lib/spinSystem.ts`), never string-compared.
- TOML is the ChemEx contract: `method_emitter.py` ↔ `lib/methodToml.ts`, keep in sync.
- Frontend state = React Context only (Auth/Runs/Theme); HTTP via `services/api.ts`.
- `PascalCase.tsx`, `camelCase.ts`, colocated `*.test.ts(x)`; `snake_case.py`, `tests/test_*.py`.
- New experiments register an `ExperimentPlugin`, never branches in shared components.
- Pages load through `lib/lazyPage.tsx` (only sign-in, registration and dashboard are eager); copy with `CopyButton`/`copyText`, never `navigator.clipboard` (absent over plain HTTP); every page calls `usePageTitle` and adds no second `<main>`.
- The open step or tab of a page is in its link: `useStepInLink` (`?tab=`), or `readLinkParam`/`writeLinkParam` of `lib/pageLink.ts`, never a plain `useState`. A link can open a step before the saved setup has loaded, so a step that takes first values from it is drawn only afterwards (`LoadingSetup`).
- Repeated requests go through `usePolling` (pauses in hidden tabs); Enter/Escape in text fields first check `isComposing(e)`.
- Dialogs are `components/ModalDialog.tsx` (native `<dialog>`), never `fixed inset-0` overlays, which would sit behind an open one, unusable; first focus is `data-autofocus`, not `autoFocus`.

## Structure viewer invariants
- **ViewSpec is canonical.** It is persisted per project (`projects.settings.structure_viewer.view_spec` + `saved_views`); the flat `ViewerSettings` the components read is *derived* via `settingsFromViewSpec`. Never persist both shapes; legacy flat keys are migrated on read only.
- **One colour scale.** `lib/structureViewer.resolveColorSpec` (frontend) and `services/structure/exporters/colors.py` must agree; goldens pin the scripts. Every view (3D, chart, track, legend, exports) goes through the resolver — no ad-hoc ranges.
- **Exports are literal.** One line per residue, no runtime data structures; the bundle ships the structure so scripts run unmodified.
- **JSON columns** (`Project.settings`): assign a *fresh dict* and `flag_modified(project, "settings")`. In-place mutation plus reassigning the same object is invisible to SQLAlchemy and silently never persists.
- **Load-once effects.** A hook effect must not depend on a callback whose identity changes with loaded data (it re-runs the fetch forever). Settings/mapping code splits mount effects from data-dependent ones.
- **Text contrast.** Bare Tailwind text tokens apply in both themes and must pass AA in both; run `dev/contrast_audit.py --fix` (it emits `text-… dark:text-…` pairs) and keep it at 0 failures.

## Skills
`.claude/skills/` — `api-endpoint`, `db-migration`, `method-toml-change`, `chemex-output-parser-change`, `report-template-change`, `add-experiment-module`, `ui-change-review`, `structure-viewer-change`, `structure-export-scripts`, `frontend-server-state`, `repo-map-update`, `docs-page`, `release`.
