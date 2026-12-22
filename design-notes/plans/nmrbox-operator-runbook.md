# Multi-User & NMRbox Operator Runbook (Per-User Path Scoping)

This runbook documents how to operate resoFlow in centralized multi-user mode under a single install/service account, including the trust boundary, path-grant provisioning, legacy migration, and Phase 5 NMRbox support consultation checklist.

## 1. Service Account Trust Boundary

- All API requests and Celery worker jobs execute under **one dedicated service/install Unix account** (never via `sudo`, `setuid`, or user-controlled identity switching).
- **Application-level grants are the tenant boundary inside resoFlow.** Because all operations execute as the service account, host filesystem ACLs must restrict the service account strictly to the directories intended for resoFlow (e.g., per-user resoFlow workspaces, approved shared lab directories, and read-only `/public` areas).
- If the service account lacks OS permissions to read or write a path, resoFlow reports the path as unavailable (`"Path is not available to this account"`) even when a DB grant exists.
- **Containers see only what is mounted.** In a Podman install, a host path must be inside `--data-dir` or added with `--extra-browse-root` (`:ro` for read-only) before a grant on it can work.
- **The worker holds the service account's Podman socket**, which is equivalent to the account itself. Users cannot run code in the worker, but do not run resoFlow under an account that can reach data it does not need.
- **ChemEx configurations are confined too.** Data files, and paths inside experiment TOML, must stay in the project folder; run folders containing links that lead outside are refused.
- **No superuser dataplane override:** `is_superuser` grants control-plane privileges (`/api/admin/*`, `python -m app.cli`) only. Superusers cannot silently browse ungranted paths or open another user's private projects.

The full list of accepted risks is in [Known security risks](../../docs/administration/security-risks.md). Go through it with NMRbox before a pilot.

## 2. Enabling Multi-User Mode

Set the environment variable on **both** the API and every Celery worker process:

```bash
RESOFLOW_PATH_SCOPING_MODE=multi_user
```

- `deploy/install.sh` sets `single_user` unless given `--multi-user` or `--public-url`.
- In `multi_user` mode:
  - Process-wide root env vars (`PROJECTS_STORAGE_PATH`, `RESOFLOW_CONTAINER_DATA_ROOT`, `RESOFLOW_EXTRA_BROWSE_ROOTS`) are **not** used as authorization authority.
  - `~` expansion is disabled (never resolves to the service account home).
  - Unrecognized values of `RESOFLOW_PATH_SCOPING_MODE` fail closed to `multi_user`.

## 3. Provisioning Users, Workspaces, and Shared Roots

Discover each user's actual NMRbox/host mount paths (do not hard-code a single home directory template).

### Assign an external principal (administrator-controlled)

```bash
cd backend
uv run python -m app.cli users set-principal alice@lab.edu alice_nmrbox
```

### Grant a private writable project workspace (default root)

```bash
uv run python -m app.cli grants add \
  --user alice@lab.edu \
  --root /home/alice/resoflow_workspace \
  --kind workspace \
  --caps browse,read,create,write,delete \
  --display-name "My Workspace" \
  --default-workspace
```

### Grant optional read-only home/archive or temporary scratch roots

```bash
# Read-only archive for selecting raw spectra
uv run python -m app.cli grants add \
  --user alice@lab.edu \
  --root /archive/alice \
  --kind archive \
  --caps browse,read \
  --display-name "Archive"

# Temporary scratch (cannot be default workspace or project root)
uv run python -m app.cli grants add \
  --user alice@lab.edu \
  --root /scratch/alice \
  --kind scratch \
  --caps browse,read,create,write,delete \
  --display-name "Scratch"
```

### Grant shared lab groups and `/public`

```bash
uv run python -m app.cli groups create nmr-lab-a --description "NMR Lab A"
uv run python -m app.cli groups add-member --group nmr-lab-a --user alice@lab.edu
uv run python -m app.cli grants add \
  --group nmr-lab-a \
  --root /shared/nmr-lab-a \
  --kind shared \
  --caps browse,read \
  --display-name "Lab A Shared"

# Read-only /public (project creation is never allowed on public roots)
uv run python -m app.cli grants add \
  --group nmr-lab-a \
  --root /public \
  --kind public \
  --caps browse,read \
  --display-name "Public"
```

All grant and group operations are also available in the web UI under **Admin Console → Path Grants / Groups / Audit Log**.

## 4. Migrating an Existing Single-User Database

Before switching an existing installation to `RESOFLOW_PATH_SCOPING_MODE=multi_user`, run the legacy path audit:

```bash
cd backend
uv run python -m app.cli audit-legacy-paths
# Or machine-readable JSON:
uv run python -m app.cli audit-legacy-paths --json
```

1. Review the reported ungranted project directories and spectrum paths for every existing user.
2. Create explicit per-user or group grants with the intended capabilities (`cli.py grants add` or Admin Console).
3. Re-run `audit-legacy-paths` until every active user's intended paths are covered.
4. Set `RESOFLOW_PATH_SCOPING_MODE=multi_user` and restart both API and Celery workers.

## 5. Grant Revocation & Account Deprovisioning

- **Revoking a grant** (`cli.py grants revoke <grant_uuid>` or Admin Console) takes effect immediately on the next API request, download token validation, and Celery task start (queued tasks re-check grants before opening files).
- **Deactivating a user** (`is_active=false`) immediately blocks JWT authentication, signed download tokens, and any queued Celery tasks owned by that user, and writes a `user_deactivated` audit event.
- **Sign-ins** are audited as `login_succeeded`, `login_failed` and `login_throttled` with the client address. `user_promoted` and `user_demoted` record changes to administrator rights.
- **Inspecting audit logs:** Query `GET /api/admin/audit/paths` or the **Audit Log** tab in the Admin Console.

## 6. Phase 5 — NMRbox Support Consultation Checklist

Before pilot deployment on NMRbox, confirm the following with NMRbox support:

1. **Hosting model & service lifecycle:** Approved systemd/Podman service hosting, restart policy, and log collection under the dedicated install account.
2. **Network exposure & TLS:** Reverse proxy / VPN / ingress requirements for Caddy (`:8080`) and API/Web routing.
3. **Authentication integration:** Whether NMRbox OIDC/SSO is available (client ID/secret, issuer, claim mapping to `users.external_principal`) or whether resoFlow local accounts with admin-managed principals will be used.
4. **Storage layout & ACLs:** Exact mount paths for user homes, archives, scratch, group shares, and `/public`; POSIX ACL or group-membership mechanism granting the service account narrow access only to authorized paths.
5. **Group synchronization:** Whether an authoritative NMRbox group interface exists to populate `path_groups.external_group_id` and `user_path_groups`, or whether admins manage groups in resoFlow.
6. **ChemEx runtime:** Whether ephemeral rootless Podman containers (`RESOFLOW_LAUNCHER=podman`) or local subprocesses (`RESOFLOW_LAUNCHER=local`) are preferred on the target NMRbox host. `local` runs fits inside the worker with no sandbox, so a shared server should use `podman`.
7. **Limits:** resoFlow sets no per-user job, memory, CPU or disk limits. Ask whether NMRbox expects them to be enforced by the host.

---

## 7. Verification Guide (Automated + Live Manual Walkthrough)

Use this checklist to verify per-user path scoping end to end on branch `feat/per-user-path-scoping`.

### 7.1 Automated Test & Build Checks

```bash
# 1. Verify Alembic migration upgrade / downgrade / upgrade
cd backend
DATABASE_URL=sqlite:////tmp/rf_verify_mig.db uv run alembic upgrade head
DATABASE_URL=sqlite:////tmp/rf_verify_mig.db uv run alembic downgrade -1
DATABASE_URL=sqlite:////tmp/rf_verify_mig.db uv run alembic upgrade head
rm -f /tmp/rf_verify_mig.db

# 2. Run the new multi-user security matrix, enforcement, worker revocation, and legacy fs suites
uv run pytest \
  tests/test_path_scoping_matrix.py \
  tests/test_path_scoping_enforcement.py \
  tests/test_path_scoping_worker.py \
  tests/test_fs_security.py -v

# 3. Run frontend tests, lint, build, and WCAG contrast audit
cd ../frontend
npm test -- --run
npm run lint
npm run build
cd ..
python3 dev/contrast_audit.py \
  frontend/src/pages/AdminDashboard.tsx \
  frontend/src/components/FileBrowserModal.tsx \
  frontend/src/components/CreateProjectModal.tsx \
  frontend/src/components/ImportProjectModal.tsx
```

### 7.2 Live Local Multi-User Verification

This walkthrough exercises the real FastAPI server, React UI, Admin Console, CLI, and database in `multi_user` mode using an isolated temporary directory and SQLite database so your existing dev DB is untouched.

#### Step 1 — Create a test directory tree

```bash
mkdir -p /tmp/rf_demo/{alice/workspace,alice/archive,bob/workspace,bob/private,shared/lab_a,public}
echo "alice workspace file" > /tmp/rf_demo/alice/workspace/note.txt
echo "alice archive file"   > /tmp/rf_demo/alice/archive/data.txt
echo "bob secret file"      > /tmp/rf_demo/bob/private/secret.txt
echo "lab shared data"      > /tmp/rf_demo/shared/lab_a/shared.txt
echo "public nmr reference" > /tmp/rf_demo/public/readme.txt
# Symlink escape trap inside Alice's workspace pointing to Bob's secret
ln -s /tmp/rf_demo/bob/private/secret.txt /tmp/rf_demo/alice/workspace/escape_link.txt
```

#### Step 2 — Run migrations and create `admin`, `alice`, and `bob`

```bash
cd backend
export DATABASE_URL=sqlite:////tmp/rf_demo/demo.db
export RESOFLOW_PATH_SCOPING_MODE=multi_user
export SECRET_KEY=dev-verify-secret-key

uv run alembic upgrade head
uv run python -c '
from app import database, models, security
db = next(database.get_db())
for email, name, su in [
    ("admin@lab.edu", "Admin", True),
    ("alice@lab.edu", "Alice", False),
    ("bob@lab.edu", "Bob", False),
]:
    db.add(models.User(
        email=email, full_name=name,
        hashed_password=security.get_password_hash("password123"),
        is_active=True, is_superuser=su,
    ))
db.commit()
'
```

#### Step 3 — Start the API and Frontend in `multi_user` mode

Terminal 1 (backend):
```bash
cd backend
DATABASE_URL=sqlite:////tmp/rf_demo/demo.db \
RESOFLOW_PATH_SCOPING_MODE=multi_user \
SECRET_KEY=dev-verify-secret-key \
uv run uvicorn app.main:app --reload --port 8000
```

Terminal 2 (frontend):
```bash
cd frontend
npm run dev
```

*(Optional Terminal 3 if testing live Celery jobs: `DATABASE_URL=sqlite:////tmp/rf_demo/demo.db RESOFLOW_PATH_SCOPING_MODE=multi_user SECRET_KEY=dev-verify-secret-key uv run celery -A app.celery_app worker -Q chemex,peakfit,stats,celery`.)*

#### Step 4 — Provision grants (via Admin Console UI or CLI)

Either sign in at `http://localhost:5173` as `admin@lab.edu` / `password123`, click the shield icon (**Admin Console**), and use the **Path Grants** & **Groups** tabs—or run the CLI:

```bash
cd backend
export DATABASE_URL=sqlite:////tmp/rf_demo/demo.db
export RESOFLOW_PATH_SCOPING_MODE=multi_user

# Alice: writable default workspace + read-only archive + read-only /public
uv run python -m app.cli grants add --user alice@lab.edu --root /tmp/rf_demo/alice/workspace --kind workspace --caps browse,read,create,write,delete --display-name "Alice Workspace" --default-workspace
uv run python -m app.cli grants add --user alice@lab.edu --root /tmp/rf_demo/alice/archive --kind archive --caps browse,read --display-name "Alice Archive"
uv run python -m app.cli grants add --user alice@lab.edu --root /tmp/rf_demo/public --kind public --caps browse,read --display-name "Public"

# Bob: writable default workspace + read-only private
uv run python -m app.cli grants add --user bob@lab.edu --root /tmp/rf_demo/bob/workspace --kind workspace --caps browse,read,create,write,delete --display-name "Bob Workspace" --default-workspace
uv run python -m app.cli grants add --user bob@lab.edu --root /tmp/rf_demo/bob/private --kind home --caps browse,read --display-name "Bob Private"

# Shared lab group (Alice + Bob)
uv run python -m app.cli groups create lab-a --description "Lab A"
uv run python -m app.cli groups add-member --group lab-a --user alice@lab.edu
uv run python -m app.cli groups add-member --group lab-a --user bob@lab.edu
uv run python -m app.cli grants add --group lab-a --root /tmp/rf_demo/shared/lab_a --kind shared --caps browse,read --display-name "Lab A Shared"

# Inspect configured grants
uv run python -m app.cli grants list
```

#### Step 5 — Verify UI & API behaviors

1. **File Browser UI (as `alice@lab.edu`):**
   - Click **Create New Project** → open the folder picker:
     - Starts in `Alice Workspace` and shows Quick Access roots (`Alice Workspace`, `Alice Archive`, `Lab A Shared`, `Public`) with badges. None of Bob's roots appear.
     - `escape_link.txt` (the symlink to Bob's secret) does **not** appear in the listing.
     - Click `Public`: the **New Folder** button disappears and **Select** is disabled with the read-only/non-workspace message.
     - Switch back to `Alice Workspace`, create a project, and confirm it succeeds.
2. **Direct API checks (`curl`):**
   ```bash
   ALICE_TOKEN=$(curl -s -X POST http://localhost:8000/auth/login \
     -d "username=alice@lab.edu&password=password123" | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
   ADMIN_TOKEN=$(curl -s -X POST http://localhost:8000/auth/login \
     -d "username=admin@lab.edu&password=password123" | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")

   # 1. Alice reading Bob's secret -> 403 neutral message
   curl -i -H "Authorization: Bearer $ALICE_TOKEN" \
     "http://localhost:8000/api/fs/read?path=/tmp/rf_demo/bob/private/secret.txt"

   # 2. Alice reading symlink escape -> 403 neutral message
   curl -i -H "Authorization: Bearer $ALICE_TOKEN" \
     "http://localhost:8000/api/fs/read?path=/tmp/rf_demo/alice/workspace/escape_link.txt"

   # 3. Existence oracle check: Bob's real file vs nonexistent path both return exists=false
   curl -s -X POST -H "Authorization: Bearer $ALICE_TOKEN" -H "Content-Type: application/json" \
     -d '{"path":"/tmp/rf_demo/bob/private/secret.txt"}' http://localhost:8000/api/fs/validate-path
   curl -s -X POST -H "Authorization: Bearer $ALICE_TOKEN" -H "Content-Type: application/json" \
     -d '{"path":"/tmp/rf_demo/does_not_exist.txt"}' http://localhost:8000/api/fs/validate-path

   # 4. Alice creating a project in /public -> 403
   curl -i -X POST -H "Authorization: Bearer $ALICE_TOKEN" -H "Content-Type: application/json" \
     -d '{"name":"Nope","local_directory_path":"/tmp/rf_demo/public"}' http://localhost:8000/api/projects

   # 5. Superuser has NO dataplane override (cannot read Alice's workspace without a grant) -> 403
   curl -i -H "Authorization: Bearer $ADMIN_TOKEN" \
     "http://localhost:8000/api/fs/read?path=/tmp/rf_demo/alice/workspace/note.txt"
   ```
3. **Live grant revocation & Audit Log:**
   - Sign in as `admin@lab.edu` → **Admin Console → Path Grants** → revoke Alice's `Alice Archive` grant.
   - Immediately run `curl -i -H "Authorization: Bearer $ALICE_TOKEN" "http://localhost:8000/api/fs/read?path=/tmp/rf_demo/alice/archive/data.txt"` → returns `403` (`"Path is not available to this account"`).
   - Open **Admin Console → Audit Log** to verify `grant_created`, `grant_revoked`, and `access_denied` events are recorded.
4. **Clean up:** `rm -rf /tmp/rf_demo`.
