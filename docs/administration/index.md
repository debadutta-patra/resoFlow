# Administration

These pages are for the person who installs and maintains resoFlow for a lab. resoFlow runs on one host as a rootless Podman pod of five containers: the API, a Celery worker, Postgres, Redis and a Caddy-served web interface. No Kubernetes and no root access are needed.

## Platforms

| Platform | Container runtime | Service supervisor | Units installed to |
|---|---|---|---|
| Linux, Podman 5.x | rootless Podman | systemd user units via [Quadlet](https://docs.podman.io/en/latest/markdown/podman-systemd.unit.5.html) | `~/.config/containers/systemd/` |
| Linux, Podman 3.4+ / 4.x | rootless Podman | systemd user units | `~/.config/systemd/user/` |
| Windows 10/11 | rootless Podman **inside WSL 2** | systemd user units inside the distro | `~/.config/...` inside WSL |
| macOS 12+ | Podman machine (Linux VM) | `launchd` LaunchAgents | `~/Library/LaunchAgents/` |

Linux is the recommended platform for a shared lab server. macOS installs are local-only.

## Install

1. [Requirements](requirements.md)
2. Install on [Linux](install-linux.md), [macOS](install-macos.md) or [Windows (WSL 2)](install-windows.md), or from an [offline bundle](offline-install.md)
3. [Installer options and first admin](installer-options.md)

## Documentation in the app

In an installed deployment these pages ship with the web interface at
`http://<host>:<port>/docs`, served from the web container with no network and
no API. The app's **Help** link, in the top bar and on every project page,
opens the page for the screen you are on. The API's own reference is at
`/api/docs`, and the exported schema at `/openapi.json`.

## Run

- [Multi-user setup and management](multi-user-setup.md)
- [Web server and network exposure](webserver-and-exposure.md)
- [Known security risks](security-risks.md)
- [Managing the service](managing-the-service.md)
- [Extra browsable directories](browse-roots.md)
- [Users and approvals](users-and-approvals.md)
- [Configuration and feature flags](configuration.md)
- [Execution backends](execution-backends.md)

## Maintain

- [Updating resoFlow](updating.md)
- [Backup, restore and uninstall](backup-and-restore.md)
- [Troubleshooting](troubleshooting.md)
