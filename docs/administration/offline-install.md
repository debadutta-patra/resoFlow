# Offline and air-gapped install

On a machine with internet access you do not need this page: [the installer](install-linux.md) downloads and builds everything itself. For a lab machine without it, make a bundle on a connected machine and copy it over.

## Building the bundle

```bash
./containers/build.sh          # bundle.sh does not build for you
./deploy/bundle.sh [version]
```

This produces `dist/resoflow-<version>-offline-bundle.tar.gz`, containing the pre-built images (`podman save`d as tarballs, including `postgres:16-alpine` and `redis:7-alpine`), a pinned standalone static Podman release (`5.8.4` for Linux `amd64`/`arm64`), systemd and Quadlet units, `install.sh`/`uninstall.sh`, the licences and source addresses of everything in it (`licenses/`), and a generated `INSTALL.md`. Copy that archive to the target host, extract it, and run `./install.sh` from inside — the installer auto-detects and `podman load`s any image tarballs found under its own `images/` directory, and can automatically extract and configure the bundled static Podman if Podman is missing or outdated on the host.

## Keep it on your own machines

A bundle is meant for the machines of your own group. It contains programs of other projects, and giving copies to others brings duties, such as supplying the source code of those under the GPL. Point others to the [repository](https://github.com/debadutta-patra/resoFlow) instead: the installer downloads and builds everything on their machine.

The bundle has the licence texts of these programs and the addresses of their source code in `licenses/`; `licenses/README.md` says what is where.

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
