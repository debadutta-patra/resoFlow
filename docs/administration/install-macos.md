# Install on macOS

resoFlow runs inside the Podman machine VM on macOS. Install Podman and bring the VM up **before** running the installer:

```bash
brew install podman
podman machine init --cpus 4 --memory 8192 --disk-size 50   # first time only
podman machine start
```

The installer will create a machine with those same settings (4 CPUs / 8 GB / 50 GB) if none exists, but its "is the machine up?" check can pass while the VM is merely defined and stopped — in which case the install fails later with a "Cannot connect to Podman" error. Starting it yourself first avoids that. If you already have a smaller machine, resize it rather than relying on the defaults:

```bash
podman machine stop && podman machine set --cpus 4 --memory 8192 && podman machine start
```

Then:

```bash
./deploy/install.sh
```

The installer copies `resoflow-service.sh` to `~/.local/share/resoflow/scripts/`, installs the `org.resoflow.pod` and `org.resoflow.backup` LaunchAgents into `~/Library/LaunchAgents/`, and starts the pod. `org.resoflow.pod` has `RunAtLoad`, so resoFlow comes back automatically when you log in.

**macOS-specific limitations, worth knowing before you install:**

- **`--lan` and `--bind` have no effect.** The macOS pod publishes to `127.0.0.1` unconditionally, so the deployment is local-only. Use a Linux host if you need to serve the lab.
- **Keep `--data-dir` under your home directory.** Only `$HOME` is shared into the Podman VM by default; a data dir outside it silently mounts as an empty directory inside the VM.
- **The first start needs internet access**, even with locally built resoFlow images — `postgres:16-alpine` and `redis:7-alpine` are pulled from Docker Hub on macOS.
- **Homebrew's `podman` may not be on launchd's PATH at login.** launchd agents get a minimal `PATH` that excludes `/opt/homebrew/bin` and `/usr/local/bin`, so the agent can fail at login with `Error: 'podman' CLI is not installed.` even though it works fine from Terminal. Check `~/.local/share/resoflow/logs/resoflow-service-err.log` if resoFlow isn't up after a reboot.
- ChemEx jobs spawn sibling containers through the Podman socket, which is mounted from a host path that does not exist inside the VM — expect this to be a rough edge on macOS.

Then continue with [Installer options](installer-options.md) and [Managing the service](managing-the-service.md).
