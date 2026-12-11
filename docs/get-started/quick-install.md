# Quick install

This page installs resoFlow on a single Linux workstation with Podman 5 and default settings. It takes about 15 minutes, most of it building container images. For other platforms or options, see [Administration](../administration/index.md).

## Before you start

- Linux with **rootless Podman 3.4 or later** (Podman 5 recommended) and a running systemd user session.
- `curl` and `openssl`.
- About **3 GB** of free disk for images, plus space for your spectra.
- The resoFlow source code: `git clone https://github.com/debadutta-patra/resoFlow.git`.

Check that your user has a subordinate UID range and that systemd is running for your user:

```bash
grep "^$USER:" /etc/subuid            # should print a range
systemctl --user is-system-running    # "running" or "degraded" is fine
```

If the first command prints nothing, add a range and migrate Podman:

```bash
sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$USER"
podman system migrate
```

## Install

1. Build the container images from the repository root:

    ```bash
    ./containers/build.sh
    ```

    This builds five images: `resoflow-base`, `resoflow-api`, `resoflow-worker`, `resoflow-chemex` and `resoflow-web`.

2. Run the installer and accept the defaults when prompted:

    ```bash
    ./deploy/install.sh
    ```

    The installer asks for a web port (default `8080`), a data directory (default `~/.local/share/resoflow/projects`), extra directories the file browser may reach, and an administrator account. Create the administrator account now.

3. Open `http://127.0.0.1:8080` and sign in with the administrator account.

!!! example "Screenshot placeholder · `install-first-login`"
    The resoFlow sign-in page in a browser at `http://127.0.0.1:8080`.
    Save as `assets/screens/install-first-login-light.png` and `install-first-login-dark.png`.

## Check it worked

```bash
resoflow status                      # services, containers, and whether the UI answers
podman ps --filter pod=resoflow      # five containers should be Up
```

If `resoflow` is not found, add `~/.local/bin` to your `PATH` (see [Managing the service](../administration/managing-the-service.md)).

## Next steps

- If your spectra live outside the data directory, for example on an instrument drive, [add them as browsable directories](../administration/browse-roots.md).
- Ask colleagues to register. New accounts stay inactive until you approve them in the [admin console](../user-guide/accounts.md#approving-accounts).
- Continue with [Walkthrough: first CPMG fit](cpmg-walkthrough.md).
