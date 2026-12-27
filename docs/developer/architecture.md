# Architecture

resoFlow is a React single-page app in front of a FastAPI backend. Long work goes to Celery workers on Redis, state lives in Postgres and on disk, and ChemEx fits run in their own processes or containers.

```mermaid
flowchart LR
  spa["React SPA<br/>(Vite, TypeScript)"] -->|"/api, /auth"| api["FastAPI<br/>(Uvicorn)"]
  api --> db[("Postgres<br/>projects, jobs, analyses")]
  api --> disk[("Project directories<br/>spectra, run output, project.json")]
  api -->|enqueue| redis[("Redis<br/>Celery broker")]
  redis --> worker["Celery worker<br/>queues: chemex, peakfit, stats, processing"]
  worker --> launcher{"Launcher"}
  launcher -->|local| proc["ChemEx process<br/>python -m resoflow.engine"]
  launcher -->|podman| ctr["Ephemeral container<br/>resoflow-chemex"]
  proc --> disk
  ctr --> disk
  worker --> db
```

## Components

| Component | Technology | Role |
| --- | --- | --- |
| Web app | React 19, TypeScript, Vite, Tailwind, Plotly, Mol* 5 | All user interaction; talks to the API under `/api` and `/auth` |
| API | FastAPI, SQLAlchemy 2, Alembic, Pydantic 2 | REST API with JWT authentication; thin routers over services |
| Workers | Celery with Redis | Peak fitting, ChemEx fits, statistics and report generation, on the `chemex`, `peakfit`, `stats`, `processing` and default queues |
| Database | Postgres 16 (SQLite in some development setups) | Users, projects, spectra, jobs, analyses and settings |
| ChemEx engine | `resoflow.engine`, `resoflow.chemex_api`, ChemEx 2026.9.2 | Runs one fit from a `job.json` |
| Reports | Jinja2, WeasyPrint, matplotlib | PDF and HTML reports |
| Reverse proxy | Caddy (in the `resoflow-web` image) | Serves the built SPA and proxies the API |

## The life of a ChemEx fit

1. The user saves the configuration; the API writes the experiment, parameter and method TOML files into the analysis's run directory.
2. **Run ChemEx** enqueues a task on the `chemex` queue.
3. A worker builds a `FitJobSpec` (`resoflow/chemex_api/spec.py`), writes it as `job.json`, and asks the launcher to submit it.
4. The launcher starts `python -m resoflow.engine run job.json`, directly (`local`) or in a container (`podman`), and stores a handle on the analysis so the job can be cancelled.
5. The engine runs ChemEx as a library and streams progress events back.
6. When the fit ends, the worker ingests the output into a results bundle and marks the analysis complete.
7. The Results page, reports and exports read the bundle.

## Data on disk

Each project owns a directory with its spectra references, a `project.json` index, and one folder per analysis family:

```text
<project>/
  project.json
  cest_fitting/<analysis-uuid>/Output/
  cpmg_fitting/<analysis-uuid>/Output/
  exchange_fitting/<analysis-uuid>/
  structures/
```

Database and `project.json` are written together (`services/json_sync.py`), so a project directory can be imported into another installation. See [Project layout and files](../reference/project-layout.md).

## Deployment shape

The web container serves the built React app at `/`, the documentation site at `/docs`, and reverse-proxies `/api`, `/auth` and `/openapi.json` to the API container. The API's interactive reference is at `/api/docs`.

The browser loads the app in parts. Sign-in, registration and the dashboard are in the first file; every other page is fetched when it is first opened, and Plotly, Mol* and the spectrum viewer come with the pages that use them.

The installed stack is one Podman pod with five containers: `resoflow-api`, `resoflow-worker`, `resoflow-web`, `resoflow-postgres` and `resoflow-redis`, plus one ephemeral `resoflow-chemex` container per running fit. Images are built locally from `containers/` and never pulled from a registry. See [Administration](../administration/index.md).
