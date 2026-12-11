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
| `./containers/build.sh [--no-cleanup]` | Build the five images | [Install on Linux](../administration/install-linux.md) |
| `./deploy/install.sh [options]` | Install or reconfigure | [Installer options](../administration/installer-options.md) |
| `./deploy/bundle.sh [version]` | Build an offline bundle | [Offline install](../administration/offline-install.md) |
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
