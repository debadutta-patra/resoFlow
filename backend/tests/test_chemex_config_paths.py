"""File references inside a ChemEx config must never leave the analysis's project.

The browser sends the whole config back on save and run, so its ``path``, ``filename``,
``experiments_dir``, ``data_files`` and the experiment TOML text are all untrusted.
"""

from __future__ import annotations

import importlib
from pathlib import Path

import pytest

from app.services.fitting import config_paths
from app.services.fitting.chemex_output import locate
from app.services.fitting.chemex_workspace import stage_validation_workspace
from app.services.path_auth import (
    PathAccessDeniedError,
    PathAuthError,
    assert_tree_confined,
    copy_beneath,
    open_beneath,
)
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401


@pytest.fixture
def alice(multi_user_env):  # noqa: F811
    client, layout = multi_user_env["client"], multi_user_env["layout"]
    headers = multi_user_env["headers"](multi_user_env["alice"])

    def make(kind: str):
        project = client.post(
            "/api/projects",
            json={"name": "P", "local_directory_path": str(layout["alice_ws"])},
            headers=headers,
        ).json()
        base = f"/api/projects/{project['project_uuid']}/analysis"
        analysis = client.post(base, json={"name": "A", "analysis_type": kind}, headers=headers).json()
        folder = {"15N-CEST": "cest"}.get(kind, kind.lower()) + "_fitting"
        run_dir = Path(project["local_directory_path"]) / folder / analysis["analysis_uuid"]
        return run_dir, f"{base}/{analysis['analysis_uuid']}"

    return client, layout, headers, make


SECRET = "secret.txt"


@pytest.mark.parametrize("kind,route", [("15N-CEST", "cest"), ("EXCHANGE", "exchange"), ("CPMG", "cpmg")])
def test_saving_a_config_cannot_read_or_write_another_user(alice, kind, route):
    client, layout, headers, make = alice
    run_dir, base = make(kind)
    (run_dir / "experiments").mkdir(parents=True)
    target = layout["bob_ws"] / "planted.toml"
    secret = (layout["bob_private"] / SECRET).read_text().strip()

    res = client.put(
        f"{base}/{route}/config",
        headers=headers,
        json={
            "experiments_dir": str(layout["bob_ws"]),
            "data_files": {"A1:x": str(layout["bob_private"] / SECRET)},
            "generatedExperiments": [
                {"filename": "a.toml", "path": str(layout["bob_private"] / SECRET)},
                {"filename": str(target), "path": str(target), "toml_content": "owned = 1"},
                {"filename": "../../../../escape.toml", "toml_content": "owned = 1"},
                {"filename": "env", "path": "/proc/self/environ"},
            ],
        },
    )
    assert res.status_code == 200
    assert secret not in res.text and "PATH=" not in res.text
    assert not target.exists()
    # The inline experiments were kept, under safe names in the run's own folder.
    if route != "cpmg":
        assert {p.name for p in (run_dir / "experiments").iterdir()} >= {"planted.toml", "escape.toml"}

    saved = client.get(f"{base}/{route}/config", headers=headers).text
    assert str(layout["bob_ws"]) not in saved and str(layout["bob_private"]) not in saved


def test_profiles_do_not_open_or_reveal_foreign_files(alice):
    client, layout, headers, make = alice
    run_dir, base = make("15N-CEST")
    run_dir.mkdir(parents=True)
    # Written straight to disk, as by an older version that accepted it.
    foreign = str(layout["bob_private"] / SECRET)
    (run_dir / "config.json").write_text('{"data_files": {"A1:x": "%s"}}' % foreign)
    assert client.get(f"{base}/cest/profiles", headers=headers).json() == {"profiles": []}


@pytest.mark.parametrize("name", ["cest", "cpmg", "exchange"])
def test_worker_setup_stays_in_the_run_directory(alice, name):
    _, layout, _, _ = alice
    task = importlib.import_module(f"app.services.fitting.{name}_tasks")
    run_dir = layout["alice_ws"] / f"{name}_fitting" / "u1"
    run_dir.mkdir(parents=True)
    planted = layout["bob_ws"] / "worker.toml"
    getattr(task, f"_setup_{name}_directory")(
        str(run_dir),
        {
            "generatedExperiments": [
                {"filename": str(planted), "toml_content": "owned = 1"},
                {"filename": "stolen.toml", "path": str(layout["bob_private"] / SECRET)},
            ],
            "data_files": {"A1:x": str(layout["bob_private"] / SECRET)},
        },
    )
    assert not planted.exists()
    secret = (layout["bob_private"] / SECRET).read_text().strip()
    assert all(secret not in p.read_text() for p in run_dir.rglob("*") if p.is_file())


@pytest.mark.parametrize(
    "toml",
    [
        '[data]\npath = "{bob}"\n',
        '[DATA]\nPATH = "{bob}"\n',
        'data = {{ path = "{bob}" }}\n',
        '[data]\npath = "../../../../bob"\n',
        '[data]\npath = "../Data"\n[data.profiles]\nA1 = "{bob}/secret.txt"\n',
        '[data]\npath = "../Data"\n[data.profiles]\nA1 = ["ok.dat", "../../../x"]\n',
    ],
)
def test_experiment_toml_cannot_point_chemex_elsewhere(alice, tmp_path, toml):
    _, layout, _, _ = alice
    run_dir = layout["alice_ws"] / "cest_fitting" / "u2"
    run_dir.mkdir(parents=True)
    text = toml.format(bob=layout["bob_private"])
    with pytest.raises(PathAccessDeniedError):
        config_paths.check_experiment_toml(text, run_dir)
    stage = tmp_path / "stage"
    stage.mkdir()
    with pytest.raises(PathAccessDeniedError):
        stage_validation_workspace(run_dir, stage, experiments=[{"filename": "a.toml", "toml_content": text}])


def test_generated_experiment_toml_is_accepted(alice):
    _, layout, _, _ = alice
    run_dir = layout["alice_ws"] / "cest_fitting" / "u3"
    run_dir.mkdir(parents=True)
    config_paths.check_experiment_toml(
        '[data]\npath = "../data/600MHz_25hz"\n[data.profiles]\nA1N = "A1N.out"\n', run_dir
    )


@pytest.mark.parametrize("residue", ["../x", "/etc", "..", "a/b"])
def test_residue_names_are_single_components(residue):
    with pytest.raises(PathAuthError):
        config_paths.output_component(residue)


def test_step_name_cannot_be_a_path(alice, tmp_path):
    client, layout, headers, make = alice
    run_dir, base = make("15N-CEST")
    run_dir.mkdir(parents=True)
    plots = layout["bob_ws"] / "run" / "Statistics" / "MonteCarlo" / "plots.pdf"
    plots.parent.mkdir(parents=True)
    plots.write_bytes(b"%PDF bob")
    res = client.get(
        f"{base}/statistics/plots/monte_carlo",
        params={"step_name": str(layout["bob_ws"] / "run")},
        headers=headers,
    )
    assert res.status_code == 400
    with pytest.raises(PathAuthError):
        locate.step_dir(tmp_path, "../other")


def test_symlink_out_of_a_run_folder_is_refused(alice):
    client, layout, headers, make = alice
    run_dir, base = make("15N-CEST")
    output = run_dir / "Output"
    output.mkdir(parents=True)
    (output / "loot.toml").symlink_to(layout["bob_private"] / SECRET)
    res = client.get(f"{base}/cest/config", headers=headers)
    assert res.status_code == 403
    assert str(layout["bob_private"]) not in res.text


def test_symlinks_inside_the_project_still_work(tmp_path):
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "a.out").write_text("1 2 3")
    (tmp_path / "Data").mkdir()
    (tmp_path / "Data" / "a.out").symlink_to("../data/a.out")
    assert_tree_confined(tmp_path / "Data", tmp_path)
    with open_beneath(tmp_path, tmp_path / "Data" / "a.out") as f:
        assert f.read() == "1 2 3"


def test_open_beneath_and_copy_refuse_escapes(tmp_path):
    root, outside = tmp_path / "root", tmp_path / "outside"
    root.mkdir()
    outside.mkdir()
    (outside / "s").write_text("secret")
    (root / "link").symlink_to(outside / "s")
    (root / "dir").symlink_to(outside, target_is_directory=True)
    for path in ("link", "dir/s", "../outside/s"):
        for mode in ("r", "w", "a"):
            with pytest.raises(PathAccessDeniedError):
                open_beneath(root, root / path, mode)
    with pytest.raises(PathAccessDeniedError):
        copy_beneath(root, root / "dir", root / "copy")
    assert (outside / "s").read_text() == "secret"


def test_directory_swapped_after_authorization_is_detected(tmp_path, monkeypatch):
    """An intermediate directory replaced by a symlink between the check and the open."""
    from app.services import path_auth

    root, outside = tmp_path / "root", tmp_path / "outside"
    (root / "a" / "b").mkdir(parents=True)
    (outside / "b").mkdir(parents=True)
    (outside / "b" / "f").write_text("secret")
    (root / "a" / "b" / "f").write_text("mine")
    canonical = Path(root / "a" / "b" / "f").resolve()
    (root / "a").rename(root / "old")
    (root / "a").symlink_to(outside, target_is_directory=True)
    for mode in ("r", "w"):
        with pytest.raises(PathAccessDeniedError):
            path_auth._open_canonical(canonical, mode)
    assert (outside / "b" / "f").read_text() == "secret"


def test_zip_export_refuses_foreign_symlinks(alice):
    from app.services.export.zip_export import stream_analysis_zip

    _, layout, _, _ = alice
    run_dir = layout["alice_ws"] / "cest_fitting" / "u4"
    (run_dir / "Output").mkdir(parents=True)
    (run_dir / "Output" / "loot.txt").symlink_to(layout["bob_private"] / SECRET)
    with pytest.raises(PathAccessDeniedError):
        b"".join(stream_analysis_zip(run_dir, "A"))


def test_local_engine_does_not_inherit_service_secrets(monkeypatch, tmp_path):
    from app.services.fitting.launchers import local
    from resoflow.chemex_api.spec import FitJobSpec

    seen = {}

    class _Proc:
        pid = 1

    monkeypatch.setenv("SECRET_KEY", "x")
    monkeypatch.setenv("DATABASE_URL", "x")
    monkeypatch.setattr(local.subprocess, "Popen", lambda *a, **k: seen.update(k["env"]) or _Proc())
    spec = FitJobSpec(job_id="j", experiment_files=[], parameter_files=[], method_files=[], model="2st")
    local.LocalLauncher().submit(tmp_path, spec, local.Resources())
    assert "SECRET_KEY" not in seen and "DATABASE_URL" not in seen and "PATH" in seen
