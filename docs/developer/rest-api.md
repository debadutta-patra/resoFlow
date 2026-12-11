# REST API reference

The web app uses resoFlow's REST API for everything, and the same API is available to scripts. FastAPI generates an OpenAPI schema from the code.

## Interactive documentation

A running server serves interactive documentation:

| Page | Address on a development server |
| --- | --- |
| Swagger UI | http://localhost:8000/docs |
| OpenAPI schema | http://localhost:8000/openapi.json |

<!-- TODO(docs): render a static copy of the OpenAPI schema on this page. Export openapi.json in CI (for example with a small script that imports app.main and writes app.openapi()), commit or publish it with the site, and embed it with a Redoc or Swagger UI page. Zensical has no native OpenAPI support yet. -->

## Authentication

Obtain a token from `POST /auth/login`, sending your email as `username` and your password as form fields (OAuth2 password flow), then send it as `Authorization: Bearer <token>`. Register with `POST /auth/register`. Tokens last `ACCESS_TOKEN_EXPIRE_MINUTES` (default 24 hours). Inactive accounts cannot obtain a token.

## Conventions

- Resources are addressed by UUID, never by database ID: `/api/projects/{project_uuid}/…`.
- Every project-scoped route checks that the project belongs to the signed-in user (or that the user is a superuser).
- Long operations start a background task and return immediately; poll the task's status endpoint, then download the result.
- Exports use short-lived signed tokens: request a token, then download within its lifetime.

## Route groups

| Group (tag) | Prefix | Routes | Covers |
| --- | --- | --- | --- |
| auth | `/auth` | 2 | Registration and tokens |
| dashboard-and-runs | `/api/users/me` | 3 | Active runs, recent analyses |
| projects | `/api/projects` | 12 | Projects, spectra, import |
| admin | `/api/admin` | 4 | User management (superusers) |
| filesystem | `/api/fs` | 4 | Browsing allowed directories |
| peak-fitting | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting` | 11 | Peak picking, clustering and fitting |
| analysis | `/api/projects/{project_uuid}/analysis` | 54 | Analyses, relaxation fits, CEST runs, reports, exports |
| cpmg-analysis | `/api/projects/{project_uuid}/analysis` | 11 | CPMG setup, runs and screening |
| exchange_fitting | `…/analysis/{analysis_uuid}/exchange` | 11 | Combined CEST + CPMG analyses |
| inspection | `…/analysis/{analysis_uuid}/inspection` | 2 | One-state CEST fits and CPMG screening |
| chemex | `…/analysis/{analysis_uuid}/chemex`, `…/methods` | 13 | Method validation, parameter inspection, step timings, run state |
| spectral-density | `/api/projects/{project_uuid}/analysis` | 5 | Spectral density mapping, CSV and report |
| structure | `/api/projects/{project_uuid}/structure` | 21 | Structures, mapping, views and exports |
| experiments | `/api/experiments` | 2 | The experiment module registry |
| capabilities | `/api/capabilities` | 1 | Feature flags and ChemEx availability, for the frontend |

!!! note "Stability"
    The API serves resoFlow's own web app and may change between releases. Pin to a resoFlow version if you script against it.
