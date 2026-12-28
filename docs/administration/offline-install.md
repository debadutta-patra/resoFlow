# Offline and air-gapped install

resoFlow has no image registry: images are always local (`localhost/...`) and the service units are set to `Pull=never`. For a lab machine without internet access, build a self-contained bundle on a connected machine and copy it over.

## Building the bundle

For an air-gapped lab machine, build a self-contained offline bundle on a connected machine instead:

```bash
./containers/build.sh          # bundle.sh does not build for you
./deploy/bundle.sh [version]
```

This produces `dist/resoflow-<version>-offline-bundle.tar.gz`, containing the pre-built images (`podman save`d as tarballs, including `postgres:16-alpine` and `redis:7-alpine`), a pinned standalone static Podman release (`5.8.4` for Linux `amd64`/`arm64`), systemd and Quadlet units, `install.sh`/`uninstall.sh`, the licences and source addresses of everything in it (`licenses/`), and a generated `INSTALL.md`. Copy that archive to the target host, extract it, and run `./install.sh` from inside — the installer auto-detects and `podman load`s any image tarballs found under its own `images/` directory, and can automatically extract and configure the bundled static Podman if Podman is missing or outdated on the host.

## Passing a bundle on

Using a bundle on your own machines needs nothing more. If you give it to others, you pass on not only resoFlow but also the programs in it, and their licences ask for two things:

- **The licence texts.** They are in `licenses/`; keep that folder with every copy. `licenses/README.md` says what is where.
- **The source code of the programs under the GPL and LGPL.** `licenses/` lists where the source of each version is published. The GPL also wants you to supply it yourself or to offer it in writing, for at least three years. To put such an offer into the bundle, give an address where people can reach you:

```bash
RESOFLOW_SOURCE_CONTACT="you@example.org" ./deploy/bundle.sh v1.2.0
```

The offer (`licenses/SOURCE-OFFER.md`) is a promise that you make, so keep the sources you may be asked for: the published addresses can disappear. Without an address, `bundle.sh` leaves the offer out and says so.

Make bundles for others from a published version. A bundle whose version ends in `-dirty` contains changes whose source is nowhere to be found.

Redis 7.4 is not under an open-source licence; among other things, its terms do not allow offering Redis itself to others as a managed service. This section is a summary and not legal advice.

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
