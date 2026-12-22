#!/bin/sh
# Decide whose X-Forwarded-* headers Caddy believes, then run it.
#
# Podman shows a connection to the port published on the host's loopback as
# coming from one of the pod's own addresses. When the installer published on
# loopback only (RESOFLOW_TRUST_LOCAL_PROXY=true), that can only be this
# machine's own HTTPS proxy, so those exact addresses are trusted. They are
# read at start because a DHCP lease can change them.
set -eu

if [ "${RESOFLOW_TRUST_LOCAL_PROXY:-false}" = "true" ]; then
    RESOFLOW_TRUSTED_PROXIES="$(ip -o addr show | awk '$3 ~ /^inet6?$/ { sub(/\/.*/, "", $4); printf "%s ", $4 }')"
    export RESOFLOW_TRUSTED_PROXIES
fi

exec "$@"
