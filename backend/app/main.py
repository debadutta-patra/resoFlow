import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from . import models, database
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
)

database.init_db()

# The documentation site is served at /docs (see containers/Caddyfile), so the
# interactive API reference lives under the API prefix instead.
app = FastAPI(
    title="NMR Relaxation Platform API",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
)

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
    allow_methods=["*"],
    allow_headers=["*"],
)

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

@app.get("/")
def read_root():
    return {"message": "Welcome to NMR Relaxation Platform API"}
