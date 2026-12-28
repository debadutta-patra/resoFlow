#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

KEEP_IMAGES="${RESOFLOW_KEEP_IMAGES:-1}"
WITH_NMRPIPE=false
ONLY_NMRPIPE=false

usage() {
    cat << 'EOF'
Usage: ./containers/build.sh [OPTIONS]

Build the six resoFlow container images, then reclaim the disk the builds
they replace were holding.

Options:
      --nmrpipe      Also build the image that processes raw spectra. This
                     downloads NMRPipe (about 230 MB) from its official site,
                     www.ibbr.umd.edu/nmrpipe
      --only-nmrpipe Build that image and none of the others
      --keep N       Superseded builds to keep per image (default: 1)
      --no-cleanup   Build only; leave superseded images on disk
  -h, --help         Show this message

The same can be set through the environment: RESOFLOW_KEEP_IMAGES=N, or
RESOFLOW_IMAGE_CLEANUP=0 to skip the cleanup.
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --keep)       KEEP_IMAGES="${2:-1}"; shift 2 ;;
        --nmrpipe)    WITH_NMRPIPE=true; shift ;;
        --only-nmrpipe) WITH_NMRPIPE=true; ONLY_NMRPIPE=true; shift ;;
        --no-cleanup) RESOFLOW_IMAGE_CLEANUP=0; shift ;;
        -h|--help)    usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [[ ! "${KEEP_IMAGES}" =~ ^[0-9]+$ ]]; then
    echo "--keep expects a number, got '${KEEP_IMAGES}'" >&2
    exit 1
fi

# Load pinned image digests
if [[ -f "${SCRIPT_DIR}/images.env" ]]; then
    # shellcheck disable=SC1091
    source "${SCRIPT_DIR}/images.env"
fi

# shellcheck source=../deploy/lib/image_cleanup.sh
source "${ROOT_DIR}/deploy/lib/image_cleanup.sh"

# The installer may have resolved a static Podman that is not the one on
# PATH. Building with one and cleaning up with the other would address two
# different image stores.
PODMAN_EXEC="${PODMAN_BIN:-podman}"
PODMAN="${PODMAN_EXEC}"

# Detect Snap confinement (e.g. Codium / VS Code snap terminal) where podman defaults
# to snap-confined storage (~/snap/codium/.../storage) while systemd user services run
# against the host storage (~/.local/share/containers/storage).
if [[ -d "${HOME}/.local/share/containers/storage" ]]; then
    DEFAULT_GRAPH="$(${PODMAN_EXEC} info --format '{{.Store.GraphRoot}}' 2>/dev/null || true)"
    if [[ "${DEFAULT_GRAPH}" == *"/snap/"* ]]; then
        WRAPPER_DIR="$(mktemp -d)"
        WRAPPER_SCRIPT="${WRAPPER_DIR}/podman"
        cat << WRAPPER_EOF > "${WRAPPER_SCRIPT}"
#!/usr/bin/env bash
exec "${PODMAN_EXEC}" --root "${HOME}/.local/share/containers/storage" --runroot "/run/user/\$(id -u)/containers" "\$@"
WRAPPER_EOF
        chmod +x "${WRAPPER_SCRIPT}"
        PODMAN="${WRAPPER_SCRIPT}"
        trap 'rm -rf "${WRAPPER_DIR}"' EXIT
        echo "Detected Snap-confined Podman storage (${DEFAULT_GRAPH})."
        echo "Redirecting builds to host Podman storage (${HOME}/.local/share/containers/storage)."
    fi
fi

GIT_TAG=$(git -C "${ROOT_DIR}" describe --tags --always --dirty 2>/dev/null || echo "v0.1.0")

echo "=========================================================="
echo " Building resoFlow Container Images (tag: ${GIT_TAG}) "
echo "=========================================================="

cd "${ROOT_DIR}"
BUILT=0

if [[ "${ONLY_NMRPIPE}" == false ]]; then

# 1. Base scientific image
echo -e "\n--> [1/6] Building resoflow-base..."
"${PODMAN}" build --format docker \
    --build-arg UV_IMAGE="${UV_IMAGE}" \
    --build-arg PYTHON_IMAGE="${PYTHON_IMAGE}" \
    -f containers/Containerfile.base \
    -t "localhost/resoflow-base:${GIT_TAG}" \
    -t "localhost/resoflow-base:latest" \
    .

# 2. spex, whose server program goes into the API image
echo -e "\n--> [2/6] Building resoflow-spex..."
"${PODMAN}" build --format docker \
    --build-arg RUST_IMAGE="${RUST_IMAGE}" \
    --build-arg SPEX_COMMIT="${SPEX_COMMIT}" \
    -f containers/Containerfile.spex \
    -t "localhost/resoflow-spex:${GIT_TAG}" \
    -t "localhost/resoflow-spex:latest" \
    .

# 3. API image
echo -e "\n--> [3/6] Building resoflow-api..."
"${PODMAN}" build --format docker \
    -f containers/Containerfile.api \
    -t "localhost/resoflow-api:${GIT_TAG}" \
    -t "localhost/resoflow-api:latest" \
    .

# 4. Celery Worker image
echo -e "\n--> [4/6] Building resoflow-worker..."
"${PODMAN}" build --format docker \
    -f containers/Containerfile.worker \
    -t "localhost/resoflow-worker:${GIT_TAG}" \
    -t "localhost/resoflow-worker:latest" \
    .

# 5. ChemEx per-job image
echo -e "\n--> [5/6] Building resoflow-chemex..."
"${PODMAN}" build --format docker \
    --build-arg UV_IMAGE="${UV_IMAGE}" \
    --build-arg PYTHON_IMAGE="${PYTHON_IMAGE}" \
    --label "io.resoflow.chemex_version=2026.9.2" \
    -f containers/Containerfile.chemex \
    -t "localhost/resoflow-chemex:${GIT_TAG}" \
    -t "localhost/resoflow-chemex:latest" \
    .

# 6. Web Frontend image
echo -e "\n--> [6/6] Building resoflow-web..."
"${PODMAN}" build --format docker \
    --build-arg NODE_IMAGE="${NODE_IMAGE}" \
    --build-arg CADDY_IMAGE="${CADDY_IMAGE}" \
    --build-arg UV_IMAGE="${UV_IMAGE}" \
    -f containers/Containerfile.web \
    -t "localhost/resoflow-web:${GIT_TAG}" \
    -t "localhost/resoflow-web:latest" \
    .

BUILT=6
fi

# Optional: NMRPipe for processing raw spectra. Downloaded while building, never
# part of the source, the offline bundle or a registry.
if [[ "${WITH_NMRPIPE}" == true ]]; then
    BUILT=$((BUILT + 1))
    echo -e "\n--> [extra] Building resoflow-nmrpipe (downloads NMRPipe from its official site)..."
    "${PODMAN}" build --format docker \
        --build-arg DEBIAN_IMAGE="${DEBIAN_IMAGE}" \
        --build-arg NMRPIPE_SHA256SUMS="${NMRPIPE_SHA256SUMS}" \
        -f containers/Containerfile.nmrpipe \
        -t "localhost/resoflow-nmrpipe:${GIT_TAG}" \
        -t "localhost/resoflow-nmrpipe:latest" \
        .
fi

echo -e "\n=========================================================="
echo " resoFlow images built successfully: ${BUILT} "
echo "=========================================================="

# Only now, with every build finished, are the images this run replaced safe
# to drop -- a failure above leaves the previous build in place to fall back
# on. Containers still holding the old `:latest` are skipped and reclaimed by
# the cleanup that follows the restart.
echo -e "\n--> Reclaiming disk from superseded images..."
rf_image_cleanup --keep "${KEEP_IMAGES}" --current "${GIT_TAG}" --podman "${PODMAN}" || true

echo ""
"${PODMAN}" images "localhost/resoflow-*"
