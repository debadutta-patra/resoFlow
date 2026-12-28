"""Methods-page run overview cached in the results bundle (Phase B).

Uses two real ChemEx 2026.9.2 trees: cest_step_grid (interior grid minimum, MCMC with a
tentative burn) and cest_grid_edge (minimum on the lower PB and upper KEX_AB grid edges).
"""

from __future__ import annotations

import shutil
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import database, models, security
from app.main import app
from app.services.results_bundle import store
from app.services.results_bundle.ingest import ingest_results
from app.services.results_bundle.run_overview import _selects, edge_position

TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"


def _ingest(tmp_path: Path, tree: str) -> Path:
    run_dir = tmp_path / tree
    shutil.copytree(TREES / tree, run_dir / "Output")
    ingest_results(run_dir, analysis_uuid=tree, analysis_type="15N-CEST")
    return run_dir


def _step(ov: dict, name: str) -> dict:
    return next(s for s in ov["steps"] if s["name"] == name)


def test_edge_position():
    assert edge_position(0.01, [0.01, 0.0316, 0.1]) == "low"
    assert edge_position(200.0, [20.0, 63.2, 200.0]) == "high"
    assert edge_position(63.2, [20.0, 63.2, 200.0]) is None
    assert edge_position(None, [1.0, 2.0]) is None
    assert edge_position(1.0, [1.0]) is None


def test_grid_edge_detection_from_fixture(tmp_path: Path):
    ov = store.get_run_overview(_ingest(tmp_path, "cest_grid_edge"))
    assert ov is not None and ov["step_order"] == ["STEP1", "STEP2", "STEP3"]
    grid = _step(ov, "STEP1")["grid"]
    axes = {a["param"]: a for a in grid["axes"]}
    # Scale comes from the method snapshot (ChemEx's own output does not record it).
    assert axes["PB"]["fn"] == "log" and axes["KEX_AB"]["fn"] == "log"
    assert axes["PB"]["count"] == 3 and axes["PB"]["low"] == pytest.approx(0.01) and axes["PB"]["high"] == pytest.approx(0.1)
    assert axes["PB"]["best"] == pytest.approx(0.01) and axes["PB"]["edge"] == "low"
    assert axes["KEX_AB"]["best"] == pytest.approx(200.0) and axes["KEX_AB"]["edge"] == "high"
    assert grid["pairs"] == [["PB", "KEX_AB"]]
    assert _step(ov, "STEP2")["grid"] is None


def test_interior_minimum_has_no_edge(tmp_path: Path):
    ov = store.get_run_overview(_ingest(tmp_path, "cest_step_grid"))
    axes = {a["param"]: a for a in _step(ov, "STEP1")["grid"]["axes"]}
    assert axes["PB"]["edge"] is None and axes["KEX_AB"]["edge"] is None
    assert axes["PB"]["fn"] == "lin"


def test_committed_values_and_correlations(tmp_path: Path):
    ov = store.get_run_overview(_ingest(tmp_path, "cest_grid_edge"))
    s2 = _step(ov, "STEP2")
    assert s2["status"] == "complete" and s2["redchi"] == pytest.approx(0.907739, rel=1e-4)
    pb = s2["values"]["PB"]
    assert pb["scope"] == "global" and pb["roles"] == ["fit"]
    assert pb["copies"][0]["value"] == pytest.approx(0.0161252, rel=1e-4)
    assert pb["copies"][0]["stderr"] == pytest.approx(0.000568412, rel=1e-3)
    dw = s2["values"]["DW_AB"]
    assert dw["scope"] == "residue" and sorted(c["residue"] for c in dw["copies"]) == ["13N", "26N", "28N"]
    assert set(s2["residue_redchi"]) == {"13N", "26N", "28N"}
    # Covariance correlations (|ρ| ≥ 0.5) are read from ChemEx's evidence.
    cov = [c for c in s2["correlations"] if c["method"] == "Covariance"]
    assert len(cov) == 1
    assert {cov[0]["a"], cov[0]["b"]} == {"__PB", "__KEX_AB"} and cov[0]["rho"] == pytest.approx(-0.9498, abs=1e-3)


def test_mcmc_tentative_burn_and_withheld_ess(tmp_path: Path):
    ov = store.get_run_overview(_ingest(tmp_path, "cest_step_grid"))
    mcmc = _step(ov, "STEP2")["mcmc"]
    assert mcmc["tentative_burn"] is True
    assert mcmc["tau_max"] == pytest.approx(5.2254, rel=1e-4) and mcmc["tau_tentative"] is True
    assert mcmc["ess_withheld"] is True and mcmc["ess_min"] is None
    assert any("tentative" in w for w in mcmc["warnings"])


def test_grid_surface_both_orders(tmp_path: Path):
    run_dir = _ingest(tmp_path, "cest_grid_edge")
    s = store.get_grid_surface(run_dir, "STEP1", "PB", "KEX_AB")
    assert s["x_param"] == "PB" and len(s["x"]) == 3 and len(s["y"]) == 3
    assert s["min_point"]["x"] == pytest.approx(0.01) and s["min_point"]["y"] == pytest.approx(200.0)
    t = store.get_grid_surface(run_dir, "STEP1", "KEX_AB", "PB")
    assert t["x_param"] == "KEX_AB" and t["x"] == s["y"] and t["min_point"]["x"] == pytest.approx(200.0)
    assert t["z_chisqr"][0][1] == s["z_chisqr"][1][0]
    assert store.get_grid_surface(run_dir, "STEP2", "PB", "KEX_AB") is None


def test_only_step_of_a_run_has_its_name_from_the_method(tmp_path: Path):
    """ChemEx makes no folder for the only step of a method; the page looks it up by its name."""
    run_dir = _ingest(tmp_path, "grid_only_step")
    ov = store.get_run_overview(run_dir)
    assert ov["step_order"] == ["STEP1"] and [s["name"] for s in ov["steps"]] == ["STEP1"]
    step = _step(ov, "STEP1")
    assert step["status"] == "complete" and step["redchi"] == pytest.approx(2.46581)
    assert step["values"]["DW_AB"]["roles"] == ["fit"]
    axes = {a["param"]: a for a in step["grid"]["axes"]}
    assert (axes["KEX_AB"]["fn"], axes["KEX_AB"]["edge"]) == ("lin", "high")
    assert (axes["PB"]["fn"], axes["PB"]["edge"]) == ("log", None)
    assert store.get_grid_surface(run_dir, "STEP1", "PB", "KEX_AB")["min_point"]["y"] == 300
    # The results page still has the step under the name of the parser.
    assert store.get_summary(run_dir)["step_order"] == [""]


def test_only_step_keeps_the_spelling_of_the_method_and_its_statistics(tmp_path: Path):
    run_dir = tmp_path / "run"
    shutil.copytree(TREES / "cest_step_grid" / "STEP2", run_dir / "Output")
    methods = run_dir / "Output" / "run_info" / "inputs" / "methods"
    methods.mkdir(parents=True)
    (methods / "method.toml").write_text('FORMAT_VERSION = 2\n\n["Global fit"]\nSTATISTICS = { MCMC = 100 }\n', encoding="utf-8")
    ingest_results(run_dir, analysis_uuid="only", analysis_type="15N-CEST")
    ov = store.get_run_overview(run_dir)
    assert ov["step_order"] == ["Global fit"]
    assert _step(ov, "Global fit")["mcmc"]["tentative_burn"] is True


@pytest.mark.parametrize("method", [None, "FORMAT_VERSION = 2\n[STEP1\n"])
def test_only_step_has_no_name_without_a_readable_method(tmp_path: Path, method):
    run_dir = tmp_path / "run"
    shutil.copytree(TREES / "grid_only_step", run_dir / "Output")
    path = run_dir / "Output" / "run_info" / "inputs" / "methods" / "method.toml"
    path.unlink()
    if method:
        path.write_text(method, encoding="utf-8")
    ingest_results(run_dir, analysis_uuid="only", analysis_type="15N-CEST")
    ov = store.get_run_overview(run_dir)
    assert ov["step_order"] == [""] and ov["steps"][0]["grid"]["pairs"] == [["KEX_AB", "PB"]]


@pytest.fixture()
def api(tmp_path: Path):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    models.Base.metadata.create_all(bind=engine)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def override_get_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[database.get_db] = override_get_db
    db = Session()
    user = models.User(email="ov@test.com", hashed_password=security.get_password_hash("pw123456"), is_active=True)
    db.add(user)
    db.commit()
    proj_dir = tmp_path / "proj"
    project = models.Project(name="P", local_directory_path=str(proj_dir), user_id=user.id)
    db.add(project)
    db.commit()
    analyses = {}
    for status in ("COMPLETED", "RUNNING"):
        a = models.Analysis(name=status, analysis_type="15N-CEST", project_id=project.id, status=status)
        db.add(a)
        db.commit()
        shutil.copytree(TREES / "cest_grid_edge", proj_dir / "cest_fitting" / a.analysis_uuid / "Output")
        analyses[status] = a.analysis_uuid
    headers = {"Authorization": f"Bearer {security.create_access_token({'sub': user.email})}"}
    yield TestClient(app), project.project_uuid, analyses, headers, proj_dir
    db.close()
    app.dependency_overrides.clear()


def test_endpoint_builds_once_then_serves_from_bundle(api):
    client, puuid, analyses, headers, _ = api
    base = f"/api/projects/{puuid}/analysis/{analyses['COMPLETED']}/chemex"
    r = client.get(f"{base}/run-overview", headers=headers)
    assert r.status_code == 200 and r.json()["available"] is True
    assert r.json()["overview"]["steps"][0]["grid"]["axes"][0]["edge"] in ("low", "high")
    # Second visit: no ChemEx output parsing at all.
    with patch("app.services.results_bundle.ingest.parse_output_tree", side_effect=RuntimeError("re-parsed!")):
        r2 = client.get(f"{base}/run-overview", headers=headers)
        assert r2.status_code == 200 and r2.json()["available"] is True
        s = client.get(f"{base}/steps/STEP1/grid-surface", params={"x": "KEX_AB", "y": "PB"}, headers=headers)
        assert s.status_code == 200 and s.json()["x_param"] == "KEX_AB"
        assert client.get(f"{base}/steps/STEP2/grid-surface", params={"x": "PB", "y": "KEX_AB"}, headers=headers).status_code == 404


def test_endpoints_know_the_only_step_by_its_name(api):
    client, puuid, analyses, headers, proj_dir = api
    run_dir = proj_dir / "cest_fitting" / analyses["COMPLETED"]
    shutil.rmtree(run_dir / "Output")
    shutil.copytree(TREES / "grid_only_step", run_dir / "Output")
    base = f"/api/projects/{puuid}/analysis/{analyses['COMPLETED']}"
    overview = client.get(f"{base}/chemex/run-overview", headers=headers).json()["overview"]
    assert overview["step_order"] == ["STEP1"]
    pair = {"x": "KEX_AB", "y": "PB"}
    s = client.get(f"{base}/chemex/steps/STEP1/grid-surface", params=pair, headers=headers)
    assert s.status_code == 200 and s.json()["min_point"]["x"] == 300
    assert client.get(f"{base}/steps/STEP1/grid/2d", params=pair, headers=headers).status_code == 200


def test_endpoint_hides_results_while_running(api):
    client, puuid, analyses, headers, _ = api
    r = client.get(f"/api/projects/{puuid}/analysis/{analyses['RUNNING']}/chemex/run-overview", headers=headers)
    assert r.status_code == 200 and r.json() == {"available": False, "completed_at": None, "overview": None}


def test_conditions_of_a_global_are_its_qualifier(tmp_path: Path):
    """The page looks values up by the name alone, with or without a temperature in the experiments."""
    run_dir = tmp_path / "run"
    shutil.copytree(TREES / "cest_grid_edge", run_dir / "Output")
    path = run_dir / "Output" / "STEP2" / "Parameters" / "fitted.toml"
    text = path.read_text(encoding="utf-8")
    line = next(li for li in text.splitlines() if li.startswith("PB "))
    rest = line.split("=", 1)[1]
    path.write_text(text.replace(line, f'"PB, T->25.0C" ={rest}\n"PB, T->35.0C" ={rest}'), encoding="utf-8")
    ingest_results(run_dir, analysis_uuid="conditions", analysis_type="15N-CEST")

    pb = _step(store.get_run_overview(run_dir), "STEP2")["values"]["PB"]
    assert pb["scope"] == "global"
    assert [(c["residue"], c["qualifier"]) for c in pb["copies"]] == [("", "T->25.0C"), ("", "T->35.0C")]


def test_grid_axes_have_the_conditions_as_qualifier(tmp_path: Path):
    grid = _step(store.get_run_overview(_ingest(tmp_path, "grid_one_condition")), "STEP1")["grid"]
    sample = "T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M"
    assert {(a["param"], a["qualifier"]): (a["fn"], a["edge"]) for a in grid["axes"]} == {
        ("KEX_AB", sample): ("lin", "high"),
        ("PB", sample): ("log", None),
        ("DW_AB", "NUC->14N, T->25.0C"): ("lin", "high"),
    }


def test_grid_axes_at_two_temperatures_are_kept_apart(tmp_path: Path):
    run_dir = _ingest(tmp_path, "grid_two_temperatures")
    grid = _step(store.get_run_overview(run_dir), "STEP1")["grid"]
    # The method scans [KEX_AB] linearly and overrides it with a log axis at 25 °C.
    assert [(a["param"], a["qualifier"], a["fn"], a["low"], a["high"]) for a in grid["axes"]] == [
        ("KEX_AB", "T->25.0C", "log", pytest.approx(100), pytest.approx(400)),
        ("KEX_AB", "T->35.0C", "lin", 200, 600),
        ("PB", "T->25.0C", "log", pytest.approx(0.002), pytest.approx(0.006)),
        ("PB", "T->35.0C", "log", pytest.approx(0.002), pytest.approx(0.006)),
    ]
    names = {"KEX_AB, T->25.0C", "KEX_AB, T->35.0C", "PB, T->25.0C", "PB, T->35.0C"}
    assert set(grid["best"]) == set(grid["profiles_1d"]) == names
    assert grid["best"]["KEX_AB, T->25.0C"] == pytest.approx(400) and grid["best"]["KEX_AB, T->35.0C"] == 600
    for x, y in grid["pairs"]:
        assert store.get_grid_surface(run_dir, "STEP1", x, y)["x_param"] == x


@pytest.mark.parametrize(
    ("selector", "qualifier", "expected"),
    [
        ("", "NUC->14N, T->25.0C", True),
        ("T->25C", "T->25.0C", True),
        ("t->25.04", "T->25.0C, B0->600.3MHZ", True),
        ("T->25C", "T->35.0C", False),
        ("T->25C", "", False),
        ("B0->600.26MHz", "T->25.0C, B0->600.3MHZ", True),
        ("[P]->0.001M", "T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M", True),
        ("[L]->0.001M", "T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M", False),
        ("D2O->0.1", "D2O->0.1000", True),
        ("NUC->14N, T->25C", "NUC->G14N-HN, T->25.0C", True),
        ("NUC->G14", "NUC->G14N-HN", True),
        ("NUC->15N", "NUC->14N", False),
        ("NUC->L3CD1-HD1", "NUC->L3CD2-HD2", False),
        ("NUC->N", "NUC->14N", True),
    ],
)
def test_a_method_axis_selects_as_in_chemex(selector: str, qualifier: str, expected: bool):
    assert _selects(selector, qualifier) is expected


def test_results_page_shows_the_grid_of_each_temperature(api):
    client, puuid, analyses, headers, proj_dir = api
    run_dir = proj_dir / "cest_fitting" / analyses["COMPLETED"]
    shutil.rmtree(run_dir / "Output")
    shutil.copytree(TREES / "grid_two_temperatures", run_dir / "Output")
    base = f"/api/projects/{puuid}/analysis/{analyses['COMPLETED']}/steps/STEP1/grid"

    cold, warm = ("KEX_AB, T->25.0C", "PB, T->25.0C"), ("KEX_AB, T->35.0C", "PB, T->35.0C")
    meta = client.get(base, headers=headers).json()
    assert set(meta["parameters"]) == set(meta["min_point"]["coordinates"]) == {*cold, *warm}
    assert meta["pairs"] == [list(cold), list(warm)]
    # The step fits nothing but the grid, so the fitted values are those of the minimum.
    assert meta["fitted_point"] == pytest.approx(meta["min_point"]["coordinates"], rel=1e-4)

    profiles = client.get(f"{base}/1d", headers=headers).json()["profiles"]
    assert {p["parameter"] for p in profiles} == {*cold, *warm}
    surface = client.get(f"{base}/2d", params={"x": warm[0], "y": warm[1]}, headers=headers).json()
    assert (surface["x_param"], surface["y_param"]) == warm
    assert client.get(f"{base}/2d", params={"x": cold[0], "y": warm[1]}, headers=headers).status_code == 404


def test_results_page_finds_the_fitted_value_of_a_residue_axis(api):
    client, puuid, analyses, headers, proj_dir = api
    run_dir = proj_dir / "cest_fitting" / analyses["COMPLETED"]
    shutil.rmtree(run_dir / "Output")
    shutil.copytree(TREES / "grid_one_condition", run_dir / "Output")
    base = f"/api/projects/{puuid}/analysis/{analyses['COMPLETED']}/steps/STEP1/grid"
    assert client.get(base, headers=headers).json()["fitted_point"]["DW_AB, NUC->14N, T->25.0C"] == pytest.approx(8.0)
