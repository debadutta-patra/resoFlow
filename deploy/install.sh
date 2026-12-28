#!/usr/bin/env bash
set -euo pipefail

# resoFlow Cross-Platform Podman Deployment Script (Linux, macOS, Windows WSL 2)

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Default settings
BASE_PORT="8080"
API_PORT=""
DATA_DIR="${HOME}/.local/share/resoflow/projects"
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
ADMIN_NAME="Administrator"
CREATE_ADMIN=""
NON_INTERACTIVE=false
BIND_HOST="127.0.0.1"
PATH_SCOPING_MODE="single_user"
PATH_SCOPING_GIVEN=false
PUBLIC_URL=""
CUSTOM_CORS_ORIGINS=""
CUSTOM_TRUSTED_HOSTS=""
ALLOW_REGISTRATION=""
EXTRA_BROWSE_ROOTS=()
EXTRA_ROOTS_GIVEN=false
KEEP_IMAGES="${RESOFLOW_KEEP_IMAGES:-1}"

# Podman binary and supervisor options
PODMAN_CUSTOM_PATH="${PODMAN_BIN:-${PODMAN_PATH:-}}"
USE_BUNDLED_PODMAN=false
PODMAN_EXTRACT_DIR="${HOME}/.local/podman-static"
FORCE_DEPLOY_MODE=""
WITH_NMRPIPE=false
IS_CUSTOM_PODMAN=false
PODMAN_BIN="podman"

OS_TYPE="$(uname -s)"

usage() {
    cat << 'EOF'
Usage: ./deploy/install.sh [OPTIONS]

Options:
  -p, --port PORT          Base port for resoFlow services (default: 8080)
                           Allocates PORT for Web UI and PORT+1 for API (or 8000 if port is 8080)
      --api-port PORT      Override internal backend API port
      --lan                Allow access over local network (binds to 0.0.0.0 instead of 127.0.0.1)
      --bind IP            Bind IP address for Web UI (default: 127.0.0.1)
      --multi-user         Enable strict per-user path scoping (RESOFLOW_PATH_SCOPING_MODE=multi_user)
      --single-user        Use process-wide browse roots (RESOFLOW_PATH_SCOPING_MODE=single_user, default)
      --public-url URL     Public HTTPS origin when served behind a reverse proxy
                           (e.g. https://resoflow.yourlab.edu); configures CORS & trusted
                           hosts, and turns on --multi-user unless --single-user is given
      --cors-origins LIST  Comma-separated allowed CORS origins (optional)
      --trusted-hosts LIST Comma-separated allowed Host headers (optional)
      --disable-registration
                           Disable public self-registration (admin-created accounts only)
      --with-nmrpipe       Let users process raw Bruker data. Builds the NMRPipe image,
                           which downloads NMRPipe (about 230 MB) from its official
                           site, and sets RESOFLOW_ENABLE_PROCESSING=true
  -d, --data-dir PATH      Host storage directory for projects and spectra
                           (default: ~/.local/share/resoflow/projects)
      --extra-browse-root PATH
                           Additional host directory the file explorer may browse,
                           beyond the data directory. Repeat for several. The bind
                           mount and backend setting are wired up for you.
                           Add ":ro" to the path to mount it read-only.
                           Change later with: resoflow-browse-roots add|remove PATH
      --podman PATH        Path to Podman binary, directory, or static .tar.gz archive
                           (default: uses 'podman' in PATH or auto-detects bundled static Podman)
      --use-bundled-podman Extract and use bundled static Podman archive from offline bundle
      --podman-extract-dir DIR
                           Extraction directory for static Podman archive (default: ~/.local/podman-static)
      --mode MODE          Service supervisor mode: systemd, quadlet, launchd (default: auto)
      --admin-email EMAIL  Initial administrator account email
      --admin-password PWD Initial administrator account password
      --admin-name NAME    Initial administrator full name (default: "Administrator")
      --skip-admin         Skip administrator account creation
      --keep-images N      Superseded container images to keep per component once
                           the new ones are running (default: 1, i.e. one rollback
                           point). Base images are never removed.
      --no-image-cleanup   Leave superseded container images on disk
  -y, --non-interactive    Run non-interactively with provided flags or defaults
  -h, --help               Show this help message and exit

Examples:
  ./deploy/install.sh
  ./deploy/install.sh --podman /opt/podman-static/podman
  ./deploy/install.sh --podman ./podman-linux-amd64.tar.gz
  ./deploy/install.sh --lan --port 50000 --data-dir /data
  ./deploy/install.sh --data-dir /data --extra-browse-root /mnt/spectrometer
  ./deploy/install.sh -y --port 8080 --admin-email admin@lab.org --admin-password secret
EOF
    exit 0
}

# Parse command-line options
while [[ $# -gt 0 ]]; do
    case "$1" in
        -p|--port)
            BASE_PORT="$2"
            shift 2
            ;;
        --api-port)
            API_PORT="$2"
            shift 2
            ;;
        --lan)
            BIND_HOST="0.0.0.0"
            shift
            ;;
        --bind)
            BIND_HOST="$2"
            shift 2
            ;;
        --multi-user)
            PATH_SCOPING_MODE="multi_user"
            PATH_SCOPING_GIVEN=true
            shift
            ;;
        --single-user)
            PATH_SCOPING_MODE="single_user"
            PATH_SCOPING_GIVEN=true
            shift
            ;;
        --public-url)
            PUBLIC_URL="${2%/}"
            shift 2
            ;;
        --cors-origins)
            CUSTOM_CORS_ORIGINS="$2"
            shift 2
            ;;
        --trusted-hosts)
            CUSTOM_TRUSTED_HOSTS="$2"
            shift 2
            ;;
        --disable-registration)
            ALLOW_REGISTRATION="false"
            shift
            ;;
        --with-nmrpipe)
            WITH_NMRPIPE=true
            shift
            ;;
        -d|--data-dir)
            DATA_DIR="$2"
            shift 2
            ;;
        --extra-browse-root|--extra-browse-roots)
            EXTRA_BROWSE_ROOTS+=("$2")
            EXTRA_ROOTS_GIVEN=true
            shift 2
            ;;
        --podman|--podman-bin|--podman-path)
            PODMAN_CUSTOM_PATH="$2"
            shift 2
            ;;
        --use-bundled-podman)
            USE_BUNDLED_PODMAN=true
            shift
            ;;
        --podman-extract-dir)
            PODMAN_EXTRACT_DIR="$2"
            shift 2
            ;;
        --mode)
            FORCE_DEPLOY_MODE="$2"
            shift 2
            ;;
        --admin-email)
            ADMIN_EMAIL="$2"
            CREATE_ADMIN="true"
            shift 2
            ;;
        --admin-password)
            ADMIN_PASSWORD="$2"
            CREATE_ADMIN="true"
            shift 2
            ;;
        --admin-name)
            ADMIN_NAME="$2"
            shift 2
            ;;
        --skip-admin|--no-admin)
            CREATE_ADMIN="false"
            shift
            ;;
        --keep-images)
            KEEP_IMAGES="$2"
            if ! [[ "${KEEP_IMAGES}" =~ ^[0-9]+$ ]]; then
                echo -e "${RED}--keep-images expects a number, got '${KEEP_IMAGES}'${NC}" >&2
                exit 1
            fi
            shift 2
            ;;
        --no-image-cleanup)
            RESOFLOW_IMAGE_CLEANUP=0
            shift
            ;;
        -y|--non-interactive)
            NON_INTERACTIVE=true
            shift
            ;;
        -h|--help)
            usage
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}" >&2
            echo "Use --help for usage information." >&2
            exit 1
            ;;
    esac
done

echo -e "${BLUE}${BOLD}======================================================${NC}"
echo -e "${BLUE}${BOLD}              resoFlow Podman Installer               ${NC}"
echo -e "${BLUE}${BOLD}======================================================${NC}"

# Helper functions for Podman resolution
detect_bundled_podman() {
    local machine_arch
    machine_arch="$(uname -m)"
    local arch="amd64"
    case "${machine_arch}" in
        x86_64) arch="amd64" ;;
        aarch64|arm64) arch="arm64" ;;
    esac
    local bundled="${SCRIPT_DIR}/podman/podman-linux-${arch}.tar.gz"
    if [ -f "${bundled}" ]; then
        echo "${bundled}"
    fi
}

extract_podman_archive() {
    local archive="$1"
    local target_dir="$2"
    # The output is the path of the program, so messages go to stderr.
    echo -e "${BLUE}Extracting static Podman from ${archive} to ${target_dir}...${NC}" >&2
    mkdir -p "${target_dir}"
    tar -xzf "${archive}" -C "${target_dir}"

    local found_bin=""
    for cand in "${target_dir}/usr/local/bin/podman" "${target_dir}/bin/podman" "${target_dir}/podman"; do
        if [ -x "${cand}" ]; then
            found_bin="${cand}"
            break
        fi
    done
    if [ -z "${found_bin}" ]; then
        found_bin="$(find "${target_dir}" -type f -name podman -perm -111 2>/dev/null | head -1)"
    fi

    if [ -n "${found_bin}" ]; then
        chmod +x "${found_bin}" 2>/dev/null || true
        local bin_dir
        bin_dir="$(dirname "${found_bin}")"
        chmod +x "${bin_dir}"/* 2>/dev/null || true
        echo "${found_bin}"
        return 0
    fi
    return 1
}

resolve_podman_from_path() {
    local p="$1"
    if [[ "${p}" == ~* ]]; then
        p="${HOME}${p#\~}"
    fi

    # Case 1: Archive (.tar.gz, .tgz, .tar)
    if [ -f "${p}" ] && [[ "${p}" =~ \.t(ar\.)?gz$|\.tar$ ]]; then
        local extracted
        if extracted="$(extract_podman_archive "${p}" "${PODMAN_EXTRACT_DIR}")"; then
            echo "${extracted}"
            return 0
        fi
        return 1
    fi

    # Case 2: Directory
    if [ -d "${p}" ]; then
        for cand in "${p}/bin/podman" "${p}/usr/local/bin/podman" "${p}/usr/bin/podman" "${p}/podman"; do
            if [ -x "${cand}" ]; then
                echo "${cand}"
                return 0
            fi
        done
        local found_bin
        found_bin="$(find "${p}" -type f -name podman -perm -111 2>/dev/null | head -1)"
        if [ -n "${found_bin}" ]; then
            echo "${found_bin}"
            return 0
        fi
        return 1
    fi

    # Case 3: Executable file
    if [ -f "${p}" ]; then
        chmod +x "${p}" 2>/dev/null || true
        if [ -x "${p}" ]; then
            echo "${p}"
            return 0
        fi
        return 1
    fi

    return 1
}

# 1. Pre-flight checks: Resolve Podman binary
BUNDLED_PODMAN_ARCHIVE="$(detect_bundled_podman)"

if [ -n "${PODMAN_CUSTOM_PATH}" ]; then
    if [ "${PODMAN_CUSTOM_PATH}" = "bundled" ]; then
        if [ -n "${BUNDLED_PODMAN_ARCHIVE}" ]; then
            if RESOLVED_BIN="$(extract_podman_archive "${BUNDLED_PODMAN_ARCHIVE}" "${PODMAN_EXTRACT_DIR}")"; then
                PODMAN_BIN="${RESOLVED_BIN}"
                IS_CUSTOM_PODMAN=true
            else
                echo -e "${RED}Error: Failed to extract bundled static Podman from ${BUNDLED_PODMAN_ARCHIVE}.${NC}" >&2
                exit 1
            fi
        else
            echo -e "${RED}Error: 'bundled' Podman requested but no bundled archive was found in ${SCRIPT_DIR}/podman.${NC}" >&2
            exit 1
        fi
    else
        if RESOLVED_BIN="$(resolve_podman_from_path "${PODMAN_CUSTOM_PATH}")"; then
            PODMAN_BIN="${RESOLVED_BIN}"
            IS_CUSTOM_PODMAN=true
            echo -e "${GREEN}✓ Using specified Podman binary: ${PODMAN_BIN}${NC}"
        else
            echo -e "${RED}Error: Could not resolve executable Podman from '${PODMAN_CUSTOM_PATH}'.${NC}" >&2
            exit 1
        fi
    fi
elif [ "${USE_BUNDLED_PODMAN}" = true ]; then
    if [ -n "${BUNDLED_PODMAN_ARCHIVE}" ]; then
        if RESOLVED_BIN="$(extract_podman_archive "${BUNDLED_PODMAN_ARCHIVE}" "${PODMAN_EXTRACT_DIR}")"; then
            PODMAN_BIN="${RESOLVED_BIN}"
            IS_CUSTOM_PODMAN=true
            echo -e "${GREEN}✓ Using bundled static Podman: ${PODMAN_BIN}${NC}"
        else
            echo -e "${RED}Error: Failed to extract bundled static Podman.${NC}" >&2
            exit 1
        fi
    else
        echo -e "${RED}Error: --use-bundled-podman requested but no bundled archive was found in ${SCRIPT_DIR}/podman.${NC}" >&2
        exit 1
    fi
elif ! command -v podman > /dev/null 2>&1; then
    if [ -n "${BUNDLED_PODMAN_ARCHIVE}" ]; then
        DO_USE_BUNDLED=true
        if [ -t 0 ] && [ "$NON_INTERACTIVE" = false ]; then
            echo -e "\n${YELLOW}'podman' command was not found on your system.${NC}"
            echo -e "A bundled static Podman archive is available: ${BOLD}${BUNDLED_PODMAN_ARCHIVE}${NC}"
            read -r -p "Install and use the bundled static Podman? [Y/n]: " input_use_bundled
            case "${input_use_bundled}" in
                [nN]|[nN][oO]) DO_USE_BUNDLED=false ;;
                *) DO_USE_BUNDLED=true ;;
            esac
        fi
        if [ "${DO_USE_BUNDLED}" = true ]; then
            if RESOLVED_BIN="$(extract_podman_archive "${BUNDLED_PODMAN_ARCHIVE}" "${PODMAN_EXTRACT_DIR}")"; then
                PODMAN_BIN="${RESOLVED_BIN}"
                IS_CUSTOM_PODMAN=true
                echo -e "${GREEN}✓ Installed bundled static Podman: ${PODMAN_BIN}${NC}"
            else
                echo -e "${RED}Error: Failed to extract bundled static Podman.${NC}" >&2
                exit 1
            fi
        else
            echo -e "${RED}Error: Podman is required. You can specify a static binary with: ./deploy/install.sh --podman PATH${NC}" >&2
            exit 1
        fi
    else
        echo -e "${RED}Error: 'podman' is not installed or not in PATH.${NC}" >&2
        for manager in "apt-get:sudo apt-get install -y podman" "dnf:sudo dnf install -y podman" \
            "zypper:sudo zypper install -y podman" "pacman:sudo pacman -S podman"; do
            if [ "${OS_TYPE}" != "Darwin" ] && command -v "${manager%%:*}" > /dev/null 2>&1; then
                echo -e "${YELLOW}Install it with: ${manager#*:}${NC}" >&2
                break
            fi
        done
        echo -e "${YELLOW}You can point to a static binary or archive using: ./deploy/install.sh --podman /path/to/podman${NC}" >&2
        if [ "${OS_TYPE}" = "Darwin" ]; then
            echo -e "${YELLOW}On macOS, install via Homebrew: brew install podman${NC}" >&2
        fi
        exit 1
    fi
else
    PODMAN_BIN="$(command -v podman)"
fi

# Ensure the directory containing the Podman binary and its helpers (conmon, crun, etc.) is on PATH
PODMAN_BIN_DIR="$(cd "$(dirname "${PODMAN_BIN}")" 2>/dev/null && pwd || dirname "${PODMAN_BIN}")"
export PATH="${PODMAN_BIN_DIR}:${PATH}"

PODMAN_RAW_VER="$("${PODMAN_BIN}" --version 2>&1 || true)"
PODMAN_VER="$(echo "${PODMAN_RAW_VER}" | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -1)"
PODMAN_MAJOR="$(echo "${PODMAN_VER}" | cut -d. -f1)"
PODMAN_MINOR="$(echo "${PODMAN_VER}" | cut -d. -f2)"
PODMAN_MINOR="${PODMAN_MINOR:-0}"

if [ -z "${PODMAN_MAJOR}" ] || [ "${PODMAN_MAJOR}" -lt 3 ] || { [ "${PODMAN_MAJOR}" -eq 3 ] && [ "${PODMAN_MINOR}" -lt 4 ]; }; then
    echo -e "${RED}Error: Podman 3.4 or higher is required.${NC}" >&2
    echo -e "${RED}Detected: ${PODMAN_RAW_VER}${NC}" >&2
    if [ -n "${BUNDLED_PODMAN_ARCHIVE}" ] && [ "${IS_CUSTOM_PODMAN}" = false ]; then
        echo -e "${YELLOW}A bundled static Podman 5.x is available in this bundle. Re-run with: ./deploy/install.sh --use-bundled-podman${NC}" >&2
    else
        echo -e "${YELLOW}Please upgrade Podman to version 3.4+ (4.x/5.x recommended), or specify a static binary with --podman PATH.${NC}" >&2
    fi
    exit 1
fi

# Determine deployment mode and OS-specific pre-flight
if [ "${OS_TYPE}" = "Darwin" ]; then
    DEPLOY_MODE="launchd"
    SELINUX_MOUNT=""
    echo -e "${BLUE}Detected OS: macOS (Darwin). Setting up launchd service supervisor...${NC}"

    # Ensure Podman machine is operational
    if ! "${PODMAN_BIN}" machine info >/dev/null 2>&1; then
        echo -e "\n${YELLOW}Podman machine is not currently running. Attempting to start default machine...${NC}"
        if ! "${PODMAN_BIN}" machine start 2>/dev/null; then
            echo -e "${BLUE}Initializing new Podman machine (4 CPUs, 8GB RAM, 50GB disk)...${NC}"
            "${PODMAN_BIN}" machine init --cpus 4 --memory 8192 --disk-size 50
            "${PODMAN_BIN}" machine start
        fi
        echo -e "${GREEN}✓ Podman machine is active.${NC}"
    fi
else
    # Linux / Windows WSL 2
    SELINUX_MOUNT=":z"
    if [ -n "${FORCE_DEPLOY_MODE}" ]; then
        DEPLOY_MODE="${FORCE_DEPLOY_MODE}"
    elif [ "${IS_CUSTOM_PODMAN}" = true ]; then
        # Custom/static podman does not register podman-systemd-generator in host systemd
        DEPLOY_MODE="systemd"
    elif [ "${PODMAN_MAJOR}" -ge 5 ] && { [ -f "/usr/lib/systemd/user-generators/podman-user-generator" ] || [ -f "/usr/lib/systemd/user-generators/podman-systemd-generator" ] || [ -f "/usr/lib/systemd/system-generators/podman-system-generator" ]; }; then
        DEPLOY_MODE="quadlet"
    else
        DEPLOY_MODE="systemd"
    fi

    if ! command -v systemctl > /dev/null 2>&1; then
        echo -e "${RED}Error: 'systemctl' is not available. Systemd is required for resoFlow services on Linux / WSL.${NC}" >&2
        if grep -qi microsoft /proc/version 2>/dev/null; then
            echo -e "${YELLOW}On Windows WSL 2, enable systemd in /etc/wsl.conf with: [boot] systemd=true${NC}" >&2
        fi
        exit 1
    fi

    # Check subuid/subgid mapping
    if [ ! -r /etc/subuid ] || ! grep -q "^${USER}:" /etc/subuid 2>/dev/null; then
        echo -e "${YELLOW}Warning: User '${USER}' does not have a subuid mapping in /etc/subuid. Rootless Podman may fail.${NC}"
    fi
fi

# NMRPipe is never part of resoFlow: its image is built here from the official
# download, or was loaded into Podman by hand (offline machines).
NMRPIPE_IMAGE="localhost/resoflow-nmrpipe:latest"
nmrpipe_image_exists() {
    "${PODMAN_BIN}" image exists "${NMRPIPE_IMAGE}" 2>/dev/null
}
CAN_GET_NMRPIPE=false
if [ -f "${REPO_ROOT}/containers/Containerfile.nmrpipe" ] || nmrpipe_image_exists; then
    CAN_GET_NMRPIPE=true
fi
PROCESSING_ON=false
if grep -qs "^RESOFLOW_ENABLE_PROCESSING=true" "${HOME}/.config/resoflow/resoflow.env"; then
    PROCESSING_ON=true
fi

# 2. Interactive configuration prompts (if TTY & interactive mode)
IS_TTY=false
if [ -t 0 ] && [ "$NON_INTERACTIVE" = false ]; then
    IS_TTY=true
fi

if [ "$IS_TTY" = true ]; then
    echo -e "\n${BOLD}--- Setup Configuration ---${NC}"

    # Port prompt
    read -r -p "Base port for resoFlow web interface [${BASE_PORT}]: " input_port
    if [ -n "${input_port}" ]; then
        BASE_PORT="${input_port}"
    fi

    # LAN prompt
    if [ "${BIND_HOST}" = "127.0.0.1" ]; then
        read -r -p "Allow access over local area network (LAN)? [y/N]: " input_lan
        case "${input_lan}" in
            [yY]|[yY][eE][sS])
                BIND_HOST="0.0.0.0"
                ;;
            *)
                BIND_HOST="127.0.0.1"
                ;;
        esac
    fi

    # Multi-user path scoping prompt
    if [ "${PATH_SCOPING_GIVEN}" = false ]; then
        echo ""
        echo "Deployment isolation mode:"
        echo "  - single_user: one researcher or trusted workstation sharing the configured roots."
        echo "  - multi_user:  shared server; each user can only access directories explicitly granted to them."
        read -r -p "Enable strict multi-user per-user path scoping? [y/N]: " input_multi
        case "${input_multi}" in
            [yY]|[yY][eE][sS])
                PATH_SCOPING_MODE="multi_user"
                PATH_SCOPING_GIVEN=true
                ;;
            *)
                PATH_SCOPING_MODE="single_user"
                ;;
        esac
    fi

    # Accessible filesystem prompt
    read -r -p "Host accessible storage path for projects & spectra [${DATA_DIR}]: " input_data_dir
    if [ -n "${input_data_dir}" ]; then
        DATA_DIR="${input_data_dir}"
    fi

    # Extra browse roots prompt. The explorer is confined to the data directory
    # above; anything else a user needs to reach has to be named here (or later
    # with resoflow-browse-roots).
    if [ "${EXTRA_ROOTS_GIVEN}" = false ]; then
        echo ""
        echo "The file browser is limited to the storage path above."
        echo "If spectra live elsewhere (an instrument drive, a NAS mount), list those"
        echo "directories now, separated by spaces. Leave blank for none."
        read -r -p "Additional browsable directories []: " input_extra_roots
        if [ -n "${input_extra_roots}" ]; then
            # shellcheck disable=SC2206
            EXTRA_BROWSE_ROOTS=(${input_extra_roots})
            EXTRA_ROOTS_GIVEN=true
        fi
    fi

    # NMRPipe prompt, unless it is in use already
    if [ "${WITH_NMRPIPE}" = false ] && [ "${PROCESSING_ON}" = false ] && [ "${CAN_GET_NMRPIPE}" = true ]; then
        echo ""
        echo "resoFlow can process raw Bruker pseudo-3D data with NMRPipe (experimental)."
        echo "NMRPipe is downloaded from its official site, about 230 MB."
        read -r -p "Set up raw data processing? [y/N]: " input_nmrpipe
        case "${input_nmrpipe}" in
            [yY]|[yY][eE][sS]) WITH_NMRPIPE=true ;;
        esac
    fi

    # Admin account prompt
    if [ -z "${CREATE_ADMIN}" ]; then
        echo ""
        read -r -p "Create an administrator account now? [Y/n]: " input_create_admin
        case "${input_create_admin}" in
            [nN]|[nN][oO])
                CREATE_ADMIN="false"
                ;;
            *)
                CREATE_ADMIN="true"
                ;;
        esac
    fi

    if [ "${CREATE_ADMIN}" = "true" ] && { [ -z "${ADMIN_EMAIL}" ] || [ -z "${ADMIN_PASSWORD}" ]; }; then
        echo -e "\n${BOLD}--- Administrator Account Setup ---${NC}"
        while [ -z "${ADMIN_EMAIL}" ]; do
            read -r -p "Admin Email: " input_email
            input_email="$(echo "${input_email}" | tr -d '[:space:]')"
            if [[ "${input_email}" == *"@"* ]]; then
                ADMIN_EMAIL="${input_email}"
            else
                echo -e "${RED}Please enter a valid email address.${NC}"
            fi
        done

        read -r -p "Admin Full Name [${ADMIN_NAME}]: " input_name
        if [ -n "${input_name}" ]; then
            ADMIN_NAME="${input_name}"
        fi

        while [ -z "${ADMIN_PASSWORD}" ]; do
            read -r -s -p "Admin Password: " pwd1
            echo ""
            read -r -s -p "Confirm Admin Password: " pwd2
            echo ""
            if [ "${#pwd1}" -lt 8 ]; then
                echo -e "${RED}Use at least 8 characters.${NC}"
            elif [ "${pwd1}" != "${pwd2}" ]; then
                echo -e "${RED}Passwords do not match. Please try again.${NC}"
            else
                ADMIN_PASSWORD="${pwd1}"
            fi
        done
    fi
fi

# The app refuses shorter passwords; say so now rather than after the install.
if [ -n "${ADMIN_PASSWORD}" ] && { [ "${#ADMIN_PASSWORD}" -lt 8 ] || [ "$(printf '%s' "${ADMIN_PASSWORD}" | wc -c)" -gt 72 ]; }; then
    echo -e "${RED}Error: the administrator password must be 8 to 72 characters.${NC}" >&2
    exit 1
fi

# A public URL means people who should not see each other's files, so it turns on
# per-user path scoping unless --single-user was given.
if [ -n "${PUBLIC_URL}" ] && [ "${PATH_SCOPING_GIVEN}" = false ]; then
    PATH_SCOPING_MODE="multi_user"
    PATH_SCOPING_GIVEN=true
    echo -e "${YELLOW}--public-url enables multi-user path scoping. Users see no files until they are granted a directory.${NC}"
elif [ -n "${PUBLIC_URL}" ] && [ "${PATH_SCOPING_MODE}" = "single_user" ]; then
    echo -e "${YELLOW}Warning: --public-url with single-user mode lets every account browse all configured directories.${NC}"
fi

# On an update, report the mode the install already uses.
if [ "${PATH_SCOPING_GIVEN}" = false ] && [ -f "${HOME}/.config/resoflow/resoflow.env" ]; then
    EXISTING_MODE="$(sed -n 's/^RESOFLOW_PATH_SCOPING_MODE=//p' "${HOME}/.config/resoflow/resoflow.env" | tail -n 1)"
    PATH_SCOPING_MODE="${EXISTING_MODE:-${PATH_SCOPING_MODE}}"
fi

# Expand and normalize DATA_DIR
if [[ "${DATA_DIR}" == ~* ]]; then
    DATA_DIR="${HOME}${DATA_DIR#\~}"
fi
DATA_DIR="$(mkdir -p "${DATA_DIR}" 2>/dev/null && cd "${DATA_DIR}" && pwd || echo "${DATA_DIR}")"
if [ ! -w "${DATA_DIR}" ]; then
    echo -e "${YELLOW}Warning: Data directory '${DATA_DIR}' is not writable by user '${USER}'.${NC}"
fi

# Resolve WEB_PORT and API_PORT
WEB_PORT="${BASE_PORT}"
if [ -z "${API_PORT}" ]; then
    if [ "${WEB_PORT}" = "8080" ]; then
        API_PORT="8000"
    else
        API_PORT="$((WEB_PORT + 1))"
    fi
fi

echo -e "\n${BLUE}Configuration summary:${NC}"
echo -e "  - OS Platform:         ${BOLD}${OS_TYPE}${NC}"
echo -e "  - Podman Executable:   ${BOLD}${PODMAN_BIN} (${PODMAN_VER}, mode: ${DEPLOY_MODE})${NC}"
echo -e "  - Web UI Port:         ${BOLD}${WEB_PORT}${NC}"
echo -e "  - Backend API Port:    ${BOLD}${API_PORT}${NC}"
echo -e "  - Accessible Data Dir: ${BOLD}${DATA_DIR}${NC}"
echo -e "  - Path Scoping Mode:   ${BOLD}${PATH_SCOPING_MODE}${NC}"
if [ "${WITH_NMRPIPE}" = true ] || [ "${PROCESSING_ON}" = true ]; then
    echo -e "  - Raw Data Processing: ${BOLD}with NMRPipe${NC}"
fi
if [ -n "${PUBLIC_URL}" ]; then
    echo -e "  - Public URL:          ${BOLD}${PUBLIC_URL}${NC}"
fi
if [ "${BIND_HOST}" = "0.0.0.0" ]; then
    echo -e "  - Network Access:      ${BOLD}${GREEN}LAN Enabled (0.0.0.0)${NC}"
else
    echo -e "  - Network Access:      ${BOLD}Localhost Only (127.0.0.1)${NC}"
fi
if [ "${CREATE_ADMIN}" = "true" ] && [ -n "${ADMIN_EMAIL}" ]; then
    echo -e "  - Administrator:       ${BOLD}${ADMIN_EMAIL}${NC}"
fi

# 3. Load offline images if present in bundle
if [ -d "${SCRIPT_DIR}/images" ]; then
    echo -e "\n${BLUE}[0/5] Loading offline container images from ${SCRIPT_DIR}/images...${NC}"
    for archive in "${SCRIPT_DIR}/images/"*.tar*; do
        if [ -f "${archive}" ]; then
            echo -e "  Loading ${archive}..."
            "${PODMAN_BIN}" load -i "${archive}"
        fi
    done
    echo -e "${GREEN}✓ Offline images loaded.${NC}"
fi

# Verify required container images are present locally
MISSING_IMAGES=()
for img in "localhost/resoflow-api:latest" "localhost/resoflow-worker:latest" \
    "localhost/resoflow-web:latest" "localhost/resoflow-chemex:latest"; do
    if ! "${PODMAN_BIN}" image exists "${img}" 2>/dev/null; then
        MISSING_IMAGES+=("${img}")
    fi
done

if [ ${#MISSING_IMAGES[@]} -gt 0 ]; then
    echo -e "\n${YELLOW}Notice: The following resoFlow container images are missing locally:${NC}"
    for img in "${MISSING_IMAGES[@]}"; do
        echo -e "  - ${img}"
    done

    BUILD_SCRIPT="${REPO_ROOT}/containers/build.sh"
    if [ -f "${BUILD_SCRIPT}" ]; then
        DO_BUILD="true"
        if [ "$IS_TTY" = true ] && [ "$NON_INTERACTIVE" = false ]; then
            echo -e "The installer can download what they need (a few GB) and build them. This takes a while."
            read -r -p "Download and build them now? [Y/n]: " input_build
            case "${input_build}" in
                [nN]|[nN][oO])
                    DO_BUILD="false"
                    ;;
                *)
                    DO_BUILD="true"
                    ;;
            esac
        fi
        if [ "${DO_BUILD}" = "true" ]; then
            echo -e "\n${BLUE}Building container images via ${BUILD_SCRIPT}...${NC}"
            if ! PODMAN_BIN="${PODMAN_BIN}" "${BUILD_SCRIPT}" --keep "${KEEP_IMAGES}"; then
                echo -e "${RED}Error: the container images could not be built. Nothing was installed or changed.${NC}" >&2
                echo -e "Check the internet connection and run the installer again: finished steps are not repeated." >&2
                exit 1
            fi
            echo -e "${GREEN}✓ Container images built successfully.${NC}"
        else
            echo -e "${RED}Error: Cannot start resoFlow without required container images.${NC}" >&2
            echo -e "Please build them with: ./containers/build.sh" >&2
            exit 1
        fi
    else
        echo -e "\n${RED}Error: Required container images are missing and build script was not found.${NC}" >&2
        echo -e "If installing from an offline bundle, ensure the 'images/' directory contains the image tarballs." >&2
        exit 1
    fi
fi

if [ "${WITH_NMRPIPE}" = true ] && ! nmrpipe_image_exists; then
    if [ "${CAN_GET_NMRPIPE}" = false ]; then
        echo -e "\n${RED}Error: the offline bundle does not contain NMRPipe, and cannot build its image.${NC}" >&2
        echo -e "Build the image on a machine with internet access and copy it here:" >&2
        echo -e "https://debadutta-patra.github.io/resoFlow/administration/nmr-processing/" >&2
        exit 1
    fi
    echo -e "\n${BLUE}Building the NMRPipe image (downloads NMRPipe from its official site)...${NC}"
    if ! PODMAN_BIN="${PODMAN_BIN}" "${REPO_ROOT}/containers/build.sh" --only-nmrpipe --keep "${KEEP_IMAGES}"; then
        echo -e "${RED}Error: the NMRPipe image could not be built. Nothing was installed or changed.${NC}" >&2
        echo -e "Run the installer without --with-nmrpipe to go on without it." >&2
        exit 1
    fi
    echo -e "${GREEN}✓ NMRPipe image built.${NC}"
fi

# 4. Directory setup
QUADLET_DIR="${HOME}/.config/containers/systemd"
CONFIG_DIR="${HOME}/.config/resoflow"
SCRIPTS_DIR="${HOME}/.local/share/resoflow/scripts"

mkdir -p "${QUADLET_DIR}" "${CONFIG_DIR}" "${DATA_DIR}" "${SCRIPTS_DIR}"
chmod 700 "${CONFIG_DIR}"

# 5. Dynamic Secrets and Environment Generation
ENV_FILE="${CONFIG_DIR}/resoflow.env"

gen_secret() {
    if command -v openssl > /dev/null 2>&1; then
        openssl rand -hex "$1"
    else
        python3 -c "import secrets; print(secrets.token_hex($1))"
    fi
}

SELINUX_SETTING="true"
if [ "${OS_TYPE}" = "Darwin" ]; then
    SELINUX_SETTING="false"
fi

# With the port on loopback only, whatever connects is this machine's own HTTPS
# proxy, so the client address it reports can be believed.
TRUST_LOCAL_PROXY="false"
case "${BIND_HOST}" in
    127.*|localhost|::1) TRUST_LOCAL_PROXY="true" ;;
esac

# Derive CORS_ORIGINS and RESOFLOW_TRUSTED_HOSTS if --public-url was provided
DERIVED_CORS="${CUSTOM_CORS_ORIGINS}"
DERIVED_TRUSTED_HOSTS="${CUSTOM_TRUSTED_HOSTS}"
if [ -n "${PUBLIC_URL}" ]; then
    PUBLIC_HOST="$(echo "${PUBLIC_URL}" | sed -E 's|^https?://||; s|/.*$||; s|:.*$||')"
    if [ -z "${DERIVED_CORS}" ]; then
        DERIVED_CORS="${PUBLIC_URL},http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}"
    fi
    if [ -z "${DERIVED_TRUSTED_HOSTS}" ] && [ -n "${PUBLIC_HOST}" ]; then
        DERIVED_TRUSTED_HOSTS="${PUBLIC_HOST},localhost,127.0.0.1"
    fi
fi

if [ ! -f "${ENV_FILE}" ]; then
    echo -e "\n${BLUE}[1/5] Generating secure environment secrets in ${ENV_FILE}...${NC}"
    PG_PASS="$(gen_secret 16)"
    REDIS_PASS="$(gen_secret 24)"
    SECRET_KEY="$(gen_secret 32)"
    PG_USER="resoflow"
    PG_DB="resoflow"
    # A working day on a shared server; a full day on a personal machine.
    TOKEN_MINUTES=1440
    [ "${PATH_SCOPING_MODE}" = "multi_user" ] && TOKEN_MINUTES=480

    cat <<ENVEOF > "${ENV_FILE}"
# resoFlow Runtime Environment Configuration
POSTGRES_USER=${PG_USER}
POSTGRES_PASSWORD=${PG_PASS}
POSTGRES_DB=${PG_DB}
DATABASE_URL=postgresql://${PG_USER}:${PG_PASS}@127.0.0.1:5432/${PG_DB}
REDIS_PASSWORD=${REDIS_PASS}
REDIS_URL=redis://:${REDIS_PASS}@127.0.0.1:6379/0
SECRET_KEY=${SECRET_KEY}
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=${TOKEN_MINUTES}
RESOFLOW_ENABLE_API_DOCS=false
PROJECTS_STORAGE_PATH=/data/projects
RESOFLOW_PATH_SCOPING_MODE=${PATH_SCOPING_MODE}
RESOFLOW_HOST_DATA_ROOT=${DATA_DIR}
RESOFLOW_CONTAINER_DATA_ROOT=/data/projects
RESOFLOW_CHEMEX_IMAGE=localhost/resoflow-chemex:latest
RESOFLOW_CHEMEX_WORKERS=auto
RESOFLOW_CHEMEX_NATIVE_THREADS=auto
RESOFLOW_SELINUX_MOUNT=${SELINUX_SETTING}
RESOFLOW_ENABLE_STRUCTURE_VIEWER=true
RESOFLOW_ENABLE_PROCESSING=${WITH_NMRPIPE}
FORWARDED_ALLOW_IPS=127.0.0.1
RESOFLOW_TRUST_LOCAL_PROXY=${TRUST_LOCAL_PROXY}
RESOFLOW_AUTH_RATE_LIMIT_PER_MIN=30
WEB_PORT=${WEB_PORT}
API_PORT=${API_PORT}
PODMAN_BIN=${PODMAN_BIN}
PODMAN_VERSION=${PODMAN_VER}
ENVEOF
    [ -n "${DERIVED_CORS}" ] && echo "CORS_ORIGINS=${DERIVED_CORS}" >> "${ENV_FILE}"
    [ -n "${DERIVED_TRUSTED_HOSTS}" ] && echo "RESOFLOW_TRUSTED_HOSTS=${DERIVED_TRUSTED_HOSTS}" >> "${ENV_FILE}"
    [ -n "${ALLOW_REGISTRATION}" ] && echo "RESOFLOW_ALLOW_REGISTRATION=${ALLOW_REGISTRATION}" >> "${ENV_FILE}"
    chmod 600 "${ENV_FILE}"
    echo -e "${GREEN}✓ Generated ${ENV_FILE} with permissions 600.${NC}"
else
    echo -e "\n${BLUE}[1/5] Updating environment configuration at ${ENV_FILE}...${NC}"
    update_env_var() {
        local key="$1"
        local val="$2"
        if grep -q "^${key}=" "${ENV_FILE}"; then
            sed -i "s|^${key}=.*|${key}=${val}|g" "${ENV_FILE}" 2>/dev/null || sed -i "" "s|^${key}=.*|${key}=${val}|g" "${ENV_FILE}"
        else
            echo "${key}=${val}" >> "${ENV_FILE}"
        fi
    }
    # Settings that newer releases rely on: added when missing, never overwritten.
    add_env_var() {
        grep -q "^$1=" "${ENV_FILE}" || update_env_var "$1" "$2"
    }
    # A hand-edited file may lack its final newline, and appending would join lines.
    [ -z "$(tail -c 1 "${ENV_FILE}")" ] || echo "" >> "${ENV_FILE}"
    if ! grep -q "^REDIS_PASSWORD=." "${ENV_FILE}"; then
        CURRENT_REDIS_URL="$(sed -n 's/^REDIS_URL=//p' "${ENV_FILE}" | tail -n 1)"
        case "${CURRENT_REDIS_URL}" in
            ""|redis://127.0.0.1:6379*|redis://localhost:6379*)
                REDIS_PASS="$(gen_secret 24)"
                update_env_var "REDIS_PASSWORD" "${REDIS_PASS}"
                update_env_var "REDIS_URL" "redis://:${REDIS_PASS}@127.0.0.1:6379/0"
                ;;
            *)
                echo -e "${YELLOW}Warning: REDIS_URL is customised, so no Redis password was added.${NC}"
                ;;
        esac
    fi
    add_env_var "RESOFLOW_ENABLE_API_DOCS" "false"
    if [ "${WITH_NMRPIPE}" = true ]; then
        update_env_var "RESOFLOW_ENABLE_PROCESSING" "true"
    else
        add_env_var "RESOFLOW_ENABLE_PROCESSING" "false"
    fi
    add_env_var "FORWARDED_ALLOW_IPS" "127.0.0.1"
    add_env_var "RESOFLOW_AUTH_RATE_LIMIT_PER_MIN" "30"
    update_env_var "RESOFLOW_TRUST_LOCAL_PROXY" "${TRUST_LOCAL_PROXY}"
    update_env_var "RESOFLOW_HOST_DATA_ROOT" "${DATA_DIR}"
    update_env_var "RESOFLOW_SELINUX_MOUNT" "${SELINUX_SETTING}"
    update_env_var "RESOFLOW_ENABLE_STRUCTURE_VIEWER" "true"
    if [ "${PATH_SCOPING_GIVEN}" = true ]; then
        update_env_var "RESOFLOW_PATH_SCOPING_MODE" "${PATH_SCOPING_MODE}"
    fi
    [ -n "${DERIVED_CORS}" ] && update_env_var "CORS_ORIGINS" "${DERIVED_CORS}"
    [ -n "${DERIVED_TRUSTED_HOSTS}" ] && update_env_var "RESOFLOW_TRUSTED_HOSTS" "${DERIVED_TRUSTED_HOSTS}"
    [ -n "${ALLOW_REGISTRATION}" ] && update_env_var "RESOFLOW_ALLOW_REGISTRATION" "${ALLOW_REGISTRATION}"
    update_env_var "WEB_PORT" "${WEB_PORT}"
    update_env_var "API_PORT" "${API_PORT}"
    update_env_var "PODMAN_BIN" "${PODMAN_BIN}"
    update_env_var "PODMAN_VERSION" "${PODMAN_VER}"
    chmod 600 "${ENV_FILE}"
    echo -e "${GREEN}✓ Updated ${ENV_FILE}.${NC}"
fi

# 6. Copy and configure Service Unit Files & Backup Timers
cp -f "${SCRIPT_DIR}/backup.sh" "${SCRIPTS_DIR}/backup.sh"
chmod +x "${SCRIPTS_DIR}/backup.sh"

# Browse-root management, so extra directories can be added after install
# without hand-editing unit files.
if [ -f "${SCRIPT_DIR}/browse-roots.sh" ] && [ -f "${SCRIPT_DIR}/lib/browse_roots.sh" ]; then
    mkdir -p "${SCRIPTS_DIR}/lib"
    cp -f "${SCRIPT_DIR}/browse-roots.sh" "${SCRIPTS_DIR}/browse-roots.sh"
    cp -f "${SCRIPT_DIR}/lib/browse_roots.sh" "${SCRIPTS_DIR}/lib/browse_roots.sh"
    chmod +x "${SCRIPTS_DIR}/browse-roots.sh"
    if [ -d "${HOME}/.local/bin" ] || mkdir -p "${HOME}/.local/bin" 2>/dev/null; then
        ln -sf "${SCRIPTS_DIR}/browse-roots.sh" "${HOME}/.local/bin/resoflow-browse-roots"
    fi
fi

# Image cleanup, so `resoflow prune` works after install too.
if [ -f "${SCRIPT_DIR}/lib/image_cleanup.sh" ]; then
    mkdir -p "${SCRIPTS_DIR}/lib"
    cp -f "${SCRIPT_DIR}/lib/image_cleanup.sh" "${SCRIPTS_DIR}/lib/image_cleanup.sh"
fi

# Service control command.
CTL_INSTALLED=false
CTL_ON_PATH=false
if [ -f "${SCRIPT_DIR}/resoflow-ctl.sh" ]; then
    cp -f "${SCRIPT_DIR}/resoflow-ctl.sh" "${SCRIPTS_DIR}/resoflow-ctl.sh"
    chmod +x "${SCRIPTS_DIR}/resoflow-ctl.sh"
    CTL_INSTALLED=true
    if [ -d "${HOME}/.local/bin" ] || mkdir -p "${HOME}/.local/bin" 2>/dev/null; then
        ln -sf "${SCRIPTS_DIR}/resoflow-ctl.sh" "${HOME}/.local/bin/resoflow"
        CTL_ON_PATH=true
    fi
fi

USER_SYSTEMD_DIR="${HOME}/.config/systemd/user"

if [ "${DEPLOY_MODE}" = "launchd" ]; then
    echo -e "\n${BLUE}[2/5] Installing macOS launchd services and supervisor...${NC}"
    LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
    mkdir -p "${LAUNCH_AGENTS_DIR}" "${HOME}/.local/share/resoflow/logs"

    # Install resoflow-service.sh
    cp -f "${SCRIPT_DIR}/macos/resoflow-service.sh" "${SCRIPTS_DIR}/resoflow-service.sh"
    chmod +x "${SCRIPTS_DIR}/resoflow-service.sh"

    # Tailor LaunchAgent plists
    sed -e "s|__SCRIPT_DIR__|${SCRIPTS_DIR}|g" \
        -e "s|__HOME__|${HOME}|g" \
        "${SCRIPT_DIR}/macos/org.resoflow.pod.plist" > "${LAUNCH_AGENTS_DIR}/org.resoflow.pod.plist"

    sed -e "s|__HOME__|${HOME}|g" \
        "${SCRIPT_DIR}/macos/org.resoflow.backup.plist" > "${LAUNCH_AGENTS_DIR}/org.resoflow.backup.plist"

    echo -e "${GREEN}✓ LaunchAgent plists installed in ${LAUNCH_AGENTS_DIR}.${NC}"

elif [ "${DEPLOY_MODE}" = "quadlet" ]; then
    echo -e "\n${BLUE}[2/5] Installing and tailoring Podman 5.x Quadlet unit files...${NC}"
    mkdir -p "${USER_SYSTEMD_DIR}"
    rm -f "${USER_SYSTEMD_DIR}/resoflow-pod.service" \
          "${USER_SYSTEMD_DIR}/resoflow-postgres.service" \
          "${USER_SYSTEMD_DIR}/resoflow-redis.service" \
          "${USER_SYSTEMD_DIR}/resoflow-api.service" \
          "${USER_SYSTEMD_DIR}/resoflow-worker.service" \
          "${USER_SYSTEMD_DIR}/resoflow-web.service" 2>/dev/null || true

    cp -f "${SCRIPT_DIR}/quadlet/"*.volume "${QUADLET_DIR}/" 2>/dev/null || true
    cp -f "${SCRIPT_DIR}/quadlet/resoflow-postgres.container" "${QUADLET_DIR}/" 2>/dev/null || true
    cp -f "${SCRIPT_DIR}/quadlet/resoflow-redis.container" "${QUADLET_DIR}/" 2>/dev/null || true
    cp -f "${SCRIPT_DIR}/quadlet/resoflow-web.container" "${QUADLET_DIR}/" 2>/dev/null || true

    sed "s|PublishPort=.*|PublishPort=${BIND_HOST}:${WEB_PORT}:${WEB_PORT}|g" \
        "${SCRIPT_DIR}/quadlet/resoflow.pod" > "${QUADLET_DIR}/resoflow.pod"

    sed -e "s|Volume=.*:/data/projects:z|Volume=${DATA_DIR}:/data/projects:z|g" \
        "${SCRIPT_DIR}/quadlet/resoflow-api.container" > "${QUADLET_DIR}/resoflow-api.container"

    sed "s|Volume=.*:/data/projects:z|Volume=${DATA_DIR}:/data/projects:z|g" \
        "${SCRIPT_DIR}/quadlet/resoflow-worker.container" > "${QUADLET_DIR}/resoflow-worker.container"

    cp -f "${SCRIPT_DIR}/quadlet/resoflow-backup.service" "${USER_SYSTEMD_DIR}/" 2>/dev/null || true
    cp -f "${SCRIPT_DIR}/quadlet/resoflow-backup.timer" "${USER_SYSTEMD_DIR}/" 2>/dev/null || true
    echo -e "${GREEN}✓ Quadlet units installed with customized ports and storage.${NC}"

else
    echo -e "\n${BLUE}[2/5] Installing and tailoring Podman systemd user units...${NC}"
    mkdir -p "${USER_SYSTEMD_DIR}"
    rm -f "${QUADLET_DIR}/resoflow.pod" \
          "${QUADLET_DIR}/resoflow-"*.container \
          "${QUADLET_DIR}/resoflow-"*.volume 2>/dev/null || true

    "${PODMAN_BIN}" volume exists resoflow-pgdata 2>/dev/null || "${PODMAN_BIN}" volume create resoflow-pgdata >/dev/null
    "${PODMAN_BIN}" volume exists resoflow-redisdata 2>/dev/null || "${PODMAN_BIN}" volume create resoflow-redisdata >/dev/null

    tailor_service_unit() {
        local src="$1"
        local dst="$2"
        sed -e "s|/usr/bin/podman|${PODMAN_BIN}|g" \
            -e "s|Environment=PODMAN_SYSTEMD_UNIT=%n|Environment=PODMAN_SYSTEMD_UNIT=%n\nEnvironment=\"PATH=${PODMAN_BIN_DIR}:/usr/local/bin:/usr/bin:/bin\"|g" \
            "${src}" > "${dst}"
    }

    POD_EXIT_POLICY="--exit-policy stop"
    POD_STOP_IGNORE="--ignore"
    POD_RM_IGNORE="--ignore"
    if [ "${PODMAN_MAJOR}" -lt 4 ]; then
        POD_EXIT_POLICY=""
        POD_STOP_IGNORE=""
        POD_RM_IGNORE=""
    fi

    sed -e "s|/usr/bin/podman|${PODMAN_BIN}|g" \
        -e "s|__BIND_HOST__|${BIND_HOST}|g" \
        -e "s|__WEB_PORT__|${WEB_PORT}|g" \
        -e "s|__POD_EXIT_POLICY__|${POD_EXIT_POLICY}|g" \
        -e "s|__POD_STOP_IGNORE__|${POD_STOP_IGNORE}|g" \
        -e "s|__POD_RM_IGNORE__|${POD_RM_IGNORE}|g" \
        "${SCRIPT_DIR}/systemd/resoflow-pod.service" | sed -e 's/  */ /g' -e 's/ $//' > "${USER_SYSTEMD_DIR}/resoflow-pod.service"

    sed -e "s|/usr/bin/podman|${PODMAN_BIN}|g" \
        -e "s|Environment=PODMAN_SYSTEMD_UNIT=%n|Environment=PODMAN_SYSTEMD_UNIT=%n\nEnvironment=\"PATH=${PODMAN_BIN_DIR}:/usr/local/bin:/usr/bin:/bin\"|g" \
        -e "s|__DATA_DIR__|${DATA_DIR}|g" \
        -e "s|__API_PORT__|${API_PORT}|g" \
        "${SCRIPT_DIR}/systemd/resoflow-api.service" > "${USER_SYSTEMD_DIR}/resoflow-api.service"

    sed -e "s|/usr/bin/podman|${PODMAN_BIN}|g" \
        -e "s|Environment=PODMAN_SYSTEMD_UNIT=%n|Environment=PODMAN_SYSTEMD_UNIT=%n\nEnvironment=\"PATH=${PODMAN_BIN_DIR}:/usr/local/bin:/usr/bin:/bin\"|g" \
        -e "s|__DATA_DIR__|${DATA_DIR}|g" \
        "${SCRIPT_DIR}/systemd/resoflow-worker.service" > "${USER_SYSTEMD_DIR}/resoflow-worker.service"

    tailor_service_unit "${SCRIPT_DIR}/systemd/resoflow-postgres.service" "${USER_SYSTEMD_DIR}/resoflow-postgres.service"
    tailor_service_unit "${SCRIPT_DIR}/systemd/resoflow-redis.service" "${USER_SYSTEMD_DIR}/resoflow-redis.service"
    tailor_service_unit "${SCRIPT_DIR}/systemd/resoflow-web.service" "${USER_SYSTEMD_DIR}/resoflow-web.service"
    cp -f "${SCRIPT_DIR}/systemd/resoflow-backup.service" "${USER_SYSTEMD_DIR}/"
    cp -f "${SCRIPT_DIR}/systemd/resoflow-backup.timer" "${USER_SYSTEMD_DIR}/"
    echo -e "${GREEN}✓ Systemd user units installed with customized ports, storage, and Podman binary (${PODMAN_BIN}).${NC}"
fi

# The units name Postgres and Redis by digest. An offline bundle can only carry
# them by tag, so fall back to the tag where that is what the bundle loaded.
if [ -d "${SCRIPT_DIR}/images" ]; then
    for pinned in $(sed -n -E 's/.*(docker\.io[^ "}]*@sha256:[0-9a-f]+).*/\1/p' \
        "${SCRIPT_DIR}/systemd/resoflow-postgres.service" "${SCRIPT_DIR}/systemd/resoflow-redis.service"); do
        if ! "${PODMAN_BIN}" image exists "${pinned}" && "${PODMAN_BIN}" image exists "${pinned%@*}"; then
            for unit in "${QUADLET_DIR}"/resoflow-*.container "${USER_SYSTEMD_DIR}"/resoflow-*.service "${SCRIPTS_DIR}/resoflow-service.sh"; do
                [ -f "${unit}" ] || continue
                sed "s|${pinned}|${pinned%@*}|g" "${unit}" > "${unit}.tmp" && cat "${unit}.tmp" > "${unit}"
                rm -f "${unit}.tmp"
            done
        fi
    done
fi

# 6b. Wire up any extra browse roots (bind mounts + backend setting together).
if [ -f "${SCRIPT_DIR}/lib/browse_roots.sh" ]; then
    # shellcheck source=lib/browse_roots.sh
    . "${SCRIPT_DIR}/lib/browse_roots.sh"
    BROWSE_ROOTS_LIB=true
else
    BROWSE_ROOTS_LIB=false
    if [ "${EXTRA_ROOTS_GIVEN}" = true ]; then
        echo -e "${RED}Cannot configure extra browse roots: lib/browse_roots.sh is missing.${NC}" >&2
    fi
fi

if [ "${BROWSE_ROOTS_LIB}" = true ] && [ "${EXTRA_ROOTS_GIVEN}" = true ]; then
    echo -e "\n${BLUE}Configuring additional browsable directories...${NC}"
    for extra_root in ${EXTRA_BROWSE_ROOTS[@]+"${EXTRA_BROWSE_ROOTS[@]}"}; do
        [ -n "${extra_root}" ] || continue
        br_status="$(br_mounts_add "${extra_root}" "${DATA_DIR}" || true)"
        case "${br_status}" in
            added)
                echo -e "  ${GREEN}✓ ${extra_root}${NC}" ;;
            exists)
                echo -e "  ${YELLOW}• ${extra_root} already configured${NC}" ;;
            covered)
                echo -e "  ${YELLOW}• ${extra_root} is inside the data directory and already browsable${NC}" ;;
            missing)
                echo -e "  ${RED}✗ ${extra_root} does not exist or is not a directory${NC}" ;;
            whitespace)
                echo -e "  ${RED}✗ ${extra_root} contains whitespace, which unit files cannot express${NC}" ;;
            *)
                echo -e "  ${RED}✗ ${extra_root}: unexpected result '${br_status}'${NC}" ;;
        esac
    done
fi

# Always sync: this also re-applies previously configured roots onto unit files
# that were just regenerated from the templates.
if [ "${BROWSE_ROOTS_LIB}" = true ]; then
    br_sync
    echo -e "${GREEN}✓ Browse roots synced to unit files and ${ENV_FILE}.${NC}"
fi

# 7. Enable Daemons / Sockets / Timers
if [ "${DEPLOY_MODE}" = "launchd" ]; then
    echo -e "\n${BLUE}[3/5] Registering macOS LaunchAgents...${NC}"
    launchctl unload "${LAUNCH_AGENTS_DIR}/org.resoflow.pod.plist" 2>/dev/null || true
    launchctl load "${LAUNCH_AGENTS_DIR}/org.resoflow.pod.plist" 2>/dev/null || true
    launchctl unload "${LAUNCH_AGENTS_DIR}/org.resoflow.backup.plist" 2>/dev/null || true
    launchctl load "${LAUNCH_AGENTS_DIR}/org.resoflow.backup.plist" 2>/dev/null || true
    echo -e "${GREEN}✓ LaunchAgents registered with launchd.${NC}"
else
    echo -e "\n${BLUE}[3/5] Configuring systemd user services, backup timer & Podman socket...${NC}"

    # Ensure Podman API socket unit exists; create user unit if system does not provide it
    if ! systemctl --user list-unit-files podman.socket > /dev/null 2>&1 && ! systemctl --user cat podman.socket > /dev/null 2>&1; then
        echo -e "  Creating user-level podman.socket and podman.service for ${PODMAN_BIN}..."
        mkdir -p "${USER_SYSTEMD_DIR}"
        cat << SOCK_EOF > "${USER_SYSTEMD_DIR}/podman.socket"
[Unit]
Description=Podman API Socket
Documentation=man:podman-system-service(1)

[Socket]
ListenStream=%t/podman/podman.sock
SocketMode=0660

[Install]
WantedBy=sockets.target
SOCK_EOF

        cat << SERV_EOF > "${USER_SYSTEMD_DIR}/podman.service"
[Unit]
Description=Podman API Service
Documentation=man:podman-system-service(1)
Requires=podman.socket
After=podman.socket

[Service]
Type=exec
ExecStart=${PODMAN_BIN} system service
Environment="PATH=${PODMAN_BIN_DIR}:/usr/local/bin:/usr/bin:/bin"

[Install]
WantedBy=default.target
SERV_EOF
    fi

    systemctl --user daemon-reload
    systemctl --user enable --now podman.socket > /dev/null 2>&1 || true
    systemctl --user enable --now resoflow-backup.timer > /dev/null 2>&1 || true

    if command -v loginctl > /dev/null 2>&1; then
        loginctl enable-linger "${USER}" 2>/dev/null || true
    fi
fi

# 8. Start resoFlow pod
echo -e "\n${BLUE}[4/5] Starting resoFlow pod...${NC}"
if [ "${DEPLOY_MODE}" = "launchd" ]; then
    "${SCRIPTS_DIR}/resoflow-service.sh" restart
else
    systemctl --user daemon-reload
    if ! systemctl --user list-unit-files resoflow-pod.service > /dev/null 2>&1 && ! systemctl --user cat resoflow-pod.service > /dev/null 2>&1; then
        echo -e "${RED}Error: 'resoflow-pod.service' was not registered with systemd.${NC}" >&2
        exit 1
    fi
    systemctl --user restart resoflow-pod.service
fi

# 9. Health & Readiness Verification
echo -e "\n${BLUE}[5/5] Verifying service readiness...${NC}"
echo -n "  Waiting for web interface (http://127.0.0.1:${WEB_PORT})..."

READY=false
# Asks the API through the web server: the web page alone answers while the API
# still prepares its database, and signing in then fails.
for i in {1..60}; do
    if curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${WEB_PORT}/api/capabilities" 2>/dev/null | grep -qE "^[234]"; then
        READY=true
        break
    fi
    echo -n "."
    sleep 1
done
echo ""

# 10. Bootstrap administrator account if requested
if [ "${CREATE_ADMIN}" = "true" ] && [ -n "${ADMIN_EMAIL}" ] && [ -n "${ADMIN_PASSWORD}" ]; then
    echo -e "\n${BLUE}Configuring administrator account (${ADMIN_EMAIL})...${NC}"
    # Passed by name, so the value stays out of the process list.
    export ADMIN_PASSWORD
    ADMIN_BOOTSTRAP_OK=false
    ADMIN_BOOTSTRAP_OUTPUT=""
    for i in {1..15}; do
        if ADMIN_BOOTSTRAP_OUTPUT="$("${PODMAN_BIN}" exec -i \
            -e ADMIN_EMAIL="${ADMIN_EMAIL}" \
            -e ADMIN_PASSWORD \
            -e ADMIN_NAME="${ADMIN_NAME}" \
            resoflow-api python - << 'PYEOF' 2>&1
import os
import sys
from app import database, models, security

email = os.environ.get("ADMIN_EMAIL", "").strip()
password = os.environ.get("ADMIN_PASSWORD", "")
full_name = os.environ.get("ADMIN_NAME", "Administrator").strip()

if not email or not password:
    sys.exit(0)

db = database.SessionLocal()
try:
    user = db.query(models.User).filter(models.User.email == email).first()
    hashed = security.get_password_hash(password)
    if user:
        user.hashed_password = hashed
        user.token_version = int(user.token_version or 1) + 1
        user.full_name = full_name or user.full_name
        user.is_active = True
        user.is_superuser = True
        db.commit()
    else:
        user = models.User(
            email=email,
            hashed_password=hashed,
            full_name=full_name or "Administrator",
            is_active=True,
            is_superuser=True
        )
        db.add(user)
        db.commit()
except Exception as e:
    db.rollback()
    print(f"Error: {e}", file=sys.stderr)
    sys.exit(1)
finally:
    db.close()
PYEOF
        )"; then
            ADMIN_BOOTSTRAP_OK=true
            break
        fi
        sleep 2
    done

    if [ "${ADMIN_BOOTSTRAP_OK}" = true ]; then
        echo -e "${GREEN}✓ Administrator account configured successfully.${NC}"
    else
        echo -e "${YELLOW}Warning: Could not create admin account automatically:${NC}"
        echo -e "${YELLOW}${ADMIN_BOOTSTRAP_OUTPUT}${NC}"
        echo -e "${YELLOW}You can create one anytime with:${NC}"
        echo -e "  ${BOLD}${PODMAN_BIN} exec -it resoflow-api python create_superuser.py${NC}"
    fi
fi

# 11. Reclaim disk from the images this update replaced. Gated on a healthy
# stack: if the new images do not come up, the old ones are the way back.
if [ "$READY" = true ] && [ -f "${SCRIPT_DIR}/lib/image_cleanup.sh" ]; then
    # shellcheck source=lib/image_cleanup.sh
    . "${SCRIPT_DIR}/lib/image_cleanup.sh"
    if [ "${RESOFLOW_IMAGE_CLEANUP:-1}" != "0" ]; then
        echo -e "\n${BLUE}Reclaiming disk from superseded container images...${NC}"
        rf_image_cleanup --keep "${KEEP_IMAGES}" --podman "${PODMAN_BIN}" || true
    fi
fi

if [ "$READY" = true ]; then
    echo -e "\n${GREEN}${BOLD}======================================================${NC}"
    echo -e "${GREEN}${BOLD}✓ resoFlow is successfully installed and running!     ${NC}"
    echo -e "${GREEN}${BOLD}======================================================${NC}"
    echo -e "\n${BLUE}${BOLD}Access resoFlow in your web browser:${NC}"
    echo -e "  Local: ${GREEN}${BOLD}http://127.0.0.1:${WEB_PORT}${NC}"
    if [ "${BIND_HOST}" = "0.0.0.0" ]; then
        if [ "${OS_TYPE}" = "Darwin" ]; then
            LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo '')"
        else
            LAN_IP="$(ip route get 1 2>/dev/null | awk '{print $7;exit}' || hostname -I 2>/dev/null | awk '{print $1}')"
        fi
        if [ -n "${LAN_IP}" ]; then
            echo -e "  LAN:   ${GREEN}${BOLD}http://${LAN_IP}:${WEB_PORT}${NC}"
        fi
    fi
    echo -e "\n${BLUE}Configuration details:${NC}"
    echo -e "  - Accessible storage: ${BOLD}${DATA_DIR}${NC}"
    echo -e "  - Path scoping mode:  ${BOLD}${PATH_SCOPING_MODE}${NC}"
    if [ -n "${PUBLIC_URL}" ]; then
        echo -e "  - Public URL:         ${BOLD}${PUBLIC_URL}${NC} (point your HTTPS reverse proxy to 127.0.0.1:${WEB_PORT})"
    fi
    if [ "${CREATE_ADMIN}" = "true" ] && [ -n "${ADMIN_EMAIL}" ]; then
        echo -e "  - Admin login email:  ${BOLD}${ADMIN_EMAIL}${NC}"
    fi
    if [ "${PATH_SCOPING_MODE}" = "multi_user" ]; then
        echo -e "\n${YELLOW}${BOLD}Multi-user setup next step:${NC}"
        echo -e "  Users have no filesystem access until granted a workspace root."
        echo -e "  Configure grants in Admin Console -> Path Grants, or via:"
        echo -e "    ${BOLD}resoflow cli grants add --user <email> --root /data/projects/<user> --kind workspace --caps browse,read,create,write,delete --default-workspace${NC}"
    fi
    if [ "${BIND_HOST}" = "0.0.0.0" ]; then
        echo -e "\n${YELLOW}Note: resoFlow serves plain HTTP on port ${WEB_PORT}. For untrusted networks or the public web, keep it bound to 127.0.0.1 behind an HTTPS reverse proxy.${NC}"
    fi

    if [ "${CTL_INSTALLED}" = true ]; then
        echo -e "\n${BLUE}${BOLD}Management commands:${NC}"
        echo -e "  Status:       ${BOLD}resoflow status${NC}"
        echo -e "  Start:        ${BOLD}resoflow start${NC}"
        echo -e "  Stop:         ${BOLD}resoflow stop${NC}"
        echo -e "  Restart:      ${BOLD}resoflow restart${NC}"
        echo -e "  Logs:         ${BOLD}resoflow logs${NC}         (or: resoflow logs api)"
        echo -e "  Web address:  ${BOLD}resoflow url${NC}"
        if [ -f "${SCRIPTS_DIR}/browse-roots.sh" ]; then
            echo -e "\n${BLUE}Let the file browser reach directories outside ${DATA_DIR}:${NC}"
            echo -e "  List:    ${BOLD}resoflow browse-roots list${NC}"
            echo -e "  Add:     ${BOLD}resoflow browse-roots add /path/to/spectra${NC}"
            echo -e "  Remove:  ${BOLD}resoflow browse-roots remove /path/to/spectra${NC}"
        fi

        # The commands above only resolve if ~/.local/bin is on PATH. Saying so
        # here is cheaper than the user discovering "command not found" later.
        case ":${PATH}:" in
            *":${HOME}/.local/bin:"*)
                : ;;
            *)
                SHELL_RC="${HOME}/.profile"
                case "$(basename "${SHELL:-sh}")" in
                    zsh)  SHELL_RC="${HOME}/.zshrc" ;;
                    bash) SHELL_RC="${HOME}/.bashrc" ;;
                esac
                echo -e "\n${YELLOW}${BOLD}Note: ${HOME}/.local/bin is not on your PATH,${NC}"
                echo -e "${YELLOW}so the 'resoflow' command above will not be found yet. Add it with:${NC}"
                echo -e "  ${BOLD}echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ${SHELL_RC}${NC}"
                echo -e "  ${BOLD}source ${SHELL_RC}${NC}"
                echo -e "${YELLOW}Until then, use the full path:${NC}"
                echo -e "  ${BOLD}${SCRIPTS_DIR}/resoflow-ctl.sh status${NC}"
                ;;
        esac
        if [ "${CTL_ON_PATH}" != true ]; then
            echo -e "\n${YELLOW}Could not create ${HOME}/.local/bin/resoflow; use the full path:${NC}"
            echo -e "  ${BOLD}${SCRIPTS_DIR}/resoflow-ctl.sh status${NC}"
        fi
    elif [ "${DEPLOY_MODE}" = "launchd" ]; then
        echo -e "\n${BLUE}macOS management commands:${NC}"
        echo -e "  Status:  ${BOLD}${SCRIPTS_DIR}/resoflow-service.sh status${NC}"
        echo -e "  Logs:    ${BOLD}${PODMAN_BIN} logs -f resoflow-api${NC}"
        echo -e "  Stop:    ${BOLD}${SCRIPTS_DIR}/resoflow-service.sh stop${NC}"
        echo -e "  Restart: ${BOLD}${SCRIPTS_DIR}/resoflow-service.sh restart${NC}"
    else
        echo -e "\n${BLUE}Systemd management commands:${NC}"
        echo -e "  Status:  ${BOLD}systemctl --user status resoflow-pod.service${NC}"
        echo -e "  Logs:    ${BOLD}journalctl --user -u resoflow-api -u resoflow-worker -f${NC}"
        echo -e "  Stop:    ${BOLD}systemctl --user stop resoflow-pod.service${NC}"
        echo -e "  Restart: ${BOLD}systemctl --user restart resoflow-pod.service${NC}"
    fi
else
    echo -e "\n${YELLOW}Warning: Services started, but healthcheck timed out. Check container logs:${NC}"
    echo -e "  ${BOLD}${PODMAN_BIN} logs -n 50 resoflow-api${NC}"
fi
