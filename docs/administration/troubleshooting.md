# Troubleshooting

Start with `resoflow status`, which reports the services, the containers and whether the web interface answers. Then read the API and worker logs with `resoflow logs`.

## Installation

| Symptom | Cause and fix |
|---|---|
| `Error: 'podman' is not installed` | Install Podman. On Windows this means **inside the WSL distro**, not on Windows itself. On macOS, `brew install podman`. |
| `Error: Podman 3.4 or higher is required` | Upgrade Podman (4.x or 5.x recommended), or point the installer at a static binary with `--podman PATH`. See [Offline and air-gapped install](offline-install.md#using-a-static-podman-binary). |
| `Error: 'systemctl' is not available` | systemd isn't enabled. On WSL, add `[boot]` / `systemd=true` to `/etc/wsl.conf`, then `wsl --shutdown` from Windows and reopen the distro. |
| `Warning: User '<user>' does not have a subuid mapping` | `sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$USER" && podman system migrate` |
| An image build stops with `Failed to download` or `operation timed out` | The network failed for longer than the build waits. Run the same command again: images and steps that were finished are used again. |
| `Error: Cannot start resoFlow without required container images` | You answered no when the installer offered to build them. Run it again, or run `./containers/build.sh` |
| `Error: the container images could not be built` | Usually the internet connection. Run the installer again: finished steps are not repeated |
| `Warning: Services started, but healthcheck timed out` | The web UI didn't answer within 35 s. Check `podman logs -n 50 resoflow-api`; usually a database or migration failure. |
| `Warning: Could not create admin account automatically` | The installer prints the underlying error. Create the account with `podman exec -it resoflow-api python create_superuser.py`. |

## Running

| Symptom | Cause and fix |
|---|---|
| `resoflow: command not found` | `~/.local/bin` is not on your `PATH`. Add it, or run `~/.local/share/resoflow/scripts/resoflow-ctl.sh`. See [Managing the service](managing-the-service.md). |
| `podman ps` shows nothing while the services run | Your terminal redirects `XDG_DATA_HOME` (common with snap and flatpak terminals), so Podman reads a different image store. Use a normal shell or set `XDG_DATA_HOME=~/.local/share`. |
| macOS: nothing running after login | launchd's minimal PATH may not include Homebrew's `podman`. Check `~/.local/share/resoflow/logs/resoflow-service-err.log`. |
| Rebuilt images, but the app is unchanged | Containers keep running their original image until recreated. Run `resoflow restart`. |
| API restarts in a loop after an update | A database migration failed, so the API never starts. The reason is in `resoflow logs api`. |

## Using the app

| Symptom | Cause and fix |
|---|---|
| The file browser refuses a directory (403) | The directory is outside the data directory and the extra browsable directories. Add it with `resoflow-browse-roots add PATH`. See [Extra browsable directories](browse-roots.md). |
| A fit fails with a missing file long after picking a spectrum | The directory is mounted into the API but not the worker. Add it with `resoflow-browse-roots`, which mounts it in both. |
| `The saved configuration of this analysis is damaged and cannot be read` | The file named in the message is incomplete, for example after a full disk. resoFlow does not change it. Restore it from a backup, or move it out of the analysis folder and reload the page to start with an empty configuration. |
| The **Structure** tab is missing | `RESOFLOW_ENABLE_STRUCTURE_VIEWER` is not `true`. Set it in `~/.config/resoflow/resoflow.env` and run `resoflow restart`. |
| Spectral density R_ex controls are missing | Expected: `RESOFLOW_ENABLE_EXPERIMENTAL_SDM_REX` is off by default. See [Configuration](configuration.md#feature-flags). |
| A user cannot sign in after registering | New accounts are inactive until an administrator activates them. See [Users and approvals](users-and-approvals.md). |
| `This page could not be loaded` | resoFlow was updated while the tab was open, or the server cannot be reached. Choose **Reload**. If the message comes back, check `resoflow status`. |
| A copy button says **Copy failed** | The browser refused access to the clipboard. Allow it for this site in the browser's settings, or download the file instead where the page offers it. |
| ChemEx fits never start | Check the worker: `resoflow logs worker`. On macOS, ChemEx containers are a known rough edge because the Podman socket path does not exist inside the VM. See [Execution backends](execution-backends.md). |
