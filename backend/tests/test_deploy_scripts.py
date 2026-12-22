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
import shutil
import subprocess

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
