# Extra browsable directories

The in-app file browser is confined to the data directory you chose at install time. Anything outside it is refused with a 403 — that boundary is what keeps one lab member's account from reading the rest of the host.

When spectra genuinely live elsewhere (an instrument drive, a NAS share), name those directories and resoFlow will allow them. Two things have to line up for that to work — a bind mount into the api and worker containers, and the backend's list of permitted roots — so this is managed by tooling rather than by editing files. Setting only one half fails *silently*: an unmounted path doesn't exist inside the container, so the backend drops it without an error.

At install time:

```bash
./deploy/install.sh --extra-browse-root /mnt/spectrometer
```

Afterwards, with the `resoflow-browse-roots` command the installer puts on your PATH:

```bash
resoflow-browse-roots list
resoflow-browse-roots add /mnt/spectrometer
resoflow-browse-roots add /srv/nas/nmr /media/backup     # several at once
resoflow-browse-roots add /mnt/archive:ro                 # mounted read-only
resoflow-browse-roots remove /mnt/spectrometer
```

Give **host** paths, as your shell sees them. Each one is mounted at `/data/extra/<name>` inside the containers, `RESOFLOW_EXTRA_BROWSE_ROOTS` is regenerated to match, and `resoflow-api` and `resoflow-worker` are restarted so the change takes effect immediately. The worker gets the mount too — without it, a fit on a spectrum from that directory would fail with a missing file long after the pick appeared to succeed.

Directories inside the data directory are already browsable and are skipped. Paths containing whitespace are rejected, since they cannot be expressed in the container unit files. A directory that doesn't exist is reported rather than silently ignored.

If the command is not on your PATH, it also lives at `~/.local/share/resoflow/scripts/browse-roots.sh`.

## Multi-user deployments

On its own, `resoflow-browse-roots` opens a directory to everyone only in `single_user` workstation installs (`RESOFLOW_PATH_SCOPING_MODE=single_user`). In a shared multi-user deployment (`RESOFLOW_PATH_SCOPING_MODE=multi_user`), the command is still what mounts a directory into the containers, but mounting it gives nobody access; instead, administrators grant per-user and per-group roots (with explicit `browse`, `read`, `create`, `write`, `delete`, and project-root capabilities) from the **Admin Console → Path Grants** tab or via `python -m app.cli grants`. See [Command-line reference](../reference/cli.md#per-user-path-grants-multi_user-mode) and [Users and approvals](users-and-approvals.md).
