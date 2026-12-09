---
name: api-endpoint
description: |
  Procedures for adding or changing a FastAPI route in the resoFlow backend.
  Use when modifying: backend/app/routers/*.py, backend/app/main.py, backend/app/routers/deps.py,
  backend/app/services/path_utils.py, backend/app/routers/fs.py, backend/app/features.py,
  backend/app/routers/capabilities.py, or adding new router files.
---

# When to use / when not to

**Use for:**
- Adding a new endpoint in `backend/app/routers/`
- Changing an existing route's path, method, response model, or status codes
- Adding a new router file and registering it in `main.py`
- Modifying access control dependencies (`deps.py`)

**Do not use for:**
- Frontend-only API consumer changes (use `ui-change-review`)
- Celery task definition changes (those are in `services/fitting/*_tasks.py`)
- Database model changes (use `db-migration`)

---

# Before you start

Read in order:
1. `CLAUDE.md` → Invariants (UUID routes, thin routers, ownership via deps.py)
2. `backend/app/main.py` — router registration
3. `backend/app/routers/deps.py` — `get_project`, `get_analysis`, `get_spectrum`
4. `backend/app/routers/analysis.py` — `sanitize_floats_for_json`, ETag pattern
5. `backend/tests/test_sdm_api.py` — test pattern with two users
6. `backend/tests/test_dashboard_scoping.py` — cross-user isolation tests
7. `backend/app/features.py` — feature flags
8. `backend/app/routers/capabilities.py` — capability advertisement

---

# Steps

## 1. Choose the right router file

| Domain | Router file |
|--------|-------------|
| Projects, users | `projects.py` |
| Authentication | `auth.py` |
| Dashboard, runs | `dashboard.py` |
| CEST analysis | `analysis.py` (prefix `/api/projects/{project_uuid}/analysis`) |
| CPMG analysis | `cpmg.py` |
| Exchange/CPMG/CEST shared | `exchange.py`, `chemex.py` |
| Spectral density | `sdm.py` |
| Experiments registry | `experiments.py` |
| Peak fitting | `peak_fitting.py` |
| File browser | `fs.py` |
| Admin | `admin.py` |
| Capabilities | `capabilities.py` |
| Inspection (CST/CPMG) | `inspection.py` |

If creating a new domain, create `backend/app/routers/<name>.py` and register in `main.py`.

## 2. Define the route with correct prefix and dependencies

**Always use UUIDs in URLs, never PKs:**
```python
@router.get("/api/projects/{project_uuid}/analysis/{analysis_uuid}/my-endpoint")
def my_endpoint(
    analysis: models.Analysis = Depends(get_analysis),  # ownership checked
    db: Session = Depends(database.get_db),
):
```

**Use the dependency chain:** `get_analysis` → `get_project` → `get_current_user`.

## 3. Handle ownership and permissions

- `get_project` checks `project.user_id == current_user.id` (or superuser)
- `get_analysis` and `get_spectrum` verify the resource belongs to the project
- Return `404` if not found, `403` if wrong user, `422` for validation errors

## 4. Response cleanup for floats

Any response that may contain `float('inf')`, `float('nan')`, or `float('-inf')` must go through `sanitize_floats_for_json`:
```python
from ..routers.analysis import sanitize_floats_for_json
return JSONResponse(content=sanitize_floats_for_json(data))
```

## 5. ETag / If-None-Match for results endpoints

Results endpoints use the bundle fingerprint as ETag:
```python
from ..services.results_bundle import store
etag = store.get_etag(run_dir)
response.headers["ETag"] = etag
inm = request.headers.get("if-none-match")
if inm and inm.strip() == etag:
    return Response(status_code=304, headers={"ETag": etag})
```

## 6. Feature flags for experimental endpoints

Gate experimental features via `app/features.py`:
```python
from ..features import experimental_sdm_rex_enabled
if not experimental_sdm_rex_enabled():
    raise HTTPException(422, detail="Requires RESOFLOW_ENABLE_EXPERIMENTAL_SDM_REX=true")
```

The frontend reads `/api/capabilities` and treats missing keys as disabled.

## 7. Write tests with two users

Follow the pattern in `test_sdm_api.py` and `test_dashboard_scoping.py`:
- In-memory SQLite with `StaticPool`
- Override `database.get_db`
- Create **two users** (user_a, user_b) with different projects
- Test cross-user access returns 403/404
- Test unauthenticated access returns 401

```python
# Minimal test structure
engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
models.Base.metadata.create_all(bind=engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

app.dependency_overrides[database.get_db] = override_get_db
client = TestClient(app)
# ... create user_a, user_b, projects, analyses ...
```

## 8. File path handling

User-provided paths must go through `services/path_utils.py`:
- `resolve_existing_path()` — resolves host/container paths
- `check_path_exists()` — verifies within allowed roots
- `to_container_path()` / `to_host_path()` — translation

The `fs.py` router has additional security: `SENSITIVE_PATTERNS` blocklist and root confinement (`_allowed_roots()`).

## 9. Licence header

New source files must carry the GPL licence header. Copy from `backend/app/routers/sdm.py`:
```python
# Copyright (C) 2026 resoFlow Authors
# ...
# You should have received a copy of the GNU General Public License
```

---

# Traps

| Trap | File:Line / Test | Why it bites |
|------|------------------|--------------|
| **Using PK instead of UUID in URL** | `CLAUDE.md:25` | Routes are `/api/projects/{project_uuid}/…`; PKs leak internal IDs |
| **Inline DB query instead of deps** | `deps.py:5-16` | Bypasses ownership check; use `get_project` / `get_analysis` |
| **Missing `sanitize_floats_for_json`** | `analysis.py:375` | `inf`/`nan` break JSON responses |
| **No ETag on results endpoints** | `analysis.py:414-418` | Clients can't cache; extra load |
| **Single-user tests** | `test_sdm_api.py:96-122` | Cross-user isolation not verified |
| **Feature flag missing** | `features.py:51-53` | Experimental endpoint accessible without flag |
| **Hardcoded paths** | `path_utils.py` | Breaks in container deployments |

---

# Done when

```bash
# Run the specific test file for your router
uv run pytest backend/tests/test_<your_router>_api.py -v

# Run cross-cutting tests
uv run pytest backend/tests/test_dashboard_scoping.py -v
uv run pytest backend/tests/test_fs_security.py -v

# Quick contract check
cd backend && uv run python -c "
from app.main import app
from fastapi.testclient import TestClient
client = TestClient(app)
# Verify your endpoint returns 200/401/403 as expected
"
```

---

# References

- `CLAUDE.md` → Invariants
- `backend/app/routers/deps.py` — ownership dependencies
- `backend/app/services/path_utils.py` — path resolution
- `backend/app/features.py` — feature flags
- `backend/app/routers/capabilities.py` — capability advertisement
