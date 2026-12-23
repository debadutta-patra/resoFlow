#!/usr/bin/env bash
set -euo pipefail

# resoFlow macOS Service Supervisor Script for launchd

CONFIG_DIR="${HOME}/.config/resoflow"
ENV_FILE="${CONFIG_DIR}/resoflow.env"

ensure_podman_machine() {
    if ! command -v podman >/dev/null 2>&1; then
        echo "Error: 'podman' CLI is not installed." >&2
        exit 1
    fi

    # Check if a machine exists and is running
    if podman machine info >/dev/null 2>&1; then
        # Machine is responsive
        return 0
    fi

    echo "Starting Podman machine..."
    if ! podman machine start; then
        echo "Initializing default Podman machine..."
        podman machine init --cpus 4 --memory 8192 --disk-size 50
        podman machine start
    fi
}

start_pod() {
    ensure_podman_machine

    if [ ! -f "${ENV_FILE}" ]; then
        echo "Error: Configuration file not found at ${ENV_FILE}. Please run ./deploy/install.sh first." >&2
        exit 1
    fi

    # Check if pod exists
    if podman pod exists resoflow 2>/dev/null; then
        echo "Starting existing resoFlow pod..."
        podman pod start resoflow
    else
        echo "Creating and starting resoFlow pod..."
        # Source environment
        # shellcheck source=/dev/null
        set -a; source "${ENV_FILE}"; set +a

        WEB_PORT="${WEB_PORT:-8080}"
        API_PORT="${API_PORT:-8000}"
        DATA_DIR="${RESOFLOW_HOST_DATA_ROOT:-${HOME}/.local/share/resoflow/projects}"

        # Extra browse roots, written by install.sh / resoflow-browse-roots as
        # "host:container;host:container". Mounted into api and worker so the
        # paths in RESOFLOW_EXTRA_BROWSE_ROOTS actually exist in the container.
        EXTRA_MOUNT_ARGS=()
        if [ -n "${RESOFLOW_EXTRA_MOUNTS:-}" ]; then
            OLD_IFS="${IFS}"
            IFS=';'
            for pair in ${RESOFLOW_EXTRA_MOUNTS}; do
                [ -n "${pair}" ] || continue
                EXTRA_MOUNT_ARGS+=("-v" "${pair}")
            done
            IFS="${OLD_IFS}"
        fi

        # Ensure persistent volumes
        podman volume exists resoflow-pgdata 2>/dev/null || podman volume create resoflow-pgdata >/dev/null
        podman volume exists resoflow-redisdata 2>/dev/null || podman volume create resoflow-redisdata >/dev/null

        # The same reduced privileges as the Linux units.
        HARDEN=(--cap-drop=ALL --security-opt=no-new-privileges)
        DB_CAPS=(--cap-add=CHOWN --cap-add=DAC_OVERRIDE --cap-add=FOWNER --cap-add=SETGID --cap-add=SETUID)

        # Create pod with published web port
        podman pod create --name resoflow -p "127.0.0.1:${WEB_PORT}:${WEB_PORT}"

        # Start PostgreSQL
        podman run -d --name resoflow-postgres --pod resoflow --restart always \
            "${HARDEN[@]}" "${DB_CAPS[@]}" \
            --env-file "${ENV_FILE}" \
            -v resoflow-pgdata:/var/lib/postgresql/data:Z \
            "${POSTGRES_IMAGE:-docker.io/library/postgres:16-alpine@sha256:075f7ba66bc9b3ce7d6b8b635208ff61cd7cf1a67d71ec530eec5d7ae0cbe571}"

        # Start Redis
        podman run -d --name resoflow-redis --pod resoflow --restart always \
            "${HARDEN[@]}" "${DB_CAPS[@]}" \
            --env-file "${ENV_FILE}" \
            -v resoflow-redisdata:/data:Z \
            "${REDIS_IMAGE:-docker.io/library/redis:7-alpine@sha256:1db42ccef14898aa29bae778452d567534b59c107129cbc1163fb552de184d3c}" \
            sh -c 'exec redis-server --appendonly yes ${REDIS_PASSWORD:+--requirepass "$REDIS_PASSWORD"}'

        # Start API (Wait for PostgreSQL)
        podman run -d --name resoflow-api --pod resoflow --restart always \
            "${HARDEN[@]}" \
            --env-file "${ENV_FILE}" \
            -v "${DATA_DIR}:/data/projects" \
            ${EXTRA_MOUNT_ARGS[@]+"${EXTRA_MOUNT_ARGS[@]}"} \
            localhost/resoflow-api:latest \
            sh -c "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${API_PORT}"

        # Start Celery Worker (mount Podman socket for ChemEx container execution)
        PODMAN_SOCK="$(podman info --format '{{.Host.RemoteSocket.Path}}' 2>/dev/null || echo '/run/user/1000/podman/podman.sock')"
        podman run -d --name resoflow-worker --pod resoflow --restart always \
            "${HARDEN[@]}" \
            --env-file "${ENV_FILE}" \
            --env CONTAINER_HOST=unix:///run/podman/podman.sock \
            -v "${DATA_DIR}:/data/projects" \
            -v "${PODMAN_SOCK}:/run/podman/podman.sock" \
            ${EXTRA_MOUNT_ARGS[@]+"${EXTRA_MOUNT_ARGS[@]}"} \
            localhost/resoflow-worker:latest

        # Start Web Proxy (Caddy)
        podman run -d --name resoflow-web --pod resoflow --restart always \
            "${HARDEN[@]}" --cap-add=NET_BIND_SERVICE \
            --env-file "${ENV_FILE}" \
            localhost/resoflow-web:latest
    fi

    echo "resoFlow pod is running."
}

stop_pod() {
    echo "Stopping resoFlow pod..."
    if podman pod exists resoflow 2>/dev/null; then
        podman pod stop resoflow || true
    fi
}

status_pod() {
    ensure_podman_machine
    if podman pod exists resoflow 2>/dev/null; then
        podman pod ps --filter name=resoflow
        echo ""
        podman ps --filter pod=resoflow
    else
        echo "resoFlow pod does not exist."
    fi
}

case "${1:-start}" in
    start)
        start_pod
        ;;
    stop)
        stop_pod
        ;;
    restart)
        # Remove the pod so containers are recreated from the current images.
        # `start_pod` reuses an existing pod as-is, so without this a rebuilt
        # image (i.e. an update) would never be picked up. Persistent state
        # lives in the named volumes and the bind-mounted data dir, so removing
        # the pod is non-destructive.
        stop_pod
        if podman pod exists resoflow 2>/dev/null; then
            podman pod rm -f resoflow >/dev/null
        fi
        sleep 2
        start_pod
        ;;
    status)
        status_pod
        ;;
    *)
        echo "Usage: $0 {start|stop|restart|status}" >&2
        exit 1
        ;;
esac
