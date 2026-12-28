#!/usr/bin/env bash
# List the packages of a container image with their licences and sources, as Markdown.
#
#   list_image.sh IMAGE
#
# Used by deploy/bundle.sh. Alpine images carry no licence texts, so a licence
# without a text in deploy/licenses/texts/ is an error: add its SPDX name to
# scripts/licenses/collect.py and run that.
set -euo pipefail

IMAGE="$1"
TEXTS="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/deploy/licenses/texts"

in_image() {
    podman run --rm --network=none --entrypoint "$1" "${IMAGE}" "${@:2}"
}

echo "# ${IMAGE}"

if apk="$(in_image cat /lib/apk/db/installed 2>/dev/null)" && [ -n "${apk}" ]; then
    # Names that start with a dot only group other packages.
    packages="$(awk 'BEGIN { RS = ""; FS = "\n"; OFS = "|" }
        {
            split("", f)
            for (i = 1; i <= NF; i++) if (substr($i, 2, 1) == ":") f[substr($i, 1, 1)] = substr($i, 3)
            gsub(/Public Domain/, "Public-Domain", f["L"])
            if (f["P"] !~ /^\./) print f["P"], f["V"], f["L"], f["o"], f["c"]
        }' <<< "${apk}" | sort)"
    missing="$(cut -d'|' -f3 <<< "${packages}" | tr -d '()' | sed 's/ \(AND\|OR\) /\n/g' | sort -u \
        | while read -r licence; do
            [ "${licence}" = "Public-Domain" ] || [ -f "${TEXTS}/${licence}.txt" ] || echo "${licence}"
        done)"
    if [ -n "${missing}" ]; then
        echo "${IMAGE}: no licence text for: ${missing//$'\n'/, }" >&2
        exit 1
    fi
    echo
    echo "## Alpine packages"
    echo
    echo "The licence texts are in \`../texts/\`. The source link shows the build file of exactly this version, which names the archives it was built from; Alpine keeps copies at https://distfiles.alpinelinux.org/."
    echo
    echo "| Package | Version | Licence | Source |"
    echo "|---|---|---|---|"
    awk -F'|' '{ printf "| %s | %s | %s | [%s](https://github.com/alpinelinux/aports/tree/%s) |\n", $1, $2, $3, $4, $5 }' <<< "${packages}"
    exit 0
fi

echo
echo "## Debian packages"
echo
echo "The licence of each package is in the image, in \`/usr/share/doc/<package>/copyright\`."
echo
echo "| Package | Version | Source |"
echo "|---|---|---|"
in_image dpkg-query -W -f '${Package}|${Version}|${source:Package}|${source:Version}\n' \
    | awk -F'|' '{ printf "| %s | %s | [%s %s](https://snapshot.debian.org/package/%s/%s/) |\n", $1, $2, $3, $4, $3, $4 }'

echo
echo "## Python packages"
echo
echo "The licence texts are in the image, in the \`.dist-info\` folder of each package. Python itself: https://www.python.org/downloads/source/."
echo
echo "| Package | Version | Licence | Source |"
echo "|---|---|---|---|"
in_image python3 -c '
import importlib.metadata as metadata
for d in sorted(metadata.distributions(), key=lambda d: d.metadata["Name"].lower()):
    m = d.metadata
    named = [c.split("::")[-1].strip() for c in m.get_all("Classifier") or [] if c.startswith("License")]
    licence = m.get("License-Expression") or "; ".join(named) or (m.get("License") or "see the package").splitlines()[0]
    name, version = m["Name"], d.version
    print(f"| {name} | {version} | {licence} | https://pypi.org/project/{name}/{version}/#files |")
'
