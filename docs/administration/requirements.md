# Requirements

## Every platform

- **Podman 3.4 or later**, rootless. On Linux, Podman 3.4 (the default on Ubuntu 22.04 LTS), 4.x and 5.x are supported. A standalone static Podman binary or archive also works, without root or a package manager; see [Offline and air-gapped install](offline-install.md#using-a-static-podman-binary).
- **`curl`**, used by the installer's health check.
- **`openssl`**, for generating secrets. The installer falls back to Python if it is missing.
- **About 2–3 GB of disk** for the images, which share a common base layer, plus space for project data.

## Platform-specific

| Platform | Also needed |
| --- | --- |
| Linux | A subordinate UID/GID range for your user and a running systemd user session. See [Install on Linux](install-linux.md). |
| macOS | Homebrew Podman and a Podman machine with at least 4 CPUs, 8 GB memory and 50 GB disk. Internet access on first start, to pull Postgres and Redis. See [Install on macOS](install-macos.md). |
| Windows | WSL 2 with systemd, and Podman installed inside the Linux distro. See [Install on Windows](install-windows.md). |

## Sizing

ChemEx fits are CPU-bound and run in parallel worker processes. A workstation with 8 or more cores is comfortable for one lab; Monte Carlo and bootstrap statistics benefit most from more cores. Project data grows with the number of spectra and runs: each run keeps its ChemEx output tree and results bundle.

## Network

By default the web interface listens on `127.0.0.1` only. To serve other machines on the local network, install with `--lan` on Linux. On Windows, `--lan` also needs a port proxy and a firewall rule, and on macOS it has no effect. See [Installer options](installer-options.md).

## Browsers

Use a current version of Chrome, Firefox, Edge or Safari. The structure viewer needs WebGL.
