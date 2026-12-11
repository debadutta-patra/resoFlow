# REST API reference

The web app uses resoFlow's REST API for everything, and the same API is available to scripts. FastAPI generates an OpenAPI schema from the code, and that schema is exported on every build so this page cannot be out of date.

## Interactive documentation

A running server serves interactive documentation:

| Page | Address on a development server |
| --- | --- |
| Swagger UI | http://localhost:8000/api/docs |
| OpenAPI schema | http://localhost:8000/openapi.json |

The exported schema behind the reference below is also served with this site: [openapi.json](../assets/openapi.json). Load it into Postman, Insomnia or [Redoc](https://redocly.com/redoc) to get an interactive view without a running server.

In an installed deployment the same pages are built into the web image and served at `/docs` — `/api/docs` is the API reference, `/docs` is this documentation.

## Authentication

Obtain a token from `POST /auth/login`, sending your email as `username` and your password as form fields (OAuth2 password flow), then send it as `Authorization: Bearer <token>`. Register with `POST /auth/register`. Tokens last `ACCESS_TOKEN_EXPIRE_MINUTES` (default 24 hours). Inactive accounts cannot obtain a token.

## Conventions

- Resources are addressed by UUID, never by database ID: `/api/projects/{project_uuid}/…`.
- Every project-scoped route checks that the project belongs to the signed-in user (or that the user is a superuser).
- Long operations start a background task and return immediately; poll the task's status endpoint, then download the result.
- Exports use short-lived signed tokens: request a token, then download within its lifetime.

## Endpoints

--8<-- "docs/includes/rest-endpoints.md"

!!! note "Stability"
    The API serves resoFlow's own web app and may change between releases. Pin to a resoFlow version if you script against it.

!!! note "How this page is generated"
    `scripts/docs/export_openapi.py` writes the schema, and `scripts/docs/generate_rest_api_page.py` renders the tables above from it. The docs CI job regenerates both and fails if the committed files differ, so an undocumented route cannot slip in.
