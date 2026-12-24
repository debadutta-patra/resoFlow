# Install on Windows (WSL 2)

resoFlow runs inside a WSL 2 Linux distro; the PowerShell script is a wrapper that prepares WSL and delegates to `deploy/install.sh`.

**Before you start:**

1. **Install WSL 2** — in an *elevated* PowerShell: `wsl --install`, then reboot and create your Linux user. (The installer script checks only that `wsl.exe` exists; it does not verify the WSL version or that a distro is present.)
2. **Install Podman 3.4+ inside the distro.** The PowerShell script never checks for or installs Podman — `install.sh` will stop with an error if it's missing or too old. Both Ubuntu 22.04 (ships Podman 3.4) and Ubuntu 24.04 (ships Podman 4.9) are supported out of the box.
   ```bash
   # inside WSL
   sudo apt update && sudo apt install -y podman
   podman --version    # must be >= 3.4
   ```
3. **Clone the repo inside the WSL filesystem** (e.g. `~/resoFlow`), not on `C:\`. Repos under `/mnt/c` have no real Unix ownership, which breaks rootless Podman bind mounts and is markedly slower. The same applies to `-DataDir`.
4. **Allow the script to run** — it is unsigned, so either launch it as below or set `Set-ExecutionPolicy -Scope Process Bypass` first.

Then, from PowerShell in the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\windows\install.ps1
```

What the wrapper does, in order:

1. Checks that `wsl.exe` is available.
2. **Enables systemd** in the distro by appending `[boot]` / `systemd=true` to `/etc/wsl.conf` (as root, no `sudo` prompt), then runs `wsl --shutdown`. ⚠️ **This terminates every running WSL distro** — save and close other WSL work first. Skipped if systemd is already enabled.
3. Normalizes line endings (CRLF → LF) across `deploy/`, `containers/`, and `backend/`. This rewrites files in your working tree, so `git status` may show modifications afterwards.
4. Runs `bash deploy/install.sh` in your **default** WSL distro, passing through the parameters below. There is no way to target a non-default distro — use `wsl --set-default <distro>` if needed. Interactive prompts from `install.sh` appear in the PowerShell window unless you pass `-y`.
5. Writes `%USERPROFILE%\Desktop\resoFlow.url`, pointing at the port that was actually installed.

PowerShell parameters map onto the `install.sh` flags one-to-one:

| PowerShell | Maps to | Notes |
|---|---|---|
| `-Port` / `-p` | `--port` | Default `8080` |
| `-ApiPort` | `--api-port` | |
| `-WithNmrpipe` | `--with-nmrpipe` | [Raw spectrum processing](nmr-processing.md) |
| `-Lan` | `--lan` | |
| `-Bind` | `--bind` | |
| `-DataDir` / `-d` | `--data-dir` | Accepts a Windows path; translated via `wslpath` |
| `-Podman` | `--podman` | Path to static Podman binary, directory, or `.tar.gz` archive |
| `-UseBundledPodman` | `--use-bundled-podman` | Use bundled static Podman archive |
| `-AdminEmail` | `--admin-email` | |
| `-AdminPassword` | `--admin-password` | |
| `-AdminName` | `--admin-name` | Default `Administrator` |
| `-SkipAdmin` | `--skip-admin` | |
| `-NonInteractive` / `-y` | `-y` | |
| `-Help` | `--help` | Prints usage and exits |

```powershell
.\deploy\windows\install.ps1 -Port 50000 -DataDir "C:\resoflow_data"
.\deploy\windows\install.ps1 -Podman "C:\podman\podman-linux-amd64.tar.gz"
.\deploy\windows\install.ps1 -y -Port 8080 -AdminEmail admin@lab.org -AdminPassword secret
```

> ⚠️ **Alias trap:** `-p` means `-Port` in `install.ps1`, but `-PurgeData` in `uninstall.ps1`. Spell out `-PurgeData` when uninstalling.

**Windows networking notes:**

- `http://127.0.0.1:<port>` works from Windows thanks to WSL 2 localhost forwarding — this is the normal way to reach resoFlow.
- `-Lan` alone does **not** make resoFlow reachable from other machines. WSL 2 sits behind NAT, so you also need a `netsh interface portproxy` rule plus a Windows firewall rule. The "LAN:" address the installer prints is the NAT'd `172.x` VM address, not your Windows host's LAN IP.
- The pod stops when the distro shuts down (including `wsl --shutdown`) and starts again the next time the distro boots with systemd.
