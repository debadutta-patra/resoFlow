#!/bin/sh
# Print the licence texts of the Rust packages built into spex-server and into the
# WebAssembly module of its viewer, each text once. Runs in the spex build stage,
# in the source folder, after the build.
set -eu

work="$(mktemp -d)"
tree() {
    cargo tree --locked -e normal --prefix none -f '{p}|{l}|{r}' "$@" > "${work}/tree"
    sed 's/ (\*)$//' "${work}/tree" | grep -v '(/' >> "${work}/all"
}
tree -p spex-server
tree -p spex-core --no-default-features --features wasm --target wasm32-unknown-unknown
sort -u "${work}/all" > "${work}/packages"

echo "Licences of the Rust packages built into spex-server and into spex_dsp_bg.wasm of its viewer"
echo
echo "- Rust standard library: MIT OR Apache-2.0 https://github.com/rust-lang/rust"
while IFS='|' read -r package licence repository; do
    name="${package%% *}"
    version="${package#* v}"
    version="${version%% *}"
    echo "- ${name} ${version}: ${licence:-see its source} ${repository}"
    found=false
    for file in "${CARGO_HOME:-/usr/local/cargo}"/registry/src/*/"${name}-${version}"/*; do
        case "$(basename "${file}" | tr '[:lower:]' '[:upper:]')" in
            LICENSE*|LICENCE*|COPYING*|COPYRIGHT*|NOTICE*|UNLICENSE*) ;;
            *) continue ;;
        esac
        [ -f "${file}" ] || continue
        found=true
        sum="$(sha256sum < "${file}" | cut -d' ' -f1)"
        [ -f "${work}/${sum}" ] || cp "${file}" "${work}/${sum}"
        echo "${name} ${version}: $(basename "${file}")" >> "${work}/${sum}.names"
    done
    [ "${found}" = true ] || echo "  (its package includes no text; the licence is named above)"
done < "${work}/packages"

for names in "${work}"/*.names; do
    printf '\n%s\n' "=============================================================================="
    cat "${names}"
    printf '%s\n\n' "=============================================================================="
    cat "${names%.names}"
done
