# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Run the deployment scripts against stand-ins for podman and systemd."""

from __future__ import annotations

import gzip
import os
import pathlib
import re
import shutil
import subprocess
import tarfile

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEPLOY = REPO_ROOT / "deploy"

pytestmark = pytest.mark.skipif(
    os.uname().sysname != "Linux" or not shutil.which("bash"), reason="Linux deployment scripts"
)

STUBS = {
    "podman": """
case "$1" in
    --version) echo "podman version 5.0.0" ;;
    ps) echo running ;;
    exec) echo "-- dump" ;;
esac
""",
    "systemctl": "",
    "loginctl": "",
    "launchctl": "",
    "curl": "echo 200",
    "sleep": "",
}


@pytest.fixture()
def machine(tmp_path):
    """Run a script with its own HOME and stubbed system commands."""
    home, bin_dir = tmp_path / "home", tmp_path / "bin"
    home.mkdir()
    bin_dir.mkdir()
    for name, body in STUBS.items():
        stub = bin_dir / name
        stub.write_text(f"#!/bin/sh\n{body}\n")
        stub.chmod(0o755)
    env = {"HOME": str(home), "USER": "tester", "PATH": f"{bin_dir}:/usr/bin:/bin"}

    def run(*args: str, check: bool = True, **extra: str) -> subprocess.CompletedProcess:
        out = subprocess.run(
            ["bash", *map(str, args)],
            env=env | extra,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=120,
            check=False,
        )
        assert not check or out.returncode == 0, out.stdout + out.stderr
        return out

    run.home = home
    return run


def _install(machine, *args: str, **kwargs) -> dict[str, str]:
    machine(DEPLOY / "install.sh", "-y", "--skip-admin", "--mode", "systemd", *args, **kwargs)
    text = (machine.home / ".config/resoflow/resoflow.env").read_text()
    return dict(line.split("=", 1) for line in text.splitlines() if "=" in line and line[0] != "#")


def test_updating_an_old_install_adds_the_settings_it_lacks(machine):
    env_file = machine.home / ".config/resoflow/resoflow.env"
    env_file.parent.mkdir(parents=True)
    # No final newline, as an editor may leave it.
    env_file.write_text("SECRET_KEY=keep\nREDIS_URL=redis://127.0.0.1:6379/0\nRESOFLOW_AUTH_RATE_LIMIT_PER_MIN=7")
    env_file.chmod(0o644)

    first = _install(machine)
    assert first["SECRET_KEY"] == "keep"
    assert first["RESOFLOW_AUTH_RATE_LIMIT_PER_MIN"] == "7"
    assert first["RESOFLOW_ENABLE_API_DOCS"] == "false"
    assert first["FORWARDED_ALLOW_IPS"] == "127.0.0.1"
    assert first["REDIS_PASSWORD"]
    assert first["REDIS_URL"] == f"redis://:{first['REDIS_PASSWORD']}@127.0.0.1:6379/0"
    assert env_file.stat().st_mode & 0o777 == 0o600

    assert _install(machine)["REDIS_PASSWORD"] == first["REDIS_PASSWORD"]


def test_public_url_turns_on_multi_user_unless_refused(machine):
    url = ("--public-url", "https://nmr.example.edu")
    assert _install(machine)["RESOFLOW_PATH_SCOPING_MODE"] == "single_user"
    assert _install(machine, *url)["RESOFLOW_PATH_SCOPING_MODE"] == "multi_user"
    assert _install(machine)["RESOFLOW_PATH_SCOPING_MODE"] == "multi_user"
    assert _install(machine, *url, "--single-user")["RESOFLOW_PATH_SCOPING_MODE"] == "single_user"


def test_proxy_headers_are_trusted_only_on_loopback(machine):
    assert _install(machine)["RESOFLOW_TRUST_LOCAL_PROXY"] == "true"
    assert _install(machine, "--lan")["RESOFLOW_TRUST_LOCAL_PROXY"] == "false"


def test_short_admin_password_stops_the_install(machine):
    out = machine(
        DEPLOY / "install.sh", "-y", "--admin-email", "a@b.edu", "--admin-password", "short", check=False
    )
    assert out.returncode == 1
    assert "8 to 72" in out.stderr


def test_read_only_browse_root_survives_an_update(machine, tmp_path):
    for name in ("spectra", "scratch", "gone"):
        (tmp_path / name).mkdir()
    _install(
        machine,
        "--extra-browse-root", f"{tmp_path}/spectra:ro",
        "--extra-browse-root", f"{tmp_path}/scratch",
        "--extra-browse-root", f"{tmp_path}/gone",
    )  # fmt: skip
    machine(DEPLOY / "browse-roots.sh", "remove", tmp_path / "gone")
    env = _install(machine)
    assert env["RESOFLOW_EXTRA_BROWSE_ROOTS"] == "/data/extra/spectra:/data/extra/scratch"
    for name in ("api", "worker"):
        unit = (machine.home / f".config/systemd/user/resoflow-{name}.service").read_text()
        assert unit.count(f"-v {tmp_path}/spectra:/data/extra/spectra:ro,z ") == 1
        assert unit.count(f"-v {tmp_path}/scratch:/data/extra/scratch:z ") == 1
        assert "gone" not in unit


def test_install_waits_for_the_api_behind_the_web_page(machine, tmp_path):
    (tmp_path / "bin/curl").write_text(
        """#!/bin/sh
echo "$@" >> "$HOME/curl.log"
case "$*" in *api/capabilities*) ;; *) echo 200; exit ;; esac
[ "$(wc -l < "$HOME/curl.log")" -gt 3 ] && echo 200 || echo 502
"""
    )
    install = (DEPLOY / "install.sh", "-y", "--skip-admin", "--mode", "systemd")
    assert "installed and running" in machine(*install).stdout
    assert len((machine.home / "curl.log").read_text().splitlines()) == 4


def test_every_unit_drops_privileges():
    for name in ("api", "worker", "web", "postgres", "redis"):
        systemd = (DEPLOY / f"systemd/resoflow-{name}.service").read_text()
        assert "--cap-drop=ALL" in systemd and "no-new-privileges" in systemd
        quadlet = (DEPLOY / f"quadlet/resoflow-{name}.container").read_text()
        assert "DropCapability=ALL" in quadlet and "NoNewPrivileges=true" in quadlet


def test_database_images_are_pinned_alike_everywhere():
    pins = dict(
        line.split("=", 1)
        for line in (REPO_ROOT / "containers/images.env").read_text().splitlines()
        if line.startswith(("POSTGRES_IMAGE", "REDIS_IMAGE"))
    )
    for name in ("postgres", "redis"):
        image = pins[f"{name.upper()}_IMAGE"]
        for path in (
            f"systemd/resoflow-{name}.service",
            f"quadlet/resoflow-{name}.container",
            "macos/resoflow-service.sh",
        ):
            assert image in (DEPLOY / path).read_text(), path


def test_backup_saves_database_settings_and_projects(machine, tmp_path):
    env = _install(machine)
    data = pathlib.Path(env["RESOFLOW_HOST_DATA_ROOT"])
    (data / "p1").mkdir()
    (data / "p1/spectrum.ft2").write_text("data")
    dest = tmp_path / "other-disk"
    settings = {"RESOFLOW_BACKUP_DIR": str(dest)}

    machine(DEPLOY / "backup.sh", **settings)
    assert gzip.decompress(next(dest.glob("resoflow_backup_*.sql.gz")).read_bytes()) == b"-- dump\n"
    saved = next(dest.glob("resoflow_env_*.env"))
    assert "SECRET_KEY=" in saved.read_text() and saved.stat().st_mode & 0o077 == 0
    assert not (dest / "projects").exists()

    if shutil.which("rsync"):
        machine(DEPLOY / "backup.sh", **settings, RESOFLOW_BACKUP_PROJECTS="true")
        assert next(dest.glob("projects/*/p1/spectrum.ft2")).read_text() == "data"


def test_failed_dump_leaves_no_backup(machine, tmp_path):
    _install(machine)
    stub = tmp_path / "bin/podman"
    stub.write_text("#!/bin/sh\n[ \"$1\" = ps ] && echo running || { echo partial; exit 1; }\n")
    out = machine(DEPLOY / "backup.sh", check=False)
    assert out.returncode != 0
    assert not list((machine.home / ".local/share/resoflow/backups").iterdir())


NO_NMRPIPE_YET = """#!/bin/sh
echo "$@" >> "$HOME/podman.log"
case "$*" in
    --version) echo "podman version 5.0.0" ;;
    "ps "*) echo running ;;
    "image exists localhost/resoflow-nmrpipe:latest") [ -e "$HOME/built" ] ;;
    build*resoflow-nmrpipe*) [ -z "$DOWNLOAD_FAILS" ] && touch "$HOME/built" ;;
esac
"""


def test_nmrpipe_is_built_and_turned_on_only_when_asked_for(machine, tmp_path):
    (tmp_path / "bin/podman").write_text(NO_NMRPIPE_YET)
    log = machine.home / "podman.log"

    def builds():
        return [line for line in log.read_text().splitlines() if line.startswith("build ")]

    assert _install(machine)["RESOFLOW_ENABLE_PROCESSING"] == "false"
    assert not builds()

    install = (DEPLOY / "install.sh", "-y", "--skip-admin", "--mode", "systemd", "--with-nmrpipe")
    out = machine(*install, "--port", "9000", check=False, DOWNLOAD_FAILS="1")
    assert out.returncode == 1 and "NMRPipe image could not be built" in out.stderr
    settings = (machine.home / ".config/resoflow/resoflow.env").read_text()
    assert "RESOFLOW_ENABLE_PROCESSING=false" in settings and "WEB_PORT=8080" in settings

    log.unlink()
    assert _install(machine, "--with-nmrpipe")["RESOFLOW_ENABLE_PROCESSING"] == "true"
    assert len(builds()) == 1 and "Containerfile.nmrpipe" in builds()[0]
    # An update keeps both.
    assert _install(machine)["RESOFLOW_ENABLE_PROCESSING"] == "true"
    assert _install(machine, "--with-nmrpipe")["RESOFLOW_ENABLE_PROCESSING"] == "true"
    assert len(builds()) == 1


NOTHING_BUILT_YET = """#!/bin/sh
echo "$@" >> "$HOME/podman.log"
case "$*" in
    --version) echo "podman version 5.0.0" ;;
    "ps "*) echo running ;;
    "image exists localhost/resoflow-"*) name="${3#*resoflow-}"; [ -e "$HOME/built-${name%%:*}" ] ;;
    build*)
        [ -z "$DOWNLOAD_FAILS" ] || exit 1
        name="${*##*Containerfile.}"; touch "$HOME/built-${name%% *}" ;;
esac
"""


def test_the_installer_builds_missing_images_itself(machine, tmp_path):
    (tmp_path / "bin/podman").write_text(NOTHING_BUILT_YET)
    install = (DEPLOY / "install.sh", "-y", "--skip-admin", "--mode", "systemd")
    out = machine(*install, check=False, DOWNLOAD_FAILS="1")
    assert out.returncode == 1 and "Nothing was installed or changed" in out.stderr
    assert not (machine.home / ".config/resoflow").exists()

    def builds() -> int:
        log = machine.home / "podman.log"
        count = sum(line.startswith("build ") for line in log.read_text().splitlines())
        log.unlink()
        return count

    builds()
    _install(machine)
    assert builds() == 6
    _install(machine)
    assert builds() == 0
    # Each fit runs in this one, so a missing one would show only then.
    (machine.home / "built-chemex").unlink()
    _install(machine)
    assert builds() == 6


def test_static_podman_archive_is_unpacked_and_used(machine, tmp_path):
    archive = tmp_path / "podman-linux-amd64.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        tar.add(tmp_path / "bin/podman", "podman-linux-amd64/usr/local/bin/podman")
    env = _install(machine, "--podman", str(archive))
    unpacked = machine.home / ".local/podman-static/podman-linux-amd64/usr/local/bin/podman"
    assert env["PODMAN_BIN"].strip('"') == str(unpacked) and unpacked.exists()


def test_offline_bundle_asks_for_the_nmrpipe_image(machine, tmp_path):
    (tmp_path / "bin/podman").write_text(NO_NMRPIPE_YET)
    bundle = tmp_path / "bundle/deploy"
    shutil.copytree(DEPLOY, bundle)
    install = (bundle / "install.sh", "-y", "--skip-admin", "--mode", "systemd", "--with-nmrpipe")
    out = machine(*install, check=False)
    assert out.returncode == 1 and "does not contain NMRPipe" in out.stderr
    assert not (machine.home / ".config/resoflow").exists()
    (machine.home / "built").touch()  # loaded by hand
    machine(*install)


# `podman save` as it is: without the option, the other names become names of the first image.
# `podman run` answers with the packages of an Alpine or a Debian image.
PACKS_IMAGES = r"""#!/bin/sh
case "$*" in
    "run "*resoflow-web*installed|"run "*postgres*installed|"run "*redis*installed)
        printf 'P:.deps\n\nP:busybox\nV:1.37\nL:%s\no:busybox\nc:abc123\n' "${APK_LICENCE:-GPL-2.0-only}" ;;
    "run "*installed) exit 1 ;;
    "run "*dpkg-query*) echo 'libc6|2.41-12|glibc|2.41-12' ;;
    "run "*python3*) echo '| ChemEx | 2026.9 | GPL-3.0-or-later | https://pypi.org/project/ChemEx/2026.9/#files |' ;;
esac
[ "$1" = save ] || exit 0
shift
multi=false
while :; do
    case "$1" in
        -m|--multi-image-archive) multi=true; shift ;;
        -o) out="$2"; shift 2 ;;
        *) break ;;
    esac
done
if [ "$multi" = true ]; then printf '%s\n' "$@"; else echo "$1"; fi > "$out"
"""


@pytest.fixture()
def make_bundle(machine, tmp_path):
    """Make a bundle in a copy of the needed folders; return the output and its files by path."""
    (tmp_path / "bin/podman").write_text(PACKS_IMAGES)
    repo = tmp_path / "repo"
    for folder in ("deploy", "scripts/licenses"):
        shutil.copytree(REPO_ROOT / folder, repo / folder)
    (repo / "containers").mkdir()
    shutil.copy(REPO_ROOT / "containers/images.env", repo / "containers")
    shutil.copy(REPO_ROOT / "LICENSE", repo)

    def make(**env: str):
        out = machine(repo / "deploy/bundle.sh", "v1", check=False, **env)
        name = "resoflow-v1-offline-bundle"
        if out.returncode:
            return out, {}
        with tarfile.open(repo / f"dist/{name}.tar.gz") as bundle:
            files = {m.name.removeprefix(f"{name}/"): m for m in bundle if m.isfile()}
            return out, {path: bundle.extractfile(m).read() for path, m in files.items()}

    return make


def test_offline_bundle_holds_every_image(make_bundle):
    _, files = make_bundle()
    images = gzip.decompress(files["images/resoflow-images.tar.gz"]).decode()
    assert images.split() == [
        *(f"localhost/resoflow-{name}:latest" for name in ("api", "worker", "chemex", "web")),
        "docker.io/library/postgres:16-alpine",
        "docker.io/library/redis:7-alpine",
    ]


def test_offline_bundle_holds_the_licences_and_sources(make_bundle):
    _, files = make_bundle()
    assert files["LICENSE"] == (REPO_ROOT / "LICENSE").read_bytes()
    for path in (DEPLOY / "licenses").rglob("*"):
        if path.is_file():
            assert files[f"licenses/{path.relative_to(DEPLOY / 'licenses')}"] == path.read_bytes()
    assert "licenses/README.md" in files["INSTALL.md"].decode()
    lists = {p: t.decode() for p, t in files.items() if p.startswith("licenses/images/")}
    assert len(lists) == 6
    assert "aports/tree/abc123" in lists["licenses/images/redis.md"]
    assert ".deps" not in lists["licenses/images/redis.md"]
    assert "snapshot.debian.org/package/glibc/2.41-12/" in lists["licenses/images/resoflow-api.md"]
    assert "ChemEx" in lists["licenses/images/resoflow-chemex.md"]

    # A new licence in an image must not go unnoticed.
    out, _ = make_bundle(APK_LICENCE="MIT AND (New-1.0 OR GPL-2.0-only)")
    assert out.returncode and "no licence text for: New-1.0" in out.stderr


def test_collected_licences_are_those_of_the_pinned_versions():
    """If this fails, run scripts/licenses/collect.py and look at what changed."""
    pins = (REPO_ROOT / "containers/images.env").read_text() + (DEPLOY / "bundle.sh").read_text()
    for line in (DEPLOY / "licenses/VERSIONS").read_text().splitlines():
        if not line.startswith("#"):
            assert line in pins.replace('"', "").splitlines()


def test_build_script_builds_the_other_images_without_nmrpipe(machine, tmp_path):
    (tmp_path / "bin/podman").write_text(NO_NMRPIPE_YET)
    machine(REPO_ROOT / "containers/build.sh", "--no-cleanup")
    built = [li for li in (machine.home / "podman.log").read_text().splitlines() if li[:6] == "build "]
    assert len(built) == 6 and not any("nmrpipe" in line for line in built)


# An image store: images.txt holds "created|repository|tag|id" lines. As in podman, a template
# with the image ID fails at the pod's infra container, which has no image.
IMAGE_STORE = r"""
store="$HOME/images.txt"
last() { for last; do :; done; }
case "$1" in
    images)
        for arg; do case "$arg" in reference=*) ref="${arg#reference=}" ;; esac; done
        case "$*" in
            *dangling=true*) ;;
            *.Repository*) cut -d'|' -f2 "$store" ;;
            *.CreatedAt*) awk -F'|' -v r="$ref" '$2 == r { print $1 "|" $3 "|" $4 }' "$store" ;;
            *) awk -F'|' -v r="$ref" '$2 ":" $3 == r { print $4 }' "$store" ;;
        esac ;;
    ps)
        case "$*" in
            *json*) printf '[{"ImageID": ""},\n{"ImageID": "%s"}]\n' "$(cat "$HOME/in_use")" ;;
            *) exit 125 ;;
        esac ;;
    untag|rmi)
        last "$@"
        echo "$1 $last" >> "$HOME/podman.log"
        awk -F'|' -v r="$last" '$2 ":" $3 != r' "$store" > "$store.new" && mv "$store.new" "$store" ;;
esac
"""


@pytest.fixture()
def clean_images(machine, tmp_path):
    """Sweep a store with the given images and return what is left and what podman was told."""
    (tmp_path / "bin/podman").write_text(f"#!/bin/sh\n{IMAGE_STORE}\n")

    def clean(images: dict[str, tuple[str, list[str]]], *options: str, in_use: str = "none"):
        store, log = machine.home / "images.txt", machine.home / "podman.log"
        store.write_text(
            "".join(
                f"2026-12-{day} 10:00:00 +0000 UTC|localhost/resoflow-base|{tag}|{image}\n"
                for image, (day, tags) in images.items()
                for tag in tags
            )
        )
        (machine.home / "in_use").write_text(f"{in_use}000000")  # ps has longer IDs
        log.write_text("")
        script = f'set -euo pipefail; . "{DEPLOY}/lib/image_cleanup.sh"; rf_image_cleanup "$@"'
        out = machine("-c", script, "cleanup", *options).stdout
        left: dict[str, list[str]] = {}
        for line in store.read_text().splitlines():
            _, _, tag, image = line.split("|")
            left.setdefault(image, []).append(tag)
        return left, log.read_text().split(), out

    return clean


def test_an_unchanged_image_keeps_one_version_name(clean_images):
    names = ["v0.1.0-99-gaaa", "v0.1.0-270-gbbb", "v0.1.0-101-gccc-dirty"]
    images = {"a1": ("25", ["latest", *names])}
    # In use, as after a restart: it loses names all the same, and never through rmi.
    left, told, out = clean_images(images, in_use="a1")
    assert left == {"a1": ["latest", "v0.1.0-270-gbbb"]}
    assert "rmi" not in told and "Nothing to reclaim" not in out

    # The version just built stays, though another branch had a higher number.
    left, _, _ = clean_images(images, "--current", "v0.1.0-99-gaaa")
    assert left == {"a1": ["latest", "v0.1.0-99-gaaa"]}
    # An image that this build did not make has no such name.
    left, _, _ = clean_images(images, "--current", "v0.1.0-300-gddd")
    assert left == {"a1": ["latest", "v0.1.0-270-gbbb"]}

    left, told, out = clean_images(images, "--dry-run")
    assert len(left["a1"]) == 4 and not told and out.count("would drop") == 2
    assert "Nothing to reclaim" in clean_images({"a1": ("25", ["latest", "v1"])})[2]


def test_superseded_images_are_counted_not_their_names(clean_images):
    images = {
        "a1": ("25", ["latest", "v5"]),
        "b2": ("24", ["v4", "v3"]),
        "c3": ("23", ["v2"]),
        "d4": ("22", ["v1", "v0"]),
    }
    assert clean_images(images)[0] == {"a1": ["latest", "v5"], "b2": ["v4"]}
    left, _, _ = clean_images(images, "--keep", "2")
    assert left == {"a1": ["latest", "v5"], "b2": ["v4"], "c3": ["v2"]}
    left, _, out = clean_images(images, "--keep", "0", in_use="c3")
    assert left == {"a1": ["latest", "v5"], "c3": ["v2"]} and "1 still in use" in out
    # Without `:latest` the newest image is what a restart would fall back on.
    del images["a1"]
    assert clean_images(images, "--keep", "0")[0] == {"b2": ["v4"]}


def test_image_builds_outlast_a_short_network_problem():
    """uv gives up after three quick tries by default, which ended whole builds."""
    for path in (REPO_ROOT / "containers").glob("Containerfile.*"):
        for stage in re.split(r"^FROM ", path.read_text(), flags=re.MULTILINE):
            before, uses_uv, _ = stage.partition("uv sync" if "uv sync" in stage else "uv pip")
            assert not uses_uv or "UV_HTTP_RETRIES=10" in before, path.name


def test_viewer_and_server_are_the_same_spex():
    images = (REPO_ROOT / "containers/images.env").read_text()
    commit = re.search(r"^SPEX_COMMIT=([0-9a-f]{40})$", images, re.MULTILINE)[1]
    packages = [p.name for p in (REPO_ROOT / "frontend/vendor").glob("*.tgz")]
    assert len(packages) == 1 and packages[0].endswith(f"-{commit[:7]}.tgz")
    assert f"file:vendor/{packages[0]}" in (REPO_ROOT / "frontend/package.json").read_text()
