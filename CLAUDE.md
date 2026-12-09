# resoFlow
NMR relaxation/exchange analysis. React SPA → FastAPI → Celery → ephemeral Podman ChemEx containers. Detail: `docs/REPO_GRAPH.md`.

## Map
`backend/app/`: `main.py` API · `celery_app.py` worker (queues chemex/peakfit/stats) · `models.py` User/Project/Spectrum/Job/Analysis · `security.py` JWT
`routers/` HTTP only, `deps.py` = ownership-checked fetchers · `services/` fitting, reporting, export, `path_utils`, `json_sync`
`frontend/src/`: `pages/` · `components/` (`*AnalysisManager.tsx` orchestrate) · `lib/` pure logic + TOML codecs · `context/` state · `plugins/` experiments
`containers/` images+Caddy · `deploy/` installers · `backend/migrations/` Alembic

## Stack
Python 3.13 + **uv**: FastAPI, SQLAlchemy 2, Celery+Redis, Postgres, chemex, lmfit, nmrglue, WeasyPrint.
Node 24 + **npm**: React 19 TS, Vite, Tailwind, Plotly, axios, Vitest.

## Commands
```bash
./start_apps.sh   # ./dev.sh streams logs; ./stop_apps.sh [--all]
cd backend;  uv sync; uv run alembic upgrade head; uv run pytest
             uv run uvicorn app.main:app --reload
             uv run celery -A app.celery_app worker -Q chemex,peakfit,stats,celery
cd frontend; npm run dev  # also: lint, test (vitest), build
```
Web :5173 (proxies /api,/auth→:8000) · PG :5433 · Redis :6380

## Invariants
- UUIDs not PKs in URLs; routes are `/api/projects/{project_uuid}/…`; fetch via `routers/deps.py` (enforces ownership), never inline queries.
- Routers thin: logic in `services/`; long work → Celery task routed in `celery_app.py`.
- Paths cross a container boundary — use `path_utils`; `fs.py` limited to allowed roots + `SENSITIVE_PATTERNS`.
- Dual-write DB + `project.json` (`json_sync.py`); results at `<project>/{cest,cpmg}_fitting/<uuid>/Output`.
- Uncertainty precedence GRID→RESAMPLED→COVARIANCE→NONE, via `UncertaintyResolver`.
- Residue keys via `SpinSystemKey` (mirror `lib/spinSystem.ts`), never string-compared.
- TOML is the ChemEx contract: `method_emitter.py` ↔ `lib/methodToml.ts`, keep in sync.
- Frontend state = React Context only (Auth/Runs/Theme); HTTP via `services/api.ts`.
- `PascalCase.tsx`, `camelCase.ts`, colocated `*.test.ts(x)`; `snake_case.py`, `tests/test_*.py`.
- New experiments register an `ExperimentPlugin`, never branches in shared components.
