# Managing the service

The installer puts a `resoflow` command on your PATH that wraps whichever supervisor it picked, so the same commands work on Linux, WSL and macOS:

```bash
resoflow status            # service + container state, and whether the UI answers
resoflow start
resoflow stop
resoflow restart           # runs daemon-reload first, so unit-file edits are picked up
resoflow logs              # follow api and worker
resoflow logs api          # or: worker | web | postgres | redis
resoflow url               # print the web address
resoflow browse-roots ...  # see Extra browsable directories above
resoflow prune             # reclaim disk from images an update replaced
```

Start and stop walk the services in dependency order — Postgres and Redis come up first and go down last, so the database outlives its clients. Services absent from a partial install are skipped rather than reported as errors.

## Health

Four containers carry a liveness check, which `resoflow status` shows as `(healthy)`:

| Container | Check |
| --- | --- |
| `resoflow-api` | requests `/api/health` on `API_PORT` |
| `resoflow-web` | requests the web interface on the installed `WEB_PORT` |
| `resoflow-postgres` | `pg_isready` |
| `resoflow-redis` | `redis-cli ping` |

`resoflow-worker` has none: it has no endpoint to probe, and a ChemEx fit can legitimately run for a long time. A worker that has died shows in the logs and in `resoflow status`, not in a health flag.

Ask one container directly:

```bash
podman inspect resoflow-api --format '{{.State.Health.Status}}'
```

The api and web checks come from the images, so they exist only after an image built with `./containers/build.sh` from this release; an install upgraded from an older build gains them at the next rebuild.

Both `resoflow` and `resoflow-browse-roots` are symlinked into `~/.local/bin`, so **that directory needs to be on your `PATH`**. Most distributions add it automatically when it exists, but if `resoflow: command not found` comes back, add it:

```bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc   # or ~/.zshrc
source ~/.bashrc
```

The installer checks this at the end and tells you if it's missing. Either way the real scripts live in `~/.local/share/resoflow/scripts/`, so `~/.local/share/resoflow/scripts/resoflow-ctl.sh status` always works.

The underlying commands remain available if you need finer control.

**Linux / Windows (WSL 2)** — everything hangs off the pod service; restarting it cascades to all five containers:

```bash
systemctl --user status resoflow-pod.service
systemctl --user restart resoflow-pod.service
systemctl --user stop resoflow-pod.service
systemctl --user daemon-reload                          # after any unit file change
journalctl --user -u resoflow-api -u resoflow-worker -f
systemctl --user list-timers resoflow-backup.timer      # nightly backup schedule
```

On Windows, run these inside WSL. The pod stops with the distro (`wsl --shutdown`) and starts again when it next boots.

**macOS** — use the service script the installer placed in `~/.local/share/resoflow/scripts/`:

```bash
~/.local/share/resoflow/scripts/resoflow-service.sh status
~/.local/share/resoflow/scripts/resoflow-service.sh restart
~/.local/share/resoflow/scripts/resoflow-service.sh stop
podman logs -f resoflow-api
launchctl list | grep org.resoflow
```

Note that `launchctl unload` on `org.resoflow.pod` does not stop the containers — the agent is a one-shot `start` invocation. Use `resoflow-service.sh stop`. Service logs live in `~/.local/share/resoflow/logs/`.

**If `podman ps` shows nothing while the services are plainly running**, your terminal is redirecting `XDG_DATA_HOME` — snap- and flatpak-packaged terminals and editors do this — so `podman` is reading a different image store than the services use. `resoflow status` reports the store path when this happens. Building or inspecting images from such a terminal will silently act on the wrong store; run those from a normal shell, or override `XDG_DATA_HOME=~/.local/share`.
