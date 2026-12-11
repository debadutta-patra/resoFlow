# Backup, restore and uninstall

The installer schedules a nightly Postgres dump at 02:00 (`resoflow-backup.timer` on Linux/WSL, `org.resoflow.backup` on macOS), writing to:

```
~/.local/share/resoflow/backups/resoflow_backup_<YYYYmmdd_HHMMSS>.sql.gz
```

Dumps older than **14 days are pruned automatically**, so copy anything you want to keep long-term elsewhere. Note that the backup covers **the database only** — projects, spectra, and ChemEx output trees live in your data directory and must be archived separately:

```bash
DATA_DIR=$(grep '^RESOFLOW_HOST_DATA_ROOT=' ~/.config/resoflow/resoflow.env | cut -d= -f2)
tar -czf "resoflow-projects-$(date +%F).tar.gz" -C "$DATA_DIR" .
```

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
