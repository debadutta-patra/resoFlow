# Multi-user setup and management

resoFlow can run either as a **single-user** workstation install (where every signed-in account shares the configured browse roots) or as a centralized **multi-user** server under one dedicated service account where every user can access only directories explicitly granted to them.

This guide covers installing resoFlow in `multi_user` mode, migrating an existing single-user deployment, configuring host permissions, and managing users, path grants, lab groups, and audit logs.

For network and HTTPS exposure (local network or public web), see [Web server and network exposure](webserver-and-exposure.md).

---

## Security model and trust boundary

- **One service account, strict app-level tenant isolation.** The API and Celery workers run as a single dedicated Linux user (the install/service account) — resoFlow never uses `sudo`, `setuid`, or user-controlled Unix identity switching.
- **Explicit grants only (`RESOFLOW_PATH_SCOPING_MODE=multi_user`).** Process-wide roots (`PROJECTS_STORAGE_PATH`, `RESOFLOW_CONTAINER_DATA_ROOT`, `RESOFLOW_EXTRA_BROWSE_ROOTS`) are **not** used as authorization authority in `multi_user` mode, and `~` expansion is disabled. If a user has no active grant, they cannot browse, read, create, write, import, analyze, export, or delete any path.
- **Enforced everywhere.** The same stateless path authorization service runs on `/api/fs/*`, project create/import/delete, spectrum CRUD and reads, analysis/peak-fitting/structure endpoints, signed ZIP/PDF download tokens, and Celery worker tasks at execution time. Symlinks escaping an authorized root are rejected and hidden from directory listings.
- **Control-plane-only superusers.** In `multi_user` mode, `is_superuser` grants access to the **Admin Console** (`/api/admin/*`) and `python -m app.cli` only. Superusers have **no** dataplane bypass to another user's projects or ungranted directories.
- **Host OS permissions still bound the service account.** Configure POSIX permissions or ACLs so the install user can access only the directories resoFlow is intended to manage. If the OS denies the service account access to a path, resoFlow reports it as unavailable (`"Path is not available to this account"`) even when a DB grant exists.

---

## Fresh multi-user installation (Linux)

Linux with rootless Podman (Quadlet on Podman 5.x or systemd user units on Podman 3.4+/4.x) is the supported platform for a shared multi-user server.

### 1. Create a dedicated service account and storage layout

Run resoFlow under a dedicated non-root Linux account (for example `resoflow`) and keep per-user workspaces separate from read-only source data:

```bash
# Example host directory layout owned/accessible by the service account
sudo mkdir -p /srv/resoflow/workspaces /srv/resoflow/shared /srv/resoflow/public
sudo chown -R resoflow:resoflow /srv/resoflow/workspaces
```

If researchers' raw spectra live on shared lab mounts or home/archive directories, grant the `resoflow` service account narrow read-only POSIX ACLs on only those directories:

```bash
# Example: read-only access for the resoflow service account on a shared lab spectra folder
sudo setfacl -R -m u:resoflow:rx /mnt/nmr_archive/lab_a
sudo setfacl -R -d -m u:resoflow:rx /mnt/nmr_archive/lab_a
```

Enable lingering so the service account's rootless Podman services start at boot and stay running after SSH logout:

```bash
sudo loginctl enable-linger resoflow
```

### 2. Build images and run the installer in multi-user mode

Signed in as the `resoflow` service account:

```bash
./containers/build.sh

./deploy/install.sh -y \
  --multi-user \
  --data-dir /srv/resoflow/workspaces \
  --extra-browse-root /srv/resoflow/shared \
  --extra-browse-root /srv/resoflow/public:ro \
  --admin-email admin@yourlab.edu \
  --admin-password 'change-this-strong-password' \
  --admin-name "Lab Admin"
```

!!! note "Mounts vs. grants"
    In a containerized deployment, `--data-dir` and `--extra-browse-root` (or `resoflow browse-roots add <host-path>`) bind-mount host directories into the `api` and `worker` containers (for example `/srv/resoflow/workspaces` → `/data/projects`, `/srv/resoflow/shared` → `/data/extra/shared`).
    In `multi_user` mode, **a bind mount only makes a directory visible to the container** — no user can access it until an administrator creates a `PathGrant` for that user or group. End a path with `:ro` to mount it read-only, so no grant can allow writing there.

Add `--public-url https://resoflow.yourlab.edu` and `--disable-registration` if this server will be exposed behind an HTTPS reverse proxy (see [Web server and network exposure](webserver-and-exposure.md)).

### 3. Verify multi-user mode is active

```bash
grep RESOFLOW_PATH_SCOPING_MODE ~/.config/resoflow/resoflow.env
# RESOFLOW_PATH_SCOPING_MODE=multi_user
```

`/api/health` deliberately does not report the mode, because anyone can read it. To see it at work, sign in as a user without grants: the file browser lists nothing.

---

## Converting an existing single-user install to multi-user

You can switch an existing workstation deployment to `multi_user` mode in place without losing projects, spectra, or analyses:

1. **Update images and apply database migrations:**
   ```bash
   ./containers/build.sh && resoflow restart
   ```
2. **Audit existing DB paths before switching modes:**
   ```bash
   resoflow cli audit-legacy-paths
   ```
   This prints every existing user's project directories and spectrum paths that would be blocked under `multi_user` mode. No grants are created automatically.
3. **Create explicit grants for every active user** (see [Provisioning path grants](#provisioning-path-grants) below) so each user has their workspace and required read-only spectrum roots.
4. **Re-run the audit** until all intended paths are covered:
   ```bash
   resoflow cli audit-legacy-paths
   ```
5. **Enable `multi_user` mode** in `~/.config/resoflow/resoflow.env`:
   ```bash
   RESOFLOW_PATH_SCOPING_MODE=multi_user
   ```
6. **Restart both API and Celery workers:**
   ```bash
   resoflow restart
   ```

---

## Managing users

Administrators manage accounts either in the **Admin Console** (shield icon in the top bar) or from the command line with `resoflow cli` (which runs `python -m app.cli` inside `resoflow-api`).

### Registration modes

| Setting (`resoflow.env`) | Behavior |
| --- | --- |
| `RESOFLOW_ALLOW_REGISTRATION=true` (default) | Users can register on `/register`, but every new account starts **inactive** (`is_active=false`) until an admin activates it in **Admin Console → Users**. |
| `RESOFLOW_ALLOW_REGISTRATION=false` | Public self-registration returns `403`. Admins create accounts directly via `resoflow cli users create`. Recommended for public-facing web servers. |

### Creating accounts via CLI

```bash
resoflow cli users create alice@yourlab.edu \
  --name "Alice Chen" \
  --principal alice_unix
```

The command asks for the password. In a script, pipe it in; `--password` also works but shows it in the process list. Users change it themselves with the key icon in the top bar.

Add `--superuser` for an administrator account, or `--inactive` to create it disabled.

### Mapping external principals

If accounts correspond to workstation, HPC, or NMRbox usernames, record the administrator-controlled mapping (never inferred from email or client input):

```bash
resoflow cli users set-principal alice@yourlab.edu alice_nmrbox
```

You can also edit a user's principal from **Admin Console → Users → Principal**.

### Activating, deactivating, resetting passwords, and deleting users

From **Admin Console → Users**:

- **Activate / Deactivate:** Deactivating an account immediately blocks JWT authentication, pending signed export tokens, and queued Celery tasks owned by that user, and writes a `user_deactivated` audit event.
- **Password:** Resets a user's password immediately and signs them out everywhere.
- **Make Admin / Revoke Admin:** Grants or removes control-plane admin access (admins cannot demote, deactivate, or delete themselves).
- **Delete:** Permanently removes the account and records `user_deleted` in the audit log.

---

## Provisioning path grants

Each user starts with **zero** filesystem access in `multi_user` mode. Create a dedicated writable subdirectory per user and grant it as their default project workspace, then optionally add read-only roots for raw spectra, archives, shared lab folders, or `/public`.

### Root kinds and capability rules

| `root_kind` | Intended use | Eligible for projects / default workspace? |
| --- | --- | --- |
| `workspace` | Dedicated per-user writable resoFlow project directory | **Yes** (recommended default workspace) |
| `home` | User's home directory (typically read-only) | Only if `allow_project_root`, `create`, and `write` are explicitly set |
| `archive` | Read-only spectrometer / raw data archive | Only if explicitly allowed |
| `shared` | Lab/group shared directory | Only if explicitly allowed |
| `public` | Shared read-only reference data (`/public`) | **Never** |
| `scratch` | Temporary non-durable scratch storage | **Never** |

### Capabilities

- `browse` — list directories in the file browser and check existence via `/api/fs/validate-path`.
- `read` — open spectra, peak lists, delay/frequency lists, logs, reports, structures, and `/api/fs/read`.
- `create` — create folders (`/api/fs/mkdir`) and project directories.
- `write` — write `project.json`, fitting outputs, ChemEx run directories, structure uploads, and restores.
- `delete` — delete projects (`delete_files=true`), spectrum cleanup files, analyses, and structure files.

### Nested grant precedence

If a user holds grants on nested directories (for example read-only on `/data/extra/lab_a` via a group and read-write on `/data/extra/lab_a/alice_out` via a user grant), the **most specific (deepest canonical) matching root** determines effective capabilities. Two grants on the exact same canonical path union their capabilities.

### Provisioning via CLI

Create each user's workspace directory on the host first (inside your mounted data root):

```bash
mkdir -p /srv/resoflow/workspaces/alice
```

Then grant it using the path as the container sees it (for example `/data/projects/alice`, or the host path `/srv/resoflow/workspaces/alice` — resoFlow canonicalizes host paths through `RESOFLOW_HOST_DATA_ROOT` / `RESOFLOW_EXTRA_MOUNTS`):

```bash
# 1. Dedicated writable project workspace (default root in the file picker)
resoflow cli grants add \
  --user alice@yourlab.edu \
  --root /data/projects/alice \
  --kind workspace \
  --caps browse,read,create,write,delete \
  --display-name "My Workspace" \
  --default-workspace

# 2. Optional read-only archive root for picking spectra
resoflow cli grants add \
  --user alice@yourlab.edu \
  --root /data/extra/archive_alice \
  --kind archive \
  --caps browse,read \
  --display-name "Archive"

# 3. Inspect all active grants
resoflow cli grants list
```

### Managing shared lab groups

Use **Path Groups** to share lab directories or `/public` cleanly across multiple users:

```bash
resoflow cli groups create nmr-lab-a --description "NMR Lab A"
resoflow cli groups add-member --group nmr-lab-a --user alice@yourlab.edu
resoflow cli groups add-member --group nmr-lab-a --user bob@yourlab.edu

# Read-only lab share
resoflow cli grants add \
  --group nmr-lab-a \
  --root /data/extra/shared \
  --kind shared \
  --caps browse,read \
  --display-name "Lab A Shared"

# Read-only public reference area
resoflow cli grants add \
  --group nmr-lab-a \
  --root /data/extra/public \
  --kind public \
  --caps browse,read \
  --display-name "Public"
```

All of the above can also be managed graphically in **Admin Console → Path Grants** and **Admin Console → Groups**.

### Revoking access

```bash
resoflow cli grants revoke <grant-uuid>
# Or remove a user from a shared group:
resoflow cli groups remove-member --group nmr-lab-a --user bob@yourlab.edu
```

Revocation is immediate: subsequent API calls, unredeemed signed download tokens, and queued Celery tasks waiting in Redis are blocked before opening files.

---

## Auditing

Every sign-in, failed sign-in and password change (with the client address), administrator promotion and demotion, grant creation, update, revocation, group membership change, principal change, user deactivation/deletion, and multi-user path denial is written to `path_audit_events`.

- **UI:** open **Admin Console → Audit Log** and filter by decision (`All`, `Denials only`, `Mutations only`).
- **API:** `GET /api/admin/audit/paths` (superuser JWT required; supports `event_type`, `actor_user_id`, `subject_user_id`, `decision`, `limit`, `offset`).

---

## Post-setup verification checklist

1. Sign in as User A, open **Create New Project → Browse**:
   - The file picker opens in User A's default `Workspace` and lists only User A's granted roots (never User B's).
   - Navigating to a read-only root (`Public` or read-only `Lab Share`) hides the **New Folder** button and disables project creation.
2. Confirm User A cannot read User B's paths via direct API (`/api/fs/read` returns `403 "Path is not available to this account"`, `/api/fs/validate-path` returns `exists: false` identically for User B's real files and nonexistent paths).
3. Confirm an admin account without an explicit grant receives `403` when attempting to open User A's project or read User A's files.
4. Revoke a read-only grant and verify access fails immediately and an `access_denied` event appears in **Admin Console → Audit Log**.
