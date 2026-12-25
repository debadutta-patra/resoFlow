"""A saved analysis config is replaced whole or not at all, and a damaged one is never overwritten."""

from __future__ import annotations

import errno
import json
import os
import stat
from types import SimpleNamespace

import pytest

from app.routers import analysis as analysis_router
from app.routers import cpmg as cpmg_router
from app.routers import exchange as exchange_router
from app.services.fitting.run_dirs import ConfigDamagedError, read_config_file, write_config_file
from app.services.path_auth import PathAuthError, build_path_auth_context
from tests.test_chemex_config_paths import alice  # noqa: F401
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401

KINDS = [
    pytest.param("15N-CEST", "cest", "config.json", id="cest"),
    pytest.param("CPMG", "cpmg", "cpmg_config.json", id="cpmg"),
    pytest.param("EXCHANGE", "exchange", "config.json", id="exchange"),
]

FULL = {"method_toml": "[STEP1]\nFIT = ['PB']\n", "parameter_config": {"excludedResidues": ["12N"]}}
GOOD = json.dumps(FULL, indent=2).encode()

DAMAGE = [
    pytest.param(GOOD[: len(GOOD) // 2], id="truncated"),
    pytest.param(b"", id="empty"),
    pytest.param(b"[]", id="not-an-object"),
    pytest.param(b'{"model": "\xff"}', id="not-utf8"),
]

SINGLE_USER = SimpleNamespace()  # a project without an authorization context


@pytest.mark.parametrize("damaged", DAMAGE)
@pytest.mark.parametrize("kind,route,name", KINDS)
def test_damaged_config_is_reported_and_kept(alice, monkeypatch, kind, route, name, damaged):  # noqa: F811
    client, _, headers, make = alice
    run_dir, base = make(kind)
    run_dir.mkdir(parents=True, exist_ok=True)
    config = run_dir / name
    config.write_bytes(damaged)
    # Generating needs spectra before it reads the config; their content does not matter here.
    for module in (analysis_router, cpmg_router, exchange_router):
        monkeypatch.setattr(module, "get_project_spectra_or_400", lambda *a, **k: [SimpleNamespace()])

    calls = [
        ("GET", f"{base}/{route}/config", None),
        ("GET", f"{base}/{route}/profiles", None),
        ("PUT", f"{base}/{route}/config", {"model": "2st"}),
        ("POST", f"{base}/{route}/generate", {"spectrum_ids": [1]}),
        ("POST", f"{base}/{route}/run", {"model": "2st"}),
    ]
    if kind != "CPMG":
        calls.append(("POST", f"{base}/inspection/cest/one-state", {}))
    before = client.get(base, headers=headers).json()["status"]
    for method, url, body in calls:
        res = client.request(method, url, headers=headers, json=body)
        assert res.status_code == 409, (method, url, res.text)
        assert f"{run_dir.parent.name}/{run_dir.name}/{name}" in res.json()["detail"]
        assert config.read_bytes() == damaged, (method, url)
    assert client.get(base, headers=headers).json()["status"] == before


@pytest.mark.parametrize("kind,route,name", KINDS)
def test_config_can_be_saved_again_once_the_damaged_file_is_gone(alice, kind, route, name):  # noqa: F811
    client, _, headers, make = alice
    run_dir, base = make(kind)
    url = f"{base}/{route}/config"

    empty = client.get(url, headers=headers)
    assert empty.status_code == 200
    assert not (empty.json() if kind == "EXCHANGE" else empty.json()["config"])

    assert client.put(url, headers=headers, json=FULL).status_code == 200
    # A partial save keeps the rest.
    assert client.put(url, headers=headers, json={"model": "2st"}).status_code == 200
    saved = json.loads((run_dir / name).read_text())
    assert saved["method_toml"] == FULL["method_toml"] and saved["model"] == "2st"
    assert [p.name for p in run_dir.iterdir() if p.name.endswith(".tmp")] == []


@pytest.mark.parametrize("kind,route,name", KINDS)
def test_a_full_disk_leaves_the_previous_config(alice, monkeypatch, kind, route, name):  # noqa: F811
    client, _, headers, make = alice
    run_dir, base = make(kind)
    url = f"{base}/{route}/config"
    assert client.put(url, headers=headers, json=FULL).status_code == 200
    before = (run_dir / name).read_bytes()

    def no_space(_fd):
        raise OSError(errno.ENOSPC, "No space left on device")

    with monkeypatch.context() as patched:
        patched.setattr(os, "fsync", no_space)
        with pytest.raises(OSError, match="No space left"):
            client.put(url, headers=headers, json={"method_toml": "changed"})
    assert (run_dir / name).read_bytes() == before
    assert [p.name for p in run_dir.iterdir() if p.name.endswith(".tmp")] == []


def test_a_value_that_is_not_json_leaves_the_previous_config(tmp_path):
    path = tmp_path / "config.json"
    path.write_bytes(GOOD)
    with pytest.raises(TypeError):
        write_config_file(SINGLE_USER, str(path), {"a": 1, "b": object()})
    assert path.read_bytes() == GOOD


def test_saving_keeps_permissions_and_links(tmp_path):
    target = tmp_path / "real.json"
    target.write_bytes(GOOD)
    target.chmod(0o660)
    link = tmp_path / "config.json"
    link.symlink_to(target)
    write_config_file(SINGLE_USER, str(link), {"model": "3st"})
    assert link.is_symlink() and read_config_file(SINGLE_USER, str(target)) == {"model": "3st"}
    assert stat.S_IMODE(target.stat().st_mode) == 0o660


def test_an_unreadable_config_is_not_taken_for_a_missing_one(tmp_path):
    (tmp_path / "config.json").mkdir()  # opening it raises an OSError
    with pytest.raises(ConfigDamagedError):
        read_config_file(SINGLE_USER, str(tmp_path / "config.json"))
    assert read_config_file(SINGLE_USER, str(tmp_path / "none.json")) == {}


def test_a_link_out_of_the_project_is_not_written(multi_user_env):  # noqa: F811
    layout = multi_user_env["layout"]
    ctx = build_path_auth_context(multi_user_env["db"], multi_user_env["alice"])
    project = SimpleNamespace(local_directory_path=str(layout["alice_ws"]), _path_auth_ctx=ctx)
    victim = layout["bob_ws"] / "config.json"
    victim.write_bytes(GOOD)
    link = layout["alice_ws"] / "config.json"
    link.symlink_to(victim)
    with pytest.raises(PathAuthError):
        write_config_file(project, str(link), {"model": "3st"})
    assert victim.read_bytes() == GOOD
