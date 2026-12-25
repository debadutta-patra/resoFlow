import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from . import models, database
from .services.fitting.run_dirs import ConfigDamagedError
from .services.processing.errors import ProcessingError
from .services.path_auth import PathAuthError
from .routers import (
    auth,
    dashboard,
    projects,
    admin,
    fs,
    peak_fitting,
    analysis,
    analysis_statistics,
    analysis_grid,
    experiments,
    cpmg,
    sdm,
    capabilities,
    exchange,
    chemex,
    inspection,
    structure,
    processing,
    processing_viewer,
)

database.init_db()

def _api_docs_enabled() -> bool:
    raw = os.environ.get("RESOFLOW_ENABLE_API_DOCS", "true").strip().lower()
    return raw not in ("0", "false", "no", "off")


_docs_enabled = _api_docs_enabled()

# The documentation site is served at /docs (see containers/Caddyfile), so the
# interactive API reference lives under the API prefix instead. In public
# deployments, set RESOFLOW_ENABLE_API_DOCS=false to disable OpenAPI/Swagger UI.
app = FastAPI(
    title="NMR Relaxation Platform API",
    docs_url="/api/docs" if _docs_enabled else None,
    redoc_url="/api/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
)


@app.exception_handler(PathAuthError)
def handle_path_auth_error(_request: Request, exc: PathAuthError):
    """Translate any uncaught domain PathAuthError into a neutral HTTP response."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.user_message})


@app.exception_handler(ProcessingError)
def handle_processing_error(_request: Request, exc: ProcessingError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


@app.exception_handler(ConfigDamagedError)
def handle_damaged_config(_request: Request, exc: ConfigDamagedError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


# In production the SPA and API are served from the same origin via the
# Caddy reverse proxy, so CORS is dev-only in practice. CORS_ORIGINS lets a
# non-default deployment (e.g. a separate frontend host) override the list
# without a code change.
_default_cors_origins = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://localhost:8080,http://127.0.0.1:8080"
cors_origins = [
    origin.strip()
    for origin in os.environ.get("CORS_ORIGINS", _default_cors_origins).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)

# Optional Host-header allow-list for public web deployments (comma-separated,
# e.g. RESOFLOW_TRUSTED_HOSTS=resoflow.yourlab.edu,localhost,127.0.0.1).
_trusted_hosts_raw = os.environ.get("RESOFLOW_TRUSTED_HOSTS", "").strip()
if _trusted_hosts_raw:
    _trusted_hosts = [h.strip() for h in _trusted_hosts_raw.split(",") if h.strip()]
    if _trusted_hosts:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=_trusted_hosts)

app.include_router(auth.router)
app.include_router(auth.router, prefix="/api")
app.include_router(dashboard.router)
app.include_router(projects.router)
app.include_router(projects.users_router)
app.include_router(admin.router)
app.include_router(fs.router)
app.include_router(peak_fitting.router)
app.include_router(analysis.router)
app.include_router(analysis_statistics.router)
app.include_router(analysis_grid.router)
app.include_router(analysis.analysis_report_router)
app.include_router(analysis.analysis_report_router, prefix="/api")
app.include_router(experiments.router)
app.include_router(cpmg.router)
app.include_router(exchange.router)
app.include_router(inspection.router)
app.include_router(sdm.router)
app.include_router(capabilities.router)
app.include_router(chemex.router)
app.include_router(structure.router)
app.include_router(processing.router)
app.include_router(processing_viewer.router)

@app.get("/")
def read_root():
    return {"message": "Welcome to NMR Relaxation Platform API"}


@app.get("/api/health")
def health_check():
    """Lightweight liveness check for reverse proxies and uptime monitors."""
    return {"status": "ok"}
