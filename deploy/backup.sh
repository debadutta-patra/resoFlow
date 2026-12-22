#!/usr/bin/env bash
set -euo pipefail
umask 077

# resoFlow backup: the database and the settings file, plus the project files
# when RESOFLOW_BACKUP_PROJECTS=true.
#
# RESOFLOW_BACKUP_DIR chooses where they go. Point it at another disk or a
# mounted share: the default sits on the same machine and is lost with it.

CONFIG_FILE="${HOME}/.config/resoflow/resoflow.env"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
RETENTION_DAYS=14

if [ -f "${CONFIG_FILE}" ]; then
    # shellcheck source=/dev/null
    set -a
    source "${CONFIG_FILE}"
    set +a
fi

BACKUP_DIR="${RESOFLOW_BACKUP_DIR:-${HOME}/.local/share/resoflow/backups}"
TARGET_FILE="${BACKUP_DIR}/resoflow_backup_${TIMESTAMP}.sql.gz"
PG_USER="${POSTGRES_USER:-resoflow}"
PG_DB="${POSTGRES_DB:-resoflow}"
PODMAN_CMD="${PODMAN_BIN:-podman}"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}" 2>/dev/null || true

if ! "${PODMAN_CMD}" ps --filter "name=resoflow-postgres" --filter "status=running" -q | grep -q .; then
    echo "Error: resoflow-postgres is not running, so no backup was made." >&2
    exit 1
fi

# Written under a temporary name first, so a failed dump never looks complete.
trap 'rm -f "${TARGET_FILE}.part"' EXIT
echo "Creating database backup to ${TARGET_FILE}..."
"${PODMAN_CMD}" exec -i resoflow-postgres pg_dump -U "${PG_USER}" "${PG_DB}" | gzip -9 > "${TARGET_FILE}.part"
mv "${TARGET_FILE}.part" "${TARGET_FILE}"
echo "✓ Database saved ($(du -h "${TARGET_FILE}" | cut -f1))."

if [ -f "${CONFIG_FILE}" ]; then
    cp "${CONFIG_FILE}" "${BACKUP_DIR}/resoflow_env_${TIMESTAMP}.env"
    echo "✓ Settings and secrets saved. Anyone who can read this file can sign in as any user."
fi

if [ "${RESOFLOW_BACKUP_PROJECTS:-false}" = "true" ]; then
    DATA_DIR="${RESOFLOW_HOST_DATA_ROOT:-${HOME}/.local/share/resoflow/projects}"
    SNAPSHOTS="${BACKUP_DIR}/projects"
    mkdir -p "${SNAPSHOTS}"
    command -v rsync > /dev/null 2>&1 || { echo "Error: RESOFLOW_BACKUP_PROJECTS needs rsync." >&2; exit 1; }
    # Dated snapshots. Files unchanged since the last one are hard links to it,
    # so each snapshot is complete but only changes take up space.
    LATEST="$(find "${SNAPSHOTS}" -mindepth 1 -maxdepth 1 -type d ! -name '*.part' | sort | tail -n 1)"
    rm -rf "${SNAPSHOTS:?}"/*.part
    rsync -a --exclude="${BACKUP_DIR#"${DATA_DIR}"}/" ${LATEST:+--link-dest="${LATEST}"} "${DATA_DIR}/" "${SNAPSHOTS}/${TIMESTAMP}.part/"
    mv "${SNAPSHOTS}/${TIMESTAMP}.part" "${SNAPSHOTS}/${TIMESTAMP}"
    # rsync gives the snapshot the data directory's own date, which pruning would misread.
    touch "${SNAPSHOTS}/${TIMESTAMP}"
    find "${SNAPSHOTS}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +
    echo "✓ Project files saved to ${SNAPSHOTS}/${TIMESTAMP}."
fi

find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name "resoflow_backup_*.sql.gz" -o -name "resoflow_env_*.env" \) \
    -mtime +"${RETENTION_DAYS}" -delete
echo "✓ Backups older than ${RETENTION_DAYS} days removed."
