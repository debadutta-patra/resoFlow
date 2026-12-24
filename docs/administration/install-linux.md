# Install on Linux

On Linux, resoFlow runs as a rootless Podman pod supervised by systemd user units: Quadlet on Podman 5.x, plain systemd user services on Podman 3.4 and 4.x. The installer picks the mode for you. Check the [requirements](requirements.md) first.

## Step 1 — Build the container images

If you have the source tree and a container build toolchain available:

```bash
./containers/build.sh
```

This builds six images in order — `resoflow-base` (shared Python/scientific base), `resoflow-spex` (writes NMRPipe scripts; copied into the API image), `resoflow-api`, `resoflow-worker`, `resoflow-chemex` (the per-job ChemEx execution image), and `resoflow-web` (built SPA + Caddy) — each tagged both `localhost/resoflow-*:latest` and with a git-describe version tag. The order matters, because later images use earlier ones.

There is **no image registry** — resoFlow images are always local (`localhost/...`) and the service units are set to `Pull=never`. You either build them on the machine or load them from an offline bundle.

On a machine without internet access, use an [offline bundle](offline-install.md) instead.

## Step 2 — Prepare your user

Make sure your user has a subuid/subgid range allocated (rootless Podman needs it) and that the systemd user session is live:

```bash
grep "^$USER:" /etc/subuid            # should print a range
systemctl --user is-system-running    # "running" or "degraded" is fine
```

If the subuid range is missing, the installer warns and continues, but containers will likely fail to start. Fix it with:

```bash
sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$USER"
podman system migrate
```


## Step 3 — Run the installer

Then run the installer:

```bash
./deploy/install.sh
```

It keeps the pod alive after you log out by enabling `loginctl enable-linger` for your user.

To set options without prompts, see [Installer options](installer-options.md).

## Step 4 — Verify

Open `http://127.0.0.1:<WEB_PORT>` (default `8080`) and log in with the administrator account you created during install. If you skipped that step — or the installer warned that it couldn't create one — create it now:

```bash
podman exec -it resoflow-api python create_superuser.py
```

The pod name is `resoflow` and the containers are `resoflow-api`, `resoflow-worker`, `resoflow-web`, `resoflow-postgres`, and `resoflow-redis` on every platform:

```bash
podman ps --filter pod=resoflow    # all five should be Up
```
