# resoFlow

Self-hosted web platform for NMR relaxation and chemical-exchange analysis. It takes spectrometer output (Bruker pdata, NMRPipe `.ft2`) through peak fitting, drives [ChemEx](https://github.com/gbouvignies/chemex) fits for CPMG, CEST, D-CEST and relaxation experiments, and presents fitted parameters, uncertainty and publication-ready reports in a React UI.

Built for one research group or lab to run on its own workstation or server: projects and data live on the host filesystem, ChemEx runs as a library in an isolated process started by a launcher (a local child process, or an ephemeral Podman container), and state is tracked in Postgres.

```text
React SPA ──▶ FastAPI ──▶ Postgres / SQLite
                  │
                  ├──▶ Redis ──▶ Celery workers ──▶ ChemEx engine (local process or container)
                  └──▶ project directories on disk (spectra, ChemEx output, project.json)
```

## Documentation

The full documentation is at **<https://debadutta-patra.github.io/resoFlow/>**.

| Start here | For |
| --- | --- |
| [Get started](https://debadutta-patra.github.io/resoFlow/get-started/) | A first fit, in order |
| [User guide](https://debadutta-patra.github.io/resoFlow/user-guide/) | One page per screen and task |
| [Concepts](https://debadutta-patra.github.io/resoFlow/concepts/) | The science: exchange, models, bounds, uncertainty |
| [Experiments](https://debadutta-patra.github.io/resoFlow/experiments/) | All 29 ChemEx experiment modules |
| [Administration](https://debadutta-patra.github.io/resoFlow/administration/) | Install, configure, update, back up, troubleshoot |
| [Reference](https://debadutta-patra.github.io/resoFlow/reference/) | TOML, environment variables, CLI, glossary, changelog |
| [Developer](https://debadutta-patra.github.io/resoFlow/developer/) | Architecture, invariants, testing, adding experiments |

## Quick install (Linux)

Requirements: rootless Podman 3.4 or later, `curl`, `openssl`, and about 2–3 GB of disk for the images. On macOS and Windows (WSL 2) read [Requirements](https://debadutta-patra.github.io/resoFlow/administration/requirements/) first; for an isolated machine use the [offline bundle](https://debadutta-patra.github.io/resoFlow/administration/offline-install/).

```bash
grep "^$USER:" /etc/subuid                 # rootless Podman needs a subuid range
systemctl --user is-system-running         # "running" or "degraded" is fine
./containers/build.sh                      # builds the images locally
./deploy/install.sh                        # prompts, then starts the pod
resoflow status                            # service, containers, and whether the UI answers
```

Then open <http://127.0.0.1:8080>. Everything else — installer flags, extra browsable directories, updates, image cleanup, backup and restore, uninstall — is in [Administration](https://debadutta-patra.github.io/resoFlow/administration/).

## Local development

Requirements: Python 3.13 with [uv](https://docs.astral.sh/uv/), Node 24 with npm, and Podman if you want to execute ChemEx fits locally.

```bash
./start_apps.sh     # Postgres, Redis, API, Celery worker and Vite
./dev.sh            # same, with streamed logs
./stop_apps.sh      # add --all to also stop the database and cache
```

Web on <http://localhost:5173>, API reference on <http://localhost:8000/api/docs>. By hand:

```bash
cd backend && uv sync && uv run uvicorn app.main:app --reload
cd backend && uv run celery -A app.celery_app worker -Q chemex,peakfit,stats,processing,celery
cd frontend && npm install && npm run dev
```

The first account is created with `cd backend && uv run python create_superuser.py`; new registrations stay inactive until an admin approves them. Details in [Developer → Development setup](https://debadutta-patra.github.io/resoFlow/developer/development-setup/).

## Testing

```bash
cd backend && uv run pytest
cd frontend && npm run lint && npm test && npm run build
```

Golden scripts for the structure-viewer export, the contract fixtures for the TOML codecs, and the docs-honesty tests that keep the documentation site true are described in [Developer → Testing](https://debadutta-patra.github.io/resoFlow/developer/testing/).

## Licence

Code under GPL-3.0-or-later; the documentation text and figures under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). ChemEx, nmrglue, lmfit, WeasyPrint, React, Plotly and Mol* keep their own licences. NMRPipe is not included. See [Licence](https://debadutta-patra.github.io/resoFlow/reference/license/).

## Citing

Cite ChemEx for the fits and resoFlow for the platform; the versions recorded with a run make the result reproducible. See [Citing resoFlow](https://debadutta-patra.github.io/resoFlow/reference/citing/).
