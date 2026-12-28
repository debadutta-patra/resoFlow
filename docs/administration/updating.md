# Updating resoFlow

There is no update script and no image registry: every resoFlow image is local (`localhost/...`) and the units are `Pull=never`. **Updating means rebuilding the images (or loading new ones) and restarting the pod.** Database migrations need no manual step — the API container runs `alembic upgrade head` on every start. The images the update replaces are cleaned up for you — see [Disk reclaimed automatically](updating.md#6-disk-reclaimed-automatically).

## 1. Back up first

```bash
~/.local/share/resoflow/scripts/backup.sh          # any platform
systemctl --user start resoflow-backup.service     # Linux / WSL equivalent
```

This saves the database and settings. Project files are included only if you have turned that on — see [Backing up and restoring](backup-and-restore.md).

## 2. Standard update (from source)

For a normal release that doesn't change service definitions or add configuration keys:

```bash
git pull
./containers/build.sh
resoflow restart
```

This works because `build.sh` re-points the `:latest` tags that the service units reference, and the restart recreates the containers from them. Restarting through `resoflow` rather than `systemctl --user restart resoflow-pod.service` (or `resoflow-service.sh restart` on macOS) is what triggers the image cleanup below; the raw supervisor commands still work and simply leave the old images on disk.

## 3. When unit files or configuration changed

If a release changes the Quadlet/systemd units, ports, or the environment template, re-run the installer — but do it **non-interactively, re-supplying your original settings**. An interactive re-run prompts from built-in defaults (`8080`, `~/.local/share/resoflow/projects`, localhost-only), not from your current configuration, so pressing Enter through it would move your install to a different port and an empty data directory. It would also reset the admin account password, since the bootstrap step upserts.

Read your current settings back first:

```bash
grep -E '^(WEB_PORT|API_PORT|RESOFLOW_HOST_DATA_ROOT)=' ~/.config/resoflow/resoflow.env
```

Then:

```bash
./deploy/install.sh -y \
  --port <WEB_PORT> \
  --data-dir <RESOFLOW_HOST_DATA_ROOT> \
  --skip-admin              # omit only if you intend to reset the admin password
                            # add --lan if the install was originally LAN-bound
```

Your `SECRET_KEY` and Postgres password are preserved (they're only generated when `resoflow.env` doesn't exist), so existing logins and the database keep working. Security settings that older installs lack are added without touching values you have set (listed in [Configuration](configuration.md)). Other new settings use their defaults until you add them. Any manual edits you made to installed unit files are overwritten.

## 4. Air-gapped update

On a connected machine, build a fresh bundle for the new version:

```bash
./containers/build.sh && ./deploy/bundle.sh
```

Copy it over, extract, and run the installer from inside the bundle with your existing settings:

```bash
tar -xzf resoflow-<version>-offline-bundle.tar.gz
cd resoflow-<version>-offline-bundle
./install.sh -y --port <WEB_PORT> --data-dir <RESOFLOW_HOST_DATA_ROOT> --skip-admin
```

The bundled `images/` directory is loaded automatically, replacing the `:latest` tags, and the installer reclaims what the load superseded once the new pod answers.

## 5. Verify

```bash
systemctl --user status resoflow-pod.service     # or resoflow-service.sh status on macOS
journalctl --user -u resoflow-api -n 50
```

Check the API logs specifically: if a migration fails, uvicorn never starts and the unit will restart in a loop. That log is where the reason appears.

Browser tabs that were open during the update still run the old version. Ask users to reload them: a page they had not opened before may otherwise say `This page could not be loaded`, with a **Reload** button.

### Results of earlier runs

If a release changes how ChemEx results are read, resoFlow reads each earlier run again when its analysis is next opened, and makes its report again. No fit is repeated. The first visit to such an analysis takes a little longer, and until then the structure viewer offers no steps or metrics for it. To do it for all analyses at once, run [`rebuild-bundles --all`](../reference/cli.md#rebuilding-results-bundles).

Reports, archives and structure scripts that users have already downloaded are not corrected. If the [changelog](../reference/changelog.md) lists a correction to them, tell your users to download them again.

## 6. Disk reclaimed automatically

`build.sh` tags every image with a git-describe version as well as `:latest`, and the multi-stage builds orphan their intermediate layers, so an update used to leave several gigabytes of superseded images behind. A build that changes nothing in an image reuses it and only adds a version tag. That cleanup now runs by itself, at each of the three points where images are replaced:

| Step | What it sweeps |
|---|---|
| `./containers/build.sh` | after all images build, never on a partial failure |
| `resoflow restart` | once the web interface answers — this is where the containers finally let go of the previous `:latest` |
| `./deploy/install.sh` | after the health check passes |

It is deliberately narrow. Only images this project built are candidates: `localhost/resoflow-*` version tags, and untagged layers carrying the `io.resoflow.managed` label. `:latest` is never removed, one superseded build per component is kept as a rollback point, each image that stays keeps one version tag, and base images — postgres, redis, python, node, caddy — are never touched, since on an air-gapped workstation they cannot be pulled back. An image some container still references is skipped and reclaimed by the next sweep.

To run it by hand, keep more history, or turn it off:

```bash
resoflow prune                      # sweep now
resoflow prune --dry-run            # list what would go, remove nothing
resoflow prune --keep 3             # keep three superseded builds per component
resoflow restart --no-cleanup       # restart, leave the old images alone
./containers/build.sh --no-cleanup
RESOFLOW_IMAGE_CLEANUP=0 ...        # disable it for any of the above
RESOFLOW_KEEP_IMAGES=3 ...          # change the default retention
```

Images built before this labelling existed cannot be recognised as resoFlow's own once they lose their tags. Sweeping those is a one-off, and not limited to this project's leftovers:

```bash
resoflow prune --all-dangling --dry-run   # check what it proposes first
resoflow prune --all-dangling
```
