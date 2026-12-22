# Backup, restore and uninstall

The installer schedules a nightly backup at 02:00 (`resoflow-backup.timer` on Linux/WSL, `org.resoflow.backup` on macOS). By default it saves the database and the settings file:

```
~/.local/share/resoflow/backups/resoflow_backup_<YYYYmmdd_HHMMSS>.sql.gz
~/.local/share/resoflow/backups/resoflow_env_<YYYYmmdd_HHMMSS>.env
```

Backups older than **14 days are removed automatically**. The settings file holds `SECRET_KEY` and the database password, so store it as carefully as the live one.

Two settings in `~/.config/resoflow/resoflow.env` make this a full backup:

| Variable | Default | Effect |
| --- | --- | --- |
| `RESOFLOW_BACKUP_DIR` | `~/.local/share/resoflow/backups` | Where backups go. Use another disk or a mounted share: the default is lost together with the machine. |
| `RESOFLOW_BACKUP_PROJECTS` | `false` | Set to `true` to also save the data directory (projects, spectra, ChemEx output) as dated snapshots in `projects/`. Needs `rsync`. Unchanged files are hard-linked to the previous snapshot, so only changes take space, but the first one is as large as the data directory. |

Directories added with `--extra-browse-root` are not included. After changing these, run a backup once and check the result:

```bash
~/.local/share/resoflow/scripts/backup.sh
```

If the database is not running, or the dump fails, the script exits with an error and leaves no partial file. `systemctl --user status resoflow-backup.service` shows the last result.

To restore project files, stop resoFlow and copy a snapshot back with `rsync -a <snapshot>/ <data directory>/`.

To restore a database dump into a running deployment:

```bash
gunzip -c ~/.local/share/resoflow/backups/resoflow_backup_<timestamp>.sql.gz \
  | podman exec -i resoflow-postgres psql -U resoflow -d resoflow
```

> ⚠️ `./deploy/uninstall.sh --purge-data` deletes `~/.local/share/resoflow` entirely — **including the backups directory**. Never treat "purge and reinstall" as an upgrade path.

## Uninstalling

- **Linux / macOS**:
  ```bash
  ./deploy/uninstall.sh                # stops services, removes service definitions; data/config/volumes are kept
  ./deploy/uninstall.sh --purge-data    # also deletes database volumes, secrets, backups, and project data
  ```
- **Windows (PowerShell)**:
  ```powershell
  .\deploy\windows\uninstall.ps1
  .\deploy\windows\uninstall.ps1 -PurgeData
  ```

The Windows uninstaller delegates to `uninstall.sh` inside WSL and removes the Desktop shortcut. It does not remove container images, disable systemd in `/etc/wsl.conf`, or uninstall Podman.
