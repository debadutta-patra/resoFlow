"""Collect the licence texts of the third-party programs in the offline bundle.

Writes deploy/licenses/ for the versions pinned in containers/images.env and
deploy/bundle.sh. Run it again when one of them changes, and look at the diff:

    python3 scripts/licenses/collect.py

It needs podman, to ask the pinned images for their versions, curl and the network.
Archives are only read in memory, never unpacked or run. The packages inside the
images are not listed here: bundle.sh does that from the images it packs.
"""

from __future__ import annotations

import hashlib
import io
import re
import shutil
import subprocess
import tarfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "deploy/licenses"
GITHUB = "https://github.com"
SPDX = "https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text"
IS_LICENCE = re.compile(r"^(un)?(licen[sc]es?|copying|copyright|notice|patents|l?gpl[0-9.]*)([._-].*)?$", re.IGNORECASE)
NOT_TEXT = re.compile(r"\.(go|rs|py|c|h|js|json|sh|html)$", re.IGNORECASE)

# Licences of the packages in the Alpine images, which carry no texts. bundle.sh
# stops at a package whose licence is not among them.
COMMON = [
    "0BSD", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "BSD-3-Clause-Attribution",
    "BSD-4-Clause", "GPL-2.0-only", "GPL-2.0-or-later", "GPL-3.0-or-later", "ICU",
    "LGPL-2.0-or-later", "LGPL-2.1-or-later", "LGPL-3.0-or-later", "MIT", "MPL-2.0",
    "OLDAP-2.8", "X11", "Zlib", "curl",
]

# Where the source of a part of podman-static is, by the name of its version in that
# project's Dockerfile: programs, licence, page of the source, archives with the texts.
PODMAN_PARTS = {
    "PODMAN": ("podman, quadlet, rootlessport", "Apache-2.0", f"{GITHUB}/containers/podman/tree/{{v}}",
               [f"{GITHUB}/containers/podman/archive/refs/tags/{{v}}.tar.gz"]),
    "RUNC": ("runc", "Apache-2.0", f"{GITHUB}/opencontainers/runc/tree/{{v}}",
             [f"{GITHUB}/opencontainers/runc/archive/refs/tags/{{v}}.tar.gz"]),
    "CONMON": ("conmon", "Apache-2.0", f"{GITHUB}/containers/conmon/tree/{{v}}",
               [f"{GITHUB}/containers/conmon/archive/refs/tags/{{v}}.tar.gz"]),
    "NETAVARK": ("netavark", "Apache-2.0", f"{GITHUB}/containers/netavark/tree/{{v}}",
                 [f"{GITHUB}/containers/netavark/archive/refs/tags/{{v}}.tar.gz",
                  f"{GITHUB}/containers/netavark/releases/download/{{v}}/netavark-{{v}}-vendor.tar.gz"]),
    "AARDVARKDNS": ("aardvark-dns", "Apache-2.0", f"{GITHUB}/containers/aardvark-dns/tree/{{v}}",
                    [f"{GITHUB}/containers/aardvark-dns/archive/refs/tags/{{v}}.tar.gz",
                     f"{GITHUB}/containers/aardvark-dns/releases/download/{{v}}/aardvark-dns-{{v}}-vendor.tar.gz"]),
    "PASST": ("pasta, pasta.avx2", "GPL-2.0-or-later", "https://passt.top/passt/tag/?h={v}",
              ["https://passt.top/passt/snapshot/passt-{v}.tar.gz"]),
    "FUSEOVERLAYFS": ("fuse-overlayfs", "GPL-2.0-or-later", f"{GITHUB}/containers/fuse-overlayfs/tree/{{v}}",
                      [f"{GITHUB}/containers/fuse-overlayfs/archive/refs/tags/{{v}}.tar.gz"]),
    "LIBFUSE": ("fusermount3; libfuse in fuse-overlayfs", "GPL-2.0-only, library LGPL-2.1-only",
                f"{GITHUB}/libfuse/libfuse/tree/{{v}}", [f"{GITHUB}/libfuse/libfuse/archive/refs/tags/{{v}}.tar.gz"]),
    "CATATONIT": ("catatonit", "GPL-2.0-or-later", f"{GITHUB}/openSUSE/catatonit/tree/{{v}}",
                  [f"{GITHUB}/openSUSE/catatonit/archive/refs/tags/{{v}}.tar.gz"]),
    "CRUN": ("crun", "GPL-2.0-or-later, library LGPL-2.1-or-later", f"{GITHUB}/containers/crun/tree/{{v}}",
             [f"{GITHUB}/containers/crun/releases/download/{{v}}/crun-{{v}}.tar.gz"]),
}  # fmt: skip

# Libraries that podman-static links into those programs, from Alpine's packages.
LINKED = {
    "musl": "https://musl.libc.org/releases/musl-{v}.tar.gz",
    "glib-static": "https://download.gnome.org/sources/glib/{minor}/glib-{v}.tar.xz",
    "libintl": "https://ftp.gnu.org/gnu/gettext/gettext-{v}.tar.gz",
    "pcre2-static": f"{GITHUB}/PCRE2Project/pcre2/releases/download/pcre2-{{v}}/pcre2-{{v}}.tar.gz",
    "libseccomp-static": f"{GITHUB}/seccomp/libseccomp/releases/download/v{{v}}/libseccomp-{{v}}.tar.gz",
    "libcap-static": "https://www.kernel.org/pub/linux/libs/security/linux-privs/libcap2/libcap-{v}.tar.xz",
    "json-c": f"{GITHUB}/json-c/json-c/archive/refs/tags/json-c-{{v}}-20240915.tar.gz",
    "argp-standalone": f"{GITHUB}/argp-standalone/argp-standalone/archive/refs/tags/{{v}}.tar.gz",
}


def fetch(url: str) -> bytes:
    # curl, as in bundle.sh: urllib waits for minutes where IPv6 does not work.
    run = ["curl", "-fsSL", "--retry", "2", "--connect-timeout", "15", "--max-time", "90", url]
    done = subprocess.run(run, capture_output=True, check=False)
    if done.returncode:
        raise SystemExit(f"{url}: {done.stderr.decode().strip()}")
    return done.stdout


def texts_in(data: bytes, inside: str = "") -> dict[str, str]:
    """Licence files of a tar or zip archive, by their path below its top folder."""
    found: dict[str, bytes] = {}
    if data[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for name in archive.namelist():
                if _wanted(name):
                    found[name.split("@", 1)[-1].split("/", 1)[-1]] = archive.read(name)
    else:
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            for member in archive:
                if member.isfile() and _wanted(member.name):
                    path = member.name.removeprefix("./")
                    found[path if path.startswith("vendor/") else path.split("/", 1)[-1]] = archive.extractfile(member).read()
    skip = re.compile(r"(^|/)(tests?|testdata|contrib|hack|docs?|examples?|tools)/")
    return {inside + p: t.decode("utf-8", "replace") for p, t in found.items() if not skip.search(p)}


def crates_without_text(data: bytes) -> list[str]:
    """Rust packages of a vendor archive that name their licence but include no text."""
    licences, have = {}, set()
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for member in archive:
            _, _, path = member.name.removeprefix("./").partition("vendor/")
            crate, _, file = path.partition("/")
            if file == "Cargo.toml":
                manifest = archive.extractfile(member).read().decode()
                licence = re.search(r'^license = "(.+)"', manifest, re.MULTILINE)
                licences[crate] = licence[1] if licence else "see its source"
            elif file and _wanted(path):
                have.add(crate)
    return [f"{crate}: {licence}" for crate, licence in sorted(licences.items()) if crate not in have]


def _wanted(path: str) -> bool:
    folder, _, name = path.rpartition("/")
    named = IS_LICENCE.match(name) and not NOT_TEXT.search(name)
    return bool(named or (re.search(r"(^|/)LICENSES?$", folder) and name.endswith(".txt")))


def write(path: Path, title: str, texts: dict[str, str]) -> None:
    """One file with every text once, headed by the files it was found in."""
    if not texts:
        raise SystemExit(f"{title}: no licence text found")
    by_text: dict[str, tuple[str, list[str]]] = {}
    for name in sorted(texts, key=lambda n: (n.count("/"), n)):
        text = "\n".join(line.rstrip() for line in texts[name].replace("\r\n", "\n").split("\n")).strip()
        if text:
            by_text.setdefault(hashlib.sha256(" ".join(text.split()).encode()).hexdigest(), (text, []))[1].append(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    rule = "=" * 78
    parts = [f"Licence texts of {title}\n"]
    parts += [f"{rule}\n" + "\n".join(names) + f"\n{rule}\n\n{text}\n" for text, names in by_text.values()]
    path.write_text("\n".join(parts), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {len(by_text)} texts from {len(texts)} files, {path.stat().st_size // 1024} KB")


def pinned() -> dict[str, str]:
    return dict(re.findall(r"^([A-Z]+_IMAGE)=(\S+)$", (ROOT / "containers/images.env").read_text(), re.MULTILINE))


def ask(image: str, *command: str) -> str:
    run = ["podman", "run", "--rm", "--network=none", "--entrypoint", command[0], image, *command[1:]]
    return subprocess.run(run, capture_output=True, text=True, check=True).stdout


def podman_static(version: str, pool: ThreadPoolExecutor) -> list[str]:
    base = "https://raw.githubusercontent.com/mgoltzsche/podman-static/v" + version
    dockerfile = fetch(base + "/Dockerfile").decode()
    versions = dict(re.findall(r"^ARG ([A-Z]+)_VERSION=(\S+)", dockerfile, re.MULTILINE))
    if set(versions) != set(PODMAN_PARTS):
        raise SystemExit(f"podman-static has other parts now: {sorted(set(versions) ^ set(PODMAN_PARTS))}")
    rows = []
    urls = {key: [a.format(v=versions[key]) for a in part[3]] for key, part in PODMAN_PARTS.items()}
    data = {url: pool.submit(fetch, url) for part in urls.values() for url in part}
    for key, (programs, licence, page, _) in PODMAN_PARTS.items():
        v = versions[key]
        texts: dict[str, str] = {}
        for url in urls[key]:
            texts |= texts_in(data[url].result())
            if url.endswith("-vendor.tar.gz") and (without := crates_without_text(data[url].result())):
                note = "They name their licence, but include no text. The texts are in ../texts/."
                texts["Rust packages without a licence file"] = "\n".join([note, "", *without])
        name = key.lower().replace("aardvarkdns", "aardvark-dns").replace("fuseoverlayfs", "fuse-overlayfs")
        write(OUT / f"podman/{name}.txt", f"{name} {v} and the packages built into it", texts)
        rows.append(f"| {programs} | {v} | {licence} | [{name}.txt]({name}.txt) | {page.format(v=v)} |")
    branch = re.search(r"^FROM alpine:(\S+) AS podmanbase", dockerfile, re.MULTILINE)[1]
    index = fetch(f"https://dl-cdn.alpinelinux.org/alpine/v{branch}/main/x86_64/APKINDEX.tar.gz")
    with tarfile.open(fileobj=io.BytesIO(index)) as archive:
        packages = [dict(re.findall(r"^([PVL]):(.+)$", b, re.MULTILINE))
                    for b in archive.extractfile("APKINDEX").read().decode().split("\n\n")]  # fmt: skip
    linked: dict[str, str] = {}
    found = []
    for package in packages:
        if url := LINKED.get(package.get("P", "")):
            v = package["V"].rsplit("-r", 1)[0]
            url = url.format(v=v, minor=v.rsplit(".", 1)[0])
            found.append((package["P"], v, package["L"], url, pool.submit(fetch, url)))
    if len(found) != len(LINKED):
        raise SystemExit(f"Alpine {branch} lacks some of {sorted(LINKED)}")
    for name, v, licence, url, archive in found:
        texts, file = texts_in(archive.result(), f"{name} {v}: "), "libraries.txt"
        if not texts:  # it names its licence, but includes no text
            if licence not in COMMON:
                raise SystemExit(f"{url}: no licence text found")
            file = f"../texts/{licence}.txt"
        linked |= texts
        rows.append(f"| linked in: {name} | {v} | {licence} | [{file}]({file}) | {url} |")
    write(OUT / "podman/libraries.txt", f"the libraries of Alpine {branch} linked into these programs", linked)
    return rows


def caddy(image: str, pool: ThreadPoolExecutor) -> str:
    info = [line.split("\t") for line in ask(image, "caddy", "build-info").splitlines()]
    version = ask(image, "caddy", "version").split()[0]
    modules = [(row[1], row[2]) for row in info if row[0] == "dep"]
    modules = [m for m in modules if m[0] != "github.com/caddyserver/caddy/v2"]

    def module(item: tuple[str, str]) -> dict[str, str]:
        path, v = (re.sub("[A-Z]", lambda m: "!" + m[0].lower(), part) for part in item)
        data = fetch(f"https://proxy.golang.org/{path}/@v/{v}.zip")
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            top = f"{item[0]}@{item[1]}/"
            names = [n for n in archive.namelist() if _wanted(n) and "testdata/" not in n]
            found = {f"{item[0]} {item[1]}: {n.removeprefix(top)}": archive.read(n).decode("utf-8", "replace") for n in names}
        if not found:
            print(f"  no licence file: {item[0]} {item[1]}")
        return found

    texts = texts_in(fetch(f"{GITHUB}/caddyserver/caddy/archive/refs/tags/{version}.tar.gz"))
    for found in pool.map(module, modules):
        texts |= found
    write(OUT / "caddy/caddy.txt", f"Caddy {version} and the Go packages built into it", texts)
    return version


def main() -> None:
    images = pinned()
    static = re.search(r'^PODMAN_STATIC_VER="(.+)"', (ROOT / "deploy/bundle.sh").read_text(), re.MULTILINE)[1]
    redis = re.search(r"v=(\S+)", ask(images["REDIS_IMAGE"], "redis-server", "--version"))[1]
    postgres = ask(images["POSTGRES_IMAGE"], "postgres", "--version").split()[-1]
    for name in ("caddy", "podman", "postgresql", "redis", "texts"):
        shutil.rmtree(OUT / name, ignore_errors=True)
        (OUT / name).mkdir(parents=True)
    for name in ("LICENSE.txt", "REDISCONTRIBUTIONS.txt"):
        (OUT / "redis" / name).write_bytes(fetch(f"https://raw.githubusercontent.com/redis/redis/{redis}/{name}"))
    tag = "REL_" + postgres.replace(".", "_")
    (OUT / "postgresql/COPYRIGHT").write_bytes(fetch(f"https://raw.githubusercontent.com/postgres/postgres/{tag}/COPYRIGHT"))
    # Two pools, as the parts wait for their own downloads.
    with ThreadPoolExecutor(8) as pool, ThreadPoolExecutor(2) as parts:
        for name, text in zip(COMMON, pool.map(lambda n: fetch(f"{SPDX}/{n}.txt"), COMMON), strict=True):
            (OUT / f"texts/{name}.txt").write_bytes(text)
        podman_rows = parts.submit(podman_static, static, pool)
        caddy_version = parts.submit(caddy, images["CADDY_IMAGE"], pool).result()
        rows = podman_rows.result()
    (OUT / "podman/README.md").write_text(
        f"# podman-static {static}\n\n"
        "The Podman in `podman/` of the offline bundle, built by the podman-static project "
        f"(Apache-2.0, {GITHUB}/mgoltzsche/podman-static/tree/v{static}) from these sources. Its Dockerfile there "
        "is the script that builds them.\n\n"
        "| Programs | Version | Licence | Texts | Source |\n|---|---|---|---|---|\n" + "\n".join(rows) + "\n"
    )
    # A test compares these with the pinned versions.
    (OUT / "VERSIONS").write_text(
        "".join(f"{k}={images[k]}\n" for k in ("CADDY_IMAGE", "POSTGRES_IMAGE", "REDIS_IMAGE"))
        + f"PODMAN_STATIC_VER={static}\n"
        + f"# Caddy {caddy_version}, PostgreSQL {postgres}, Redis {redis}\n"
    )


if __name__ == "__main__":
    main()
