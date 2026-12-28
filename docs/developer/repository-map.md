# Repository map

```text
resoFlow/
├── backend/                 FastAPI app, workers, migrations, tests (Python 3.13, uv)
│   ├── app/
│   │   ├── main.py          API application
│   │   ├── celery_app.py    Celery app and queue routing (chemex, peakfit, stats, processing)
│   │   ├── models.py        SQLAlchemy models: User, Project, Spectrum, Job, Analysis
│   │   ├── schemas.py       Pydantic schemas
│   │   ├── security.py      JWT authentication
│   │   ├── features.py      Feature flags read from the environment
│   │   ├── cli.py           Admin CLI (rebuild-bundles)
│   │   ├── routers/         HTTP only; deps.py holds ownership-checked fetchers
│   │   └── services/
│   │       ├── fitting/     ChemEx jobs, builders, launchers, parsers, relaxation fits
│   │       ├── inspection/  Pick CEST one-state fit, CPMG screening, CEST masks
│   │       ├── results_bundle/  Ingest, schema, fingerprint, store
│   │       ├── reporting/   Report model, figures, templates, uncertainty, kinetics
│   │       ├── export/      ZIP archive and plot export
│   │       ├── sdm/         Spectral density mapping
│   │       ├── structure/   ViewSpec, mapping, metrics, script exporters
│   │       ├── processing/  Raw Bruker data to spectra: runs, spex, NMRPipe jobs
│   │       ├── spectrum/    Spectrum plotting
│   │       ├── path_utils.py, json_sync.py, project_settings.py
│   ├── migrations/          Alembic
│   └── tests/               pytest suites, fixtures and golden files
├── resoflow/                The ChemEx library facade and engine
│   ├── chemex_api/          spec, session, fit, simulate, results, roles, defaults, compat, plugins
│   ├── chemex_plugins/      cpmg_15n_rc
│   ├── engine/              python -m resoflow.engine {version, validate, run}
│   ├── progress/            Progress event stream
│   └── preflight.py         Parameter-sharing preflight
├── frontend/                React 19 SPA (Node 24, npm)
│   ├── src/
│   │   ├── pages/           Route-level pages
│   │   ├── components/      *AnalysisManager.tsx hold the state of each analysis; their tabs are in relaxation/, sdm/, cest/, cpmg/, exchange/ and, shared, chemex/; also analysis/, icons/, methods/, parameters/, structure/, processing/, review/
│   │   ├── lib/             Pure logic: TOML codecs, method grammar, spin-system keys, viewSpec, colour resolver
│   │   ├── hooks/           Data hooks
│   │   ├── context/         Auth, Runs and Theme contexts
│   │   ├── plugins/         ExperimentPlugin registrations (cest, cpmg, exchange)
│   │   └── services/api.ts  The only HTTP client
│   └── vendor/              The spex viewer package, pinned to the server's commit
├── containers/              Containerfiles, Caddyfile, build.sh
├── deploy/                  Installers, service units (quadlet, systemd, macos, windows), backup, bundle
├── dev/                     Contrast audit, screenshot tooling
├── docs/                    This documentation
├── scripts/                 One-off maintenance scripts
└── .claude/skills/          Task instructions for coding agents
```

## Where to start for common tasks

| Task | Start in | Skill |
| --- | --- | --- |
| Add an API endpoint | `backend/app/routers/`, `services/` | `api-endpoint` |
| Change the database schema | `backend/app/models.py`, `backend/migrations/` | `db-migration` |
| Change method or parameter TOML | `services/fitting/method_emitter.py`, `frontend/src/lib/methodToml.ts` | `method-toml-change` |
| Change how ChemEx output is read | `services/fitting/chemex_output/` | `chemex-output-parser-change` |
| Change a report | `services/reporting/templates/` | `report-template-change` |
| Add an experiment | `resoflow/chemex_plugins/`, `chemex_registry.py`, `frontend/src/plugins/` | `add-experiment-module` |
| Change the structure viewer | `services/structure/`, `frontend/src/components/structure/` | `structure-viewer-change`, `structure-export-scripts` |
| Fetch server data in the UI | `frontend/src/services/api.ts`, `hooks/` | `frontend-server-state` |
| Review a UI change | | `ui-change-review` |
| Release | `CHANGELOG.md`, `containers/`, `deploy/` | `release` |
