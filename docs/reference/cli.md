# Command-line reference

## `resoflow`

Installed into `~/.local/bin` by the installer. Wraps whichever service supervisor the install uses.

| Command | Effect |
| --- | --- |
| `resoflow status` | Services, containers, and whether the web interface answers |
| `resoflow start`, `resoflow stop` | Start or stop all services in dependency order |
| `resoflow restart [--no-cleanup]` | Reload unit files, recreate containers, then remove superseded images |
| `resoflow logs [api|worker|web|postgres|redis]` | Follow logs; API and worker by default |
| `resoflow url` | Print the web address |
| `resoflow browse-roots …` | Same as `resoflow-browse-roots` |
| `resoflow cli …` | Run backend admin CLI (`python -m app.cli`) inside `resoflow-api` |
| `resoflow prune [--dry-run] [--keep N] [--all-dangling]` | Remove superseded resoFlow images |

## `resoflow-browse-roots`

| Command | Effect |
| --- | --- |
| `resoflow-browse-roots list` | Show extra browsable directories |
| `resoflow-browse-roots add PATH…` | Add host directories; mounts them and restarts the API and worker |
| `resoflow-browse-roots remove PATH…` | Remove them |

## Installer and maintenance scripts

| Script | Purpose | Reference |
| --- | --- | --- |
| `./containers/build.sh [--nmrpipe \| --only-nmrpipe] [--no-cleanup]` | Build the six images; `--nmrpipe` adds the one for [raw spectrum processing](../administration/nmr-processing.md), `--only-nmrpipe` builds just that one | [Install on Linux](../administration/install-linux.md) |
| `./deploy/install.sh [options]` | Install or reconfigure | [Installer options](../administration/installer-options.md) |
| `./deploy/bundle.sh [version]` | Make a bundle for your own machines without internet access | [Offline install](../administration/offline-install.md) |
| `./deploy/uninstall.sh [--purge-data]` | Remove services; `--purge-data` also deletes data, secrets and backups | [Backup, restore and uninstall](../administration/backup-and-restore.md) |
| `~/.local/share/resoflow/scripts/backup.sh` | Dump the database now | [Backup, restore and uninstall](../administration/backup-and-restore.md) |
| `deploy/windows/install.ps1`, `uninstall.ps1` | Windows wrappers | [Install on Windows](../administration/install-windows.md) |

## Inside the API container

```bash
podman exec -it resoflow-api python create_superuser.py
```

## Rebuilding results bundles

```bash
uv run python -m app.cli rebuild-bundles --all
uv run python -m app.cli rebuild-bundles --project <project-uuid>
uv run python -m app.cli rebuild-bundles --analysis <analysis-uuid> [--force]
```

Run from `backend/` in development, or inside the API container in a deployment.

## Per-user path grants (`multi_user` mode)

```bash
# Manage per-user and group root grants
uv run python -m app.cli grants list [--user <email>] [--group <name>] [--include-inactive]
uv run python -m app.cli grants add (--user <email> | --group <name>) --root <abs-path> \
  --kind workspace|home|archive|scratch|shared|public \
  [--caps browse,read,create,write,delete] [--display-name LABEL] \
  [--allow-project-root] [--default-workspace]
uv run python -m app.cli grants revoke <grant-uuid>

# Manage shared path groups
uv run python -m app.cli groups list
uv run python -m app.cli groups create <name> [--description TEXT] [--external-id ID]
uv run python -m app.cli groups add-member --group <name> --user <email>
uv run python -m app.cli groups remove-member --group <name> --user <email>

# Create accounts directly (useful when RESOFLOW_ALLOW_REGISTRATION=false) or map principals
uv run python -m app.cli users create <email> --password <pwd> [--name NAME] [--principal ID] [--superuser] [--inactive]
uv run python -m app.cli users set-principal <email> [principal]

# Audit existing DB project/spectrum paths before switching to multi_user mode
uv run python -m app.cli audit-legacy-paths [--json]
```

## ChemEx engine

```bash
python -m resoflow.engine version
python -m resoflow.engine validate job.json
python -m resoflow.engine run job.json
python -m resoflow.preflight -e <experiment.toml>… [-p <parameters.toml>…] [-d MODEL] [--json]
```

## Development

| Command | Purpose |
| --- | --- |
| `./start_apps.sh`, `./dev.sh`, `./stop_apps.sh [--all|--down]` | Run the development stack |
| `python3 dev/contrast_audit.py [--fix] [files…]` | WCAG AA text contrast check |
| `RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py` | Regenerate structure export goldens |
