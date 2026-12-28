# Offline and air-gapped install

resoFlow has no image registry: images are always local (`localhost/...`) and the service units are set to `Pull=never`. For a lab machine without internet access, build a self-contained bundle on a connected machine and copy it over.

## Building the bundle

For an air-gapped lab machine, build a self-contained offline bundle on a connected machine instead:

```bash
./containers/build.sh          # bundle.sh does not build for you
./deploy/bundle.sh [version]
```

This produces `dist/resoflow-<version>-offline-bundle.tar.gz`, containing the pre-built images (`podman save`d as tarballs, including `postgres:16-alpine` and `redis:7-alpine`), a pinned standalone static Podman release (`5.8.4` for Linux `amd64`/`arm64`), systemd and Quadlet units, `install.sh`/`uninstall.sh`, the licence texts of Redis and PostgreSQL (`licenses/`), and a generated `INSTALL.md`. Copy that archive to the target host, extract it, and run `./install.sh` from inside — the installer auto-detects and `podman load`s any image tarballs found under its own `images/` directory, and can automatically extract and configure the bundled static Podman if Podman is missing or outdated on the host.

## Using a static Podman binary

On Linux workstations where Podman is missing, locked to an older unsupported version (< 3.4), or where you do not have root/sudo permissions to install system packages, you can point the installer directly to a standalone static Podman build (such as those provided by [podman-static](https://github.com/mgoltzsche/podman-static)):

```bash
# Point directly to an executable Podman binary:
./deploy/install.sh --podman /opt/podman-static/bin/podman

# Point to a static archive (.tar.gz):
./deploy/install.sh --podman ~/Downloads/podman-linux-amd64.tar.gz

# Use the bundled static Podman packaged inside an offline bundle:
./deploy/install.sh --use-bundled-podman
```

When a custom or static Podman is specified, the installer:
- Unpacks the archive into `~/.local/podman-static` (or `--podman-extract-dir`) and verifies executable permissions.
- Automatically selects `systemd` user service mode and customizes all service unit files (`resoflow-pod`, `resoflow-api`, `resoflow-worker`, `resoflow-postgres`, `resoflow-redis`, `resoflow-web`) to invoke this specific binary.
- Configures `Environment="PATH=...:/usr/local/bin:/usr/bin:/bin"` in the service units so Podman's helper binaries (`conmon`, `crun`, `netavark`, `fuse-overlayfs`) are properly resolved by systemd.
- Automatically sets up a user-level `podman.socket` and `podman.service` if not present on the host system, enabling Celery background workers to access `%t/podman/podman.sock` for ChemEx job execution.
- Records `PODMAN_BIN` in `~/.config/resoflow/resoflow.env` so `backup.sh` and `uninstall.sh` use the exact same Podman instance.

## Updating an air-gapped install

See [Updating resoFlow](updating.md#4-air-gapped-update).
