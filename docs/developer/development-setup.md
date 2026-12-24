# Development setup

## Prerequisites

- Python 3.13 and [uv](https://docs.astral.sh/uv/)
- Node.js 24 and npm
- Docker or Podman, for the development Postgres and Redis containers (`docker-compose.yml`)
- Rootless Podman, only if you want ChemEx fits to run in containers locally. Without it, fits run with the `local` launcher.

## Start everything

```bash
./start_apps.sh      # Postgres, Redis, API, worker and Vite, logs to files
./dev.sh             # the same, with all logs streamed to the terminal
./stop_apps.sh       # stop the app processes; --all also stops Postgres and Redis, --down removes them
```

| Service | Address |
| --- | --- |
| Web app | http://localhost:5173 (proxies `/api` and `/auth` to the API) |
| API and Swagger UI | http://localhost:8000, http://localhost:8000/api/docs |
| Postgres | `localhost:5433`, user and password `resoflow` |
| Redis | `localhost:6380` |

## Run the pieces by hand

```bash
# API
cd backend
uv sync
uv run alembic upgrade head          # Postgres only; SQLite creates tables itself
uv run uvicorn app.main:app --reload

# Worker (separate terminal)
cd backend
uv run celery -A app.celery_app worker --loglevel=info -Q chemex,peakfit,stats,processing,celery

# Web app (separate terminal)
cd frontend
npm install
npm run dev
```

## First user

New registrations are inactive. Create a superuser:

```bash
cd backend
uv run python create_superuser.py
```

## Useful settings for development

| Variable | Why |
| --- | --- |
| `RESOFLOW_ENABLE_STRUCTURE_VIEWER=true` | The structure viewer is off by default outside installed deployments |
| `RESOFLOW_LAUNCHER=podman` | Run fits in containers as production does; needs `./containers/build.sh` and a Podman socket |
| `SECRET_KEY` | Set a fixed value to keep sessions across API restarts |

## Rebuilding the deployed stack

To test container changes in the installed layout:

```bash
./containers/build.sh && resoflow restart
```

`restart` recreates the containers, which is what makes new images take effect.
