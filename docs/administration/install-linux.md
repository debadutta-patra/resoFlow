# Install on Linux

On Linux, resoFlow runs as a rootless Podman pod supervised by systemd user units: Quadlet on Podman 5.x, plain systemd user services on Podman 3.4 and 4.x. The installer picks the mode for you. Check the [requirements](requirements.md) first.

## Step 1 — Prepare your user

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


## Step 2 — Run the installer

Then run the installer:

```bash
./deploy/install.sh
```

The first time, it offers to download what the container images need (a few GB) and to build them, which takes a while. There is **no image registry**: resoFlow's own images are always built on your machine (`localhost/resoflow-*`). PostgreSQL and Redis are downloaded from Docker Hub when the services start. To build the images yourself, for example after changing the code, run `./containers/build.sh`.

On a machine without internet access, make an [offline bundle](offline-install.md) on another one instead.

It keeps the pod alive after you log out by enabling `loginctl enable-linger` for your user.

To set options without prompts, see [Installer options](installer-options.md).

## Step 3 — Verify

Open `http://127.0.0.1:<WEB_PORT>` (default `8080`) and log in with the administrator account you created during install. If you skipped that step — or the installer warned that it couldn't create one — create it now:

```bash
podman exec -it resoflow-api python create_superuser.py
```

The pod name is `resoflow` and the containers are `resoflow-api`, `resoflow-worker`, `resoflow-web`, `resoflow-postgres`, and `resoflow-redis` on every platform:

```bash
podman ps --filter pod=resoflow    # all five should be Up
```
