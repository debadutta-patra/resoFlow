# Conventions and invariants

These rules come from `CLAUDE.md` at the repository root. Each one exists because breaking it caused, or would cause, a real bug. Keep them in every change.

## Backend

| Rule | Why |
| --- | --- |
| URLs use UUIDs, not primary keys: `/api/projects/{project_uuid}/…` | Sequential IDs leak counts and invite guessing |
| Fetch projects and analyses through `routers/deps.py`, never with inline queries | `deps.py` enforces ownership; an inline query skips it |
| Routers stay thin; logic lives in `services/` | Services are testable without HTTP |
| Long work becomes a Celery task routed in `celery_app.py` | Requests must return quickly; workers can be restarted |
| Paths that cross a container boundary go through `path_utils` | The host and the containers see the data directory at different paths |
| `fs.py` is limited to allowed roots and refuses `SENSITIVE_PATTERNS` | The file browser must not expose the rest of the host |
| Write the database and `project.json` together through `json_sync.py` | A project directory must be importable on its own |
| Results live at `<project>/{cest,cpmg}_fitting/<uuid>/Output` | Parsers, exports and imports rely on the layout |
| Uncertainty precedence is GRID → RESAMPLED → COVARIANCE → NONE, via `UncertaintyResolver` | Every number must state where its error came from, the same way everywhere |
| Residue keys go through `SpinSystemKey`, never string comparison | `G14N`, `14N` and `GLY14N` are the same residue |
| TOML is the ChemEx contract: `method_emitter.py` and `lib/methodToml.ts` must agree | The UI and the backend write the same files. See [TOML contract](toml-contract.md) |
| New experiments register an `ExperimentPlugin`; no experiment branches in shared components | Shared components stay generic. See [Adding an experiment module](adding-an-experiment.md) |

## JSON columns

`Project.settings` is a JSON column. Assign a **fresh dict** and call `flag_modified(project, "settings")`. Mutating in place and reassigning the same object is invisible to SQLAlchemy and silently never persists.

## Frontend

| Rule | Why |
| --- | --- |
| State is React Context only (Auth, Runs, Theme); HTTP goes through `services/api.ts` | One place for auth headers, errors and base URLs |
| A hook effect must not depend on a callback whose identity changes with loaded data | Otherwise the fetch re-runs forever. Split mount effects from data-dependent ones |
| Bare Tailwind text colours must pass WCAG AA in both themes | Run `python3 dev/contrast_audit.py --fix` and keep it at zero failures |
| A panel that is dark in both themes, such as a log, has the class `dark` | Its text then takes the colours of the dark theme; without it the text is dark on dark in the light theme |
| Column headers have `scope="col"`; one that sorts is a `components/SortableHeader.tsx` | Screen readers name the column of each cell, and sorting works from the keyboard |
| `public/theme.js` and `context/ThemeContext.tsx` decide the theme in the same way | The file runs before the first drawing, so the page does not flash. It cannot be part of `index.html`, because the content security policy forbids inline scripts |
| Pages other than sign-in, registration and the dashboard are imported through `lib/lazyPage.tsx` in `App.tsx` | An ordinary import puts Plotly back into the file that everyone downloads before signing in |
| Copy with `components/CopyButton.tsx`, or `copyText` in `lib/clipboard.ts` | `navigator.clipboard` does not exist over plain HTTP (`--lan`), so calling it directly fails there |
| A page names its tab with `usePageTitle`, has one `<h1>`, and adds no `<main>` inside `Layout` | Screen readers and people with many tabs rely on them; `Layout` already has the `<main>` |
| Anything that opens over the page and blocks it is a `components/ModalDialog.tsx`, never a `fixed inset-0` element | It is a native `<dialog>`: the browser holds the focus, handles Escape and puts it above everything else. A hand-made overlay stays behind an open dialog and cannot be used, and *Sign in again* must be able to cover every dialog |
| In a dialog, mark the first field, or *Cancel* where something is lost, with `data-autofocus` | React's `autoFocus` acts before the dialog opens and has no effect there |
| A shortcut that listens on `window` first checks `isDialogOpen()` in `lib/openDialog.ts` | Otherwise it changes the page behind an open dialog |
| Repeated requests use `usePolling` (or `afterDelayWhenVisible` in `lib/polling.ts`), never a bare `setInterval` | They pause in a hidden tab and catch up when it is shown |
| A text field that acts on Enter or Escape first checks `isComposing(e)` in `lib/composing.ts` | Input methods for Chinese, Japanese and Korean use these keys themselves |
| `scrollIntoView` takes its `behavior` from `scrollBehavior()` in `lib/motion.ts` | The reduced-motion rules in `index.css` cannot change it |
| Domain-specific NMR icons and the brand mark live in `components/icons/` (themed via `--icon-*` CSS variables in `index.css`, with `aria-hidden="true"` and `useId()` for `<defs>`) | One crisp vector set scales from 16 px sidebar links to 64 px empty states and adapts to both themes without `useTheme()` or raster `.webp` pairs |

## Structure viewer

| Rule | Why |
| --- | --- |
| The ViewSpec is canonical and persisted; the flat settings components read are derived from it | Persisting both shapes lets them disagree |
| One colour scale: `lib/structureViewer.resolveColorSpec` and `exporters/colors.py` must agree | The 3D view, chart, legend and exported scripts must show the same colours; golden files pin the scripts |
| Exported scripts are literal, one line per residue | PyMOL and ChimeraX must run them unmodified, with no Python |

See [Structure viewer internals](structure-viewer-internals.md).

## Naming

| Language | Files | Tests |
| --- | --- | --- |
| TypeScript | `PascalCase.tsx` components, `camelCase.ts` modules | Colocated `*.test.ts(x)` |
| Python | `snake_case.py` | `backend/tests/test_*.py` |

## Commit messages

Conventional commits with a scope: `feat(structure-viewer): …`, `fix(a11y): …`, `docs: …`, `chore(ci): …`.
