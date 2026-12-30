"""POST …/analysis/{uuid}/continue: the new analysis runs at once, from its own folder only.

The source runs are laid out by the code that lays out real ones: what Generate leaves
(lower-case folders, absolute paths in the config), then the setup step of a run. The source
folder is deleted before the new analysis is checked, so nothing can still depend on it.
"""

import json
import os
import re
import shutil
import tomllib
from pathlib import Path

import pytest

from app import models
from app.services.fitting import continue_run as service
from app.services.fitting.cest_tasks import _setup_cest_directory
from app.services.fitting.cpmg_tasks import _setup_cpmg_directory
from app.services.fitting.exchange_tasks import _setup_exchange_directory

from tests.test_chemex_api_endpoints import auth_headers, client, db_session, test_project  # noqa: F401
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401

BASELINES = Path(__file__).resolve().parent / "fixtures" / "baselines" / "2026.6.1"
CEST_INPUTS = BASELINES / "resoflow_cest" / "inputs"
CPMG_INPUTS = BASELINES / "resoflow_cpmg" / "inputs"

SOURCE = "11111111-aaaa-4bbb-8ccc-222222222222"
METHOD = 'FORMAT_VERSION = 2\n\n[STEP1]\nROLES = [{ FIT = ["PB", "KEX_AB", "DW_AB"] }]\n'
OLD_PARAMETERS = "[GLOBAL]\nPB = 0.05\nKEX_AB = 500\n"
RESTART = """# Latest committed continuation state reached by this invocation.

["CS_A"]
"14N" = [113.589, -100.0, 300.0]
"15N" = [117.762, -100.0, 300.0]

["DW_AB"]
"14N" = [3.25, -100.0, inf]
"15N" = [-1.5, -100.0, 100.0]

["GLOBAL"]
"KEX_AB" = [338.6561109087517, 0.0, 1000000.0]
"PB" = [0.0035616643046219023, 0.0, 1.0]

["R2_A, B0->600.3MHZ"]
"14N" = [11.5, 0.0, 1000.0]
"""

KINDS = {
    "15N-CEST": ("cest_fitting", "config.json", "cest/config", _setup_cest_directory),
    "CPMG": ("cpmg_fitting", "cpmg_config.json", "cpmg/config", _setup_cpmg_directory),
    "EXCHANGE": ("exchange_fitting", "config.json", "exchange/config", _setup_exchange_directory),
}
each_kind = pytest.mark.parametrize("kind", KINDS)


def _generated(run_dir: Path, filename: str, text: str, folder: str, files: dict[str, Path]) -> tuple[dict, dict]:
    """One experiment as Generate leaves it; residue 16N is excluded."""
    data = run_dir / "data" / folder
    data.mkdir(parents=True, exist_ok=True)
    (run_dir / "experiments").mkdir(exist_ok=True)
    head = re.sub(r"\[data\.profiles\].*", "", text, flags=re.S)
    head = re.sub(r'path\s*=\s*"[^"]*"', f'path = "{os.path.join("../data", folder)}"', head)
    lines, data_files = [], {}
    for residue, src in files.items():
        name = f"{residue}-HN.out" if folder else f"{residue}_{src.parent.name}.dat"
        shutil.copy2(src, data / name)
        data_files[f"{residue}:{folder}"] = str(data / name)
        lines.append(f'{"# " if residue == "16N" else ""}{residue} = "{name}"')
    toml = head + "[data.profiles]\n" + "\n".join(lines) + "\n"
    path = run_dir / "experiments" / filename
    path.write_text(toml, encoding="utf-8")
    return {"filename": filename, "path": str(path), "toml_content": toml}, data_files


def _make_source(db, project, kind: str, *, changes: dict | None = None) -> tuple[models.Analysis, Path]:
    folder, config_name, _, setup = KINDS[kind]
    run_dir = Path(project.local_directory_path) / folder / SOURCE
    residues = ("14N", "15N", "16N")
    made = []
    if kind != "CPMG":
        for label in ("28hz", "67hz"):
            made.append(_generated(
                run_dir, f"cest_{label}.toml", (CEST_INPUTS / "Experiments" / f"cest_15n_{label}.toml").read_text(),
                f"600MHz_{label}", {r: CEST_INPUTS / "data" / label / f"{r}-HN.out" for r in residues},
            ))
    if kind != "15N-CEST":
        made.append(_generated(
            run_dir, "cpmg_500MHz.toml", (CPMG_INPUTS / "Experiments" / "500mhz.toml").read_text(),
            "" if kind == "CPMG" else "cpmg_500MHz",
            {r: CPMG_INPUTS / "Data" / "500MHz" / f"{r}-HN.out" for r in residues},
        ))
    experiments = [exp for exp, _ in made]
    config = {
        "parameter_toml": OLD_PARAMETERS,
        "parameter_config": {
            "globals": {"pb": {"value": 0.05, "source": {"kind": "manual"}}},
            "residues": {},
            "excludedResidues": ["16N"],
        },
        "method_toml": METHOD,
        "model": "2st",
        "last_run_hash": "of the source",
        "last_run_timestamp": "yesterday",
        "generatedExperiments": experiments,
    }
    if kind == "CPMG":
        config["experiments"] = experiments
    else:
        config["experiments_dir"] = str(run_dir / "experiments")
        config["data_dir"] = str(run_dir / "data")
        config["data_files"] = {k: v for _, files in made for k, v in files.items()}
    config.update(changes or {})
    (run_dir / config_name).write_text(json.dumps(config), encoding="utf-8")

    setup(str(run_dir), config)
    (run_dir / "Output" / "run_info").mkdir(parents=True)
    (run_dir / "Output" / "run_info" / "restart.toml").write_text(RESTART, encoding="utf-8")

    analysis = models.Analysis(
        analysis_uuid=SOURCE, name="Source", analysis_type=kind, project_id=project.id, status="COMPLETED",
        results_path=str(run_dir / "results.json"), use_height=True,
        parameters=json.dumps({
            "config_path": str(run_dir / config_name), "data_dir": str(run_dir / "data"),
            "task_id": "old-task", "queued_at": "2026-12-01T00:00:00+00:00", "workers": 4,
        }),
    )
    spectrum = models.Spectrum(name="s1", file_path="s1.ft2", project_id=project.id)
    analysis.spectra = [spectrum]
    db.add(analysis)
    db.commit()
    return analysis, run_dir


def _url(project, uuid: str, tail: str) -> str:
    return f"/api/projects/{project.project_uuid}/analysis/{uuid}/{tail}"


def _continue(project, headers):
    return client.post(_url(project, SOURCE, "continue"), headers=headers)


def _saved_config(project, uuid: str, kind: str, headers) -> dict:
    """What the page of the analysis loads."""
    res = client.get(_url(project, uuid, KINDS[kind][2]), headers=headers)
    assert res.status_code == 200, res.text
    return res.json() if kind == "EXCHANGE" else res.json()["config"]


def _files_naming(run_dir: Path, text: str) -> list[str]:
    return [str(f) for f in run_dir.rglob("*") if f.is_file() and text in f.read_text(encoding="utf-8")]


@each_kind
def test_continued_analysis_passes_the_pre_run_check(db_session, test_project, auth_headers, kind):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, kind)
    res = _continue(test_project, auth_headers)
    assert res.status_code == 200, res.text
    new = res.json()
    assert (new["name"], new["status"]) == ("Source (continued)", "NOT_STARTED")
    shutil.rmtree(source_dir)

    config = _saved_config(test_project, new["analysis_uuid"], kind, auth_headers)
    for tail in ("chemex/validate", "methods/validate"):  # when Run is pressed; behind the disabled button
        checked = client.post(
            _url(test_project, new["analysis_uuid"], tail),
            json={"model": "2st", "parameter_toml": config["parameter_toml"], "method_toml": config["method_toml"]},
            headers=auth_headers,
        ).json()
        assert checked["errors"] == [] and checked["valid"] is True, checked


@each_kind
def test_no_path_leads_to_the_source_run(db_session, test_project, auth_headers, kind):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, kind)
    uuid = _continue(test_project, auth_headers).json()["analysis_uuid"]
    shutil.rmtree(source_dir)
    run_dir = source_dir.parent / uuid

    assert not [p for p in run_dir.rglob("*") if p.is_symlink()]
    config = _saved_config(test_project, uuid, kind, auth_headers)
    assert config["parameter_config"].pop("inheritedFrom")["sourceRunId"] == SOURCE  # a name, not a path
    assert SOURCE not in json.dumps(config)
    for entry in config["generatedExperiments"]:
        assert Path(entry["path"]).parent == run_dir / "experiments" and Path(entry["path"]).is_file()
    for path in config.get("data_files", {}).values():
        assert Path(path).is_relative_to(run_dir / "data") and Path(path).is_file()

    row = db_session.query(models.Analysis).filter_by(analysis_uuid=uuid).one()
    assert json.loads(row.parameters) == {
        "config_path": str(run_dir / KINDS[kind][1]), "data_dir": str(run_dir / "data"), "workers": 4,
    }
    assert row.use_height and [s.name for s in row.spectra] == ["s1"]
    assert row.results_path is None


@each_kind
def test_run_starts_from_the_restart_parameters(db_session, test_project, auth_headers, kind):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, kind)
    uuid = _continue(test_project, auth_headers).json()["analysis_uuid"]
    shutil.rmtree(source_dir)
    run_dir = source_dir.parent / uuid
    parameters = run_dir / "Parameters" / "parameters.toml"
    assert parameters.read_text(encoding="utf-8") == RESTART

    config = _saved_config(test_project, uuid, kind, auth_headers)
    assert not config.get("last_run_hash") and not config.get("last_run_timestamp")
    # A run writes its input files from the config.
    dirs = KINDS[kind][3](str(run_dir), config)
    assert tomllib.loads(parameters.read_text(encoding="utf-8")) == tomllib.loads(RESTART)
    for path in Path(dirs["experiments_dir"]).glob("*.toml"):
        experiment = tomllib.loads(path.read_text(encoding="utf-8"))
        assert set(experiment["data"]["profiles"]) == {"14N", "15N"}  # 16N is still excluded
        for name in experiment["data"]["profiles"].values():
            assert (path.parent / experiment["data"]["path"] / name).is_file()
    assert _files_naming(run_dir / "Data", SOURCE) == []

    # The page shows parameter_config, and writes the parameter file from it.
    shown = config["parameter_config"]
    imported = {"kind": "imported"}
    assert shown["globals"]["pb"] == {"value": 0.0035616643046219023, "lower": 0.0, "upper": 1.0, "source": imported}
    assert shown["residues"]["14N"]["dw_ab"] == {"value": 3.25, "lower": -100.0, "source": imported}
    assert shown["residues"]["14N"]["r2_a, b0->600.3mhz"]["value"] == 11.5
    assert shown["excludedResidues"] == ["16N"]


def test_paths_of_another_mount_are_moved(db_session, test_project, auth_headers):  # noqa: F811
    """A config written on the host, or before the project was moved, names the same folder differently."""
    elsewhere = f"/data/projects/old/cest_fitting/{SOURCE}"
    toml = f"[experiment]\nname = \"cest_15n\"\n[data]\npath = '{elsewhere}/data/600MHz_28hz'\n[data.profiles]\n"
    _, source_dir = _make_source(db_session, test_project, "15N-CEST")
    config_path = source_dir / "config.json"
    config = json.loads(config_path.read_text())
    config["data_files"] = {"14N": f"{elsewhere}/data/600MHz_28hz/14N-HN.out"}
    config["generatedExperiments"][0]["toml_content"] = toml
    config_path.write_text(json.dumps(config))
    (source_dir / "experiments" / "cest_28hz.toml").write_text(toml)

    uuid = _continue(test_project, auth_headers).json()["analysis_uuid"]
    run_dir = source_dir.parent / uuid
    moved = json.loads((run_dir / "config.json").read_text())
    assert moved["data_files"] == {"14N": str(run_dir / "data" / "600MHz_28hz" / "14N-HN.out")}
    for text in (moved["generatedExperiments"][0]["toml_content"], (run_dir / "experiments" / "cest_28hz.toml").read_text()):
        assert tomllib.loads(text)["data"]["path"] == "../data/600MHz_28hz"


def test_dangling_data_links_are_left_out(db_session, test_project, auth_headers):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, "15N-CEST")
    (source_dir / "Data" / "99N-HN.out").symlink_to("../data/gone/99N-HN.out")
    res = _continue(test_project, auth_headers)
    assert res.status_code == 200, res.text
    assert not (source_dir.parent / res.json()["analysis_uuid"] / "Data" / "99N-HN.out").is_symlink()


def _assert_nothing_was_made(db, source_dir: Path) -> None:
    assert [a.analysis_uuid for a in db.query(models.Analysis)] == [SOURCE]
    assert [d.name for d in source_dir.parent.iterdir()] == [SOURCE]


def test_damaged_config_is_reported(db_session, test_project, auth_headers):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, "15N-CEST")
    (source_dir / "config.json").write_text("{", encoding="utf-8")
    res = _continue(test_project, auth_headers)
    assert res.status_code == 409 and "damaged" in res.json()["detail"]
    _assert_nothing_was_made(db_session, source_dir)


@pytest.mark.parametrize("step", ["copy_beneath", "write_config_file"])
def test_failed_copy_is_reported_and_leaves_nothing(
    db_session, test_project, auth_headers, monkeypatch, step  # noqa: F811
):
    _, source_dir = _make_source(db_session, test_project, "CPMG")

    def full_disk(*_args, **_kwargs):
        raise OSError(28, "No space left on device", str(source_dir))

    monkeypatch.setattr(service, step, full_disk)
    res = _continue(test_project, auth_headers)
    assert res.status_code == 500 and "could not be copied" in res.json()["detail"]
    assert str(source_dir) not in res.text
    _assert_nothing_was_made(db_session, source_dir)


def test_link_out_of_the_project_is_refused(db_session, test_project, auth_headers, tmp_path):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, "EXCHANGE")
    secret = tmp_path / "secret.out"
    secret.write_text("secret")
    (source_dir / "data" / "secret.out").symlink_to(secret)
    assert _continue(test_project, auth_headers).status_code == 403
    _assert_nothing_was_made(db_session, source_dir)


@pytest.mark.parametrize("root,status", [("alice_ws", 200), ("alice_archive", 403)])
@each_kind
def test_multi_user_mode_needs_write_access(multi_user_env, kind, root, status):  # noqa: F811
    db, headers = multi_user_env["db"], multi_user_env["headers"](multi_user_env["alice"])
    project = models.Project(
        name="p", project_uuid="continue-mu", user_id=multi_user_env["alice"].id,
        local_directory_path=str(multi_user_env["layout"][root] / "p"),
    )
    db.add(project)
    db.commit()
    _, source_dir = _make_source(db, project, kind)
    res = _continue(project, headers)
    assert res.status_code == status, res.text
    if status == 403:
        _assert_nothing_was_made(db, source_dir)
        return
    config = _saved_config(project, res.json()["analysis_uuid"], kind, headers)
    assert SOURCE not in json.dumps(config.get("data_files", {}))
    assert len(config.get("data_files", {})) == {"15N-CEST": 6, "CPMG": 0, "EXCHANGE": 9}[kind]


def test_run_without_restart_file_cannot_be_continued(db_session, test_project, auth_headers):  # noqa: F811
    _, source_dir = _make_source(db_session, test_project, "CPMG")
    (source_dir / "Output" / "run_info" / "restart.toml").unlink()
    res = _continue(test_project, auth_headers)
    assert res.status_code == 400 and "restart.toml" in res.json()["detail"]
    _assert_nothing_was_made(db_session, source_dir)
