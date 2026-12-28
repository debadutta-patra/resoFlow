#!/usr/bin/env bash
set -euo pipefail

# resoFlow Offline Distribution Bundle Generator
# Packages all container images, quadlet units, and installation scripts into a self-contained archive.

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

VERSION="${1:-$(git describe --tags --always --dirty 2>/dev/null || echo "v0.1.0")}"
DIST_DIR="${REPO_ROOT}/dist"
BUNDLE_NAME="resoflow-${VERSION}-offline-bundle"
BUNDLE_DIR="${DIST_DIR}/${BUNDLE_NAME}"
ARCHIVE_PATH="${DIST_DIR}/${BUNDLE_NAME}.tar.gz"

# Pinned podman-static version for consistent behavior across installations.
# After changing it, run scripts/licenses/collect.py.
PODMAN_STATIC_VER="5.8.4"

echo -e "${BLUE}${BOLD}======================================================${NC}"
echo -e "${BLUE}${BOLD}     Building resoFlow Offline Bundle (${VERSION})    ${NC}"
echo -e "${BLUE}${BOLD}======================================================${NC}"

# 1. Clean and prepare output directory
rm -rf "${BUNDLE_DIR}" "${ARCHIVE_PATH}"
mkdir -p "${BUNDLE_DIR}/images" "${BUNDLE_DIR}/quadlet" "${BUNDLE_DIR}/systemd" "${BUNDLE_DIR}/macos" "${BUNDLE_DIR}/windows" "${BUNDLE_DIR}/podman" "${BUNDLE_DIR}/lib"

# 2. Copy Quadlet units, systemd templates, macOS/Windows assets, and lifecycle scripts
echo -e "\n${BLUE}[1/5] Copying deployment scripts and platform assets...${NC}"
cp -f "${SCRIPT_DIR}/quadlet/"* "${BUNDLE_DIR}/quadlet/"
cp -f "${SCRIPT_DIR}/systemd/"* "${BUNDLE_DIR}/systemd/" 2>/dev/null || true
cp -f "${SCRIPT_DIR}/macos/"* "${BUNDLE_DIR}/macos/" 2>/dev/null || true
cp -f "${SCRIPT_DIR}/windows/"* "${BUNDLE_DIR}/windows/" 2>/dev/null || true
cp -f "${SCRIPT_DIR}/backup.sh" "${BUNDLE_DIR}/backup.sh"
cp -f "${SCRIPT_DIR}/install.sh" "${BUNDLE_DIR}/install.sh"
cp -f "${SCRIPT_DIR}/uninstall.sh" "${BUNDLE_DIR}/uninstall.sh"
# install.sh sources lib/browse_roots.sh, and installs browse-roots.sh for
# post-install use; both must travel with the bundle.
cp -f "${SCRIPT_DIR}/lib/"* "${BUNDLE_DIR}/lib/"
cp -f "${SCRIPT_DIR}/browse-roots.sh" "${BUNDLE_DIR}/browse-roots.sh"
# Whoever gets a copy of these programs must get their licences too.
cp -R "${SCRIPT_DIR}/licenses" "${BUNDLE_DIR}/licenses"
cp -f "${REPO_ROOT}/LICENSE" "${BUNDLE_DIR}/LICENSE"
cp -f "${SCRIPT_DIR}/resoflow-ctl.sh" "${BUNDLE_DIR}/resoflow-ctl.sh"
chmod +x "${BUNDLE_DIR}/install.sh" "${BUNDLE_DIR}/uninstall.sh" "${BUNDLE_DIR}/backup.sh" "${BUNDLE_DIR}/browse-roots.sh" "${BUNDLE_DIR}/resoflow-ctl.sh" "${BUNDLE_DIR}/macos/resoflow-service.sh" 2>/dev/null || true

# 2b. Download podman-static binaries (Linux only)
echo -e "\n${BLUE}[1b/5] Downloading podman-static v${PODMAN_STATIC_VER} for Linux...${NC}"
PODMAN_STATIC_BASE="https://github.com/mgoltzsche/podman-static/releases/download/v${PODMAN_STATIC_VER}"
for arch in amd64 arm64; do
    ARCHIVE_NAME="podman-linux-${arch}.tar.gz"
    DEST="${BUNDLE_DIR}/podman/${ARCHIVE_NAME}"
    echo -e "  Downloading ${ARCHIVE_NAME}..."
    if curl -fsSL -o "${DEST}" "${PODMAN_STATIC_BASE}/${ARCHIVE_NAME}"; then
        echo -e "  ${GREEN}✓ ${ARCHIVE_NAME} downloaded.${NC}"
    else
        echo -e "  ${YELLOW}⚠ Could not download ${ARCHIVE_NAME} (architecture may not be available). Skipping.${NC}"
        rm -f "${DEST}"
    fi
done
# Record the pinned version for the installer
echo "${PODMAN_STATIC_VER}" > "${BUNDLE_DIR}/podman/VERSION"
echo -e "${GREEN}✓ Podman static binaries packaged.${NC}"

# 3. Generate INSTALL.md
echo -e "\n${BLUE}[2/5] Generating INSTALL.md documentation...${NC}"
cat << 'EOF' > "${BUNDLE_DIR}/INSTALL.md"
# resoFlow Offline Installation Guide

This archive is a standalone, self-contained distribution bundle for deploying **resoFlow** on Linux lab workstations without requiring internet access or root/sudo privileges.

---

## Prerequisites

1. **Linux Workstation** (RHEL 9, Rocky Linux 9, Fedora, Ubuntu 22.04+, Debian 12+).
2. **Podman 3.4+ or 5.x** — if not installed on the system, the installer will automatically set up a
   bundled static Podman binary (no root required). The only host-level dependencies are:
   - `newuidmap` / `newgidmap` (from `uidmap` or `shadow-utils`)
   - Entries in `/etc/subuid` and `/etc/subgid` for the installing user
   - Check with: `grep "^$USER:" /etc/subuid`
3. **Systemd User Session**:
   - Check with: `systemctl --user is-system-running`

---

## Quick Installation

Extract the bundle and run the installer:

```bash
tar -xzf resoflow-*-offline-bundle.tar.gz
cd resoflow-*-offline-bundle
./install.sh
```

The installer will interactively prompt for:
1. **Service Port**: Choose the base port (e.g. `50000` or default `8080`). The port series will automatically be allocated for container services.
2. **Accessible File System / Storage Path**: Set your preferred host directory for storing NMR spectra, project databases, and fit outputs (default: `~/.local/share/resoflow/projects`).
3. **Admin Account**: Prompt to create an initial administrator login (email, full name, secure password).

For headless or automated deployments, pass CLI flags:
```bash
./install.sh -y --port 50000 --data-dir /mnt/nmr_data --admin-email admin@lab.org --admin-password secret
```

---

## Accessing resoFlow

Once started, navigate to your configured port (e.g., http://127.0.0.1:8080 or http://127.0.0.1:50000).

---

## Service Management

All services run under your regular user account via systemd:

- **Check status**: `systemctl --user status resoflow-pod.service`
- **View live logs**: `journalctl --user -u resoflow-api -u resoflow-worker -f`
- **Restart services**: `systemctl --user restart resoflow-pod.service`
- **Stop services**: `systemctl --user stop resoflow-pod.service`

---

## Uninstallation

To remove services and Quadlet units while preserving your project data:
```bash
./uninstall.sh
```

To remove all services, configuration, and delete project data/databases:
```bash
./uninstall.sh --purge-data
```

## Third-Party Licences

resoFlow is under the GNU General Public License, version 3 or later (`LICENSE`). The licences of the other programs in this bundle, and where their source code is, are in `licenses/`; start with `licenses/README.md`. Keep that folder with every copy you pass on.

Redis 7.4 is not under an open-source licence: it is used under the Redis Source Available License 2.0 (RSALv2) or the Server Side Public License v1 (SSPLv1), at your choice.
EOF

# 4. Source image references
IMAGES_ENV="${REPO_ROOT}/containers/images.env"
if [ -f "${IMAGES_ENV}" ]; then
    # shellcheck source=/dev/null
    source "${IMAGES_ENV}"
fi

POSTGRES_IMAGE="${POSTGRES_IMAGE:-docker.io/library/postgres:16-alpine}"
REDIS_IMAGE="${REDIS_IMAGE:-docker.io/library/redis:7-alpine}"

# 5. Export Container Images
echo -e "\n${BLUE}[3/5] Exporting container images to ${BUNDLE_DIR}/images/ (this may take a few minutes)...${NC}"

# Pull by digest, then tag: an archive cannot carry a digest reference.
for pinned in "${POSTGRES_IMAGE}" "${REDIS_IMAGE}"; do
    podman image exists "${pinned}" || podman pull "${pinned}"
    podman tag "${pinned}" "${pinned%@*}"
done

# localhost/resoflow-nmrpipe must never be added: NMRPipe may only come from its own site.
IMAGES_TO_SAVE=(
    "localhost/resoflow-api:latest"
    "localhost/resoflow-worker:latest"
    "localhost/resoflow-chemex:latest"
    "localhost/resoflow-web:latest"
    "docker.io/library/postgres:16-alpine"
    "docker.io/library/redis:7-alpine"
)

# What is in each image, with its licence and source. Read from the images, so it always fits.
mkdir -p "${BUNDLE_DIR}/licenses/images"
for image in "${IMAGES_TO_SAVE[@]}"; do
    name="${image##*/}"
    bash "${REPO_ROOT}/scripts/licenses/list_image.sh" "${image}" > "${BUNDLE_DIR}/licenses/images/${name%%:*}.md"
done
echo -e "${GREEN}✓ Licences and sources listed (licenses/).${NC}"

# The GPL asks whoever passes on programs to give their source too, or to offer it in writing.
# That is a promise of the person who makes the bundle, so it needs their address.
if [ -n "${RESOFLOW_SOURCE_CONTACT:-}" ]; then
    cat << EOF > "${BUNDLE_DIR}/licenses/SOURCE-OFFER.md"
# Written offer of source code

Bundle: resoFlow ${VERSION}, made on $(date +%Y-%m-%d).

This bundle contains programs under the GNU General Public License (GPL) and the GNU Lesser General Public License (LGPL). They are listed in \`images/\` and \`podman/README.md\`, with the address of their source code.

For at least three years after giving you this bundle, and as long as we support this version, we will give anyone who asks a complete machine-readable copy of the source code that corresponds to those programs in it. We charge no more than what the copy and its delivery cost us.

Ask here, and name the version above: ${RESOFLOW_SOURCE_CONTACT}
EOF
    echo -e "${GREEN}✓ Written source offer included, from ${RESOFLOW_SOURCE_CONTACT}.${NC}"
else
    echo -e "${YELLOW}⚠ No source offer in this bundle. Before you give it to others, see 'Passing a bundle on' in docs/administration/offline-install.md.${NC}"
fi
case "${VERSION}" in
    *-dirty) echo -e "${YELLOW}⚠ Built with uncommitted changes: their source is not published, so do not pass this bundle on.${NC}" ;;
esac

echo "  Saving images: ${IMAGES_TO_SAVE[*]}"
# Without --multi-image-archive podman saves only the first image, under all these names.
podman save --multi-image-archive -o "${BUNDLE_DIR}/images/resoflow-images.tar" "${IMAGES_TO_SAVE[@]}"

echo -e "  Compressing container images archive..."
gzip -1 "${BUNDLE_DIR}/images/resoflow-images.tar"
echo -e "${GREEN}✓ Container images packaged (${BUNDLE_DIR}/images/resoflow-images.tar.gz).${NC}"

# 6. Create Tarball
echo -e "\n${BLUE}[5/5] Creating final distribution archive...${NC}"
tar -czf "${ARCHIVE_PATH}" -C "${DIST_DIR}" "${BUNDLE_NAME}"
rm -rf "${BUNDLE_DIR}"

ARCHIVE_SIZE="$(du -h "${ARCHIVE_PATH}" | cut -f1)"
echo -e "\n${GREEN}${BOLD}======================================================${NC}"
echo -e "${GREEN}${BOLD}✓ Offline bundle successfully generated!${NC}"
echo -e "  Location: ${BOLD}${ARCHIVE_PATH}${NC}"
echo -e "  Size:     ${BOLD}${ARCHIVE_SIZE}${NC}"
echo -e "${GREEN}${BOLD}======================================================${NC}"
