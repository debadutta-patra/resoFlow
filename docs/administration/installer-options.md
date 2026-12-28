# Installer options and first admin

Run without flags in a terminal, the installer prompts interactively for:

1. **Base port** for the web UI (default `8080`; the API gets `8000` if you keep the default, or `port + 1` otherwise).
2. **Host storage path** for project data — spectra, ChemEx output trees, the project JSON index (default `~/.local/share/resoflow/projects`).
3. **Additional browsable directories** — any directories outside that storage path the file browser should be able to reach (an instrument drive, a NAS mount). Blank for none; changeable later.
4. Whether to **set up raw data processing**, which downloads NMRPipe. Not asked if it is in use already, or from an offline bundle without its image.
5. Whether to **create an administrator account** now (email, full name, password), so there's a usable login the moment the pod comes up.

For scripted/unattended installs on any platform, pass CLI flags:

```bash
./deploy/install.sh -y \
  --port 50000 \
  --data-dir /mnt/nmr_data \
  --extra-browse-root /mnt/spectrometer \
  --admin-email admin@lab.org \
  --admin-password 'change-me'
```

| Flag | Description |
|---|---|
| `-p`, `--port PORT` | Base port for the web UI (default `8080`); the API port is derived from it unless overridden. |
| `--api-port PORT` | Override the internal backend API port explicitly. |
| `--lan` | Allow access over local network (binds to `0.0.0.0` instead of `127.0.0.1`). |
| `--bind IP` | Bind IP address for Web UI (default `127.0.0.1`). |
| `--multi-user` | Enable strict per-user path scoping (`RESOFLOW_PATH_SCOPING_MODE=multi_user`). See [Multi-user setup and management](multi-user-setup.md). |
| `--single-user` | Explicitly use single-user process-wide roots (`RESOFLOW_PATH_SCOPING_MODE=single_user`, default). |
| `--public-url URL` | Public HTTPS origin when served behind a reverse proxy (e.g. `https://resoflow.yourlab.edu`); derives `CORS_ORIGINS` and `RESOFLOW_TRUSTED_HOSTS`, and turns on `--multi-user` unless `--single-user` is given. See [Web server and network exposure](webserver-and-exposure.md). |
| `--cors-origins LIST` | Comma-separated allowed CORS origins (overrides `--public-url` default). |
| `--trusted-hosts LIST` | Comma-separated allowed `Host` headers (overrides `--public-url` default). |
| `--disable-registration` | Set `RESOFLOW_ALLOW_REGISTRATION=false` (admin-created accounts only). |
| `--extra-browse-root PATH` | Additional host directory the file browser may reach, beyond the data directory. Repeat for several. Add `:ro` to the path to mount it read-only. Sets up the container bind mount and the backend setting together. See [Extra browsable directories](browse-roots.md). |
| `--with-nmrpipe` | **Experimental.** Let users process raw Bruker data: builds the NMRPipe image from the official download (about 230 MB) and sets `RESOFLOW_ENABLE_PROCESSING=true`. See [Raw spectrum processing](nmr-processing.md). |
| `-d`, `--data-dir PATH` | Host directory for project/spectra storage (default `~/.local/share/resoflow/projects`). |
| `--podman PATH` | Path to Podman binary, directory, or static `.tar.gz` archive (default: uses `podman` in `$PATH` or auto-detects bundled Podman). |
| `--use-bundled-podman` | Extract and use the bundled static Podman archive from the offline distribution bundle. |
| `--podman-extract-dir DIR` | Extraction directory for static Podman archive (default: `~/.local/podman-static`). |
| `--mode MODE` | Service supervisor mode: `systemd`, `quadlet`, or `launchd` (default: auto-detected). |
| `--keep-images N` | Superseded images kept per component as rollback points (default `1`). Same as `RESOFLOW_KEEP_IMAGES`. |
| `--no-image-cleanup` | Leave superseded images on disk. Same as `RESOFLOW_IMAGE_CLEANUP=0`. |
| `--admin-email EMAIL` | Initial administrator account email. |
| `--admin-password PWD` | Initial administrator account password, 8 to 72 characters. |
| `--admin-name NAME` | Initial administrator full name (default `Administrator`). |
| `--skip-admin` / `--no-admin` | Don't create an admin account during install. |
| `-y`, `--non-interactive` | Run unattended, using flags/defaults instead of prompting. |
| `-h`, `--help` | Show usage and exit. |

## What the installer does

1. **Pre-flight checks** — verifies `podman` is available (or resolves the static binary / bundled archive), initializes `podman machine` on macOS, and verifies `systemd` on Linux/WSL.
2. **Gets the images**: from the `images/` folder if run from an offline bundle. Otherwise it downloads what is needed and builds the missing ones with `./containers/build.sh`; it asks first, unless run with `-y`. If that fails, nothing is installed or changed.
3. **Generates secrets** on first run: a Postgres password and the JWT `SECRET_KEY`, written to `~/.config/resoflow/resoflow.env` (`chmod 600`). Re-running the installer preserves those secrets — but it re-prompts from built-in defaults rather than your current settings, so see [Updating resoFlow](updating.md) before re-running it against a live install.
4. **Installs service definitions**:
   - **Linux / WSL 2**: Installs Podman 5.x Quadlets (`~/.config/containers/systemd/`) or customized systemd user units (`~/.config/systemd/user/`) invoking the resolved Podman binary.
   - **macOS**: Installs native `launchd` LaunchAgents in `~/Library/LaunchAgents/` (`org.resoflow.pod.plist`, `org.resoflow.backup.plist`).
5. **Enables the Podman socket, backup timers, and background persistence**.
6. **Starts the pod and verifies health** by polling the web interface on `http://127.0.0.1:<WEB_PORT>`.
7. **Bootstraps the administrator account**, if requested, inside the running API container.

## Creating the first administrator

If you skipped admin creation, or the installer warned that it could not create the account, create it once the pod is running:

```bash
podman exec -it resoflow-api python create_superuser.py
```
