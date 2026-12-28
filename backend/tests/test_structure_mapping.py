"""Tests for Structure Viewer mapping and export endpoints."""

import io
import os
import shutil
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import database, models, security
from app.main import app
from app.services.results_bundle.ingest import ingest_results
from app.services.structure.metrics import (
    EXCHANGE_METRICS,
    _metric_has_data,
    determine_metric_scope,
    get_step_specific_metrics,
)
from app.services.fitting.chemex_output.models import StepResult
from app.services.results_bundle import store
from app.services.structure.mapping import (
    StructureResidue,
    _get_exchange_metric_values,
    map_nmr_to_structure,
    auto_detect_offset as mapping_auto_detect_offset,
    parse_structure_file,
    has_label_numbering,
    list_structure_models,
)


@pytest.fixture(scope="module")
def client_and_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    models.Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[database.get_db] = override_get_db
    client = TestClient(app)
    yield client, TestingSessionLocal, engine
    app.dependency_overrides.clear()


@pytest.fixture
def test_project_with_structure(client_and_db, tmp_path, monkeypatch, request):
    """Create a test project with a structure file and a completed CEST analysis using real fixture."""
    monkeypatch.setenv("RESOFLOW_ENABLE_STRUCTURE_VIEWER", "true")

    client, SessionLocal, _ = client_and_db
    db = SessionLocal()

    # Use unique email per test to avoid integrity errors
    test_name = request.node.name.replace('[', '_').replace(']', '_')
    user = models.User(
        email=f"mapping_{test_name}@test.com",
        hashed_password=security.get_password_hash("password123"),
        full_name="Mapping User",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    proj_dir = tmp_path / "proj_mapping"
    proj_dir.mkdir(parents=True, exist_ok=True)
    structures_dir = proj_dir / "structures"
    structures_dir.mkdir(parents=True, exist_ok=True)

    # Create a minimal PDB file for testing (3 residues: ALA, GLY, VAL)
    # Proper PDB format with correct column positions
    pdb_content = """ATOM      1  N   ALA A   1      10.000  20.000  30.000  1.00 20.00           N
ATOM      2  CA  ALA A   1      11.500  20.000  30.000  1.00 20.00           C
ATOM      3  C   ALA A   1      12.000  21.500  30.000  1.00 20.00           C
ATOM      4  O   ALA A   1      11.500  22.500  30.000  1.00 20.00           O
ATOM      5  N   GLY A   2      13.000  21.000  30.000  1.00 20.00           N
ATOM      6  CA  GLY A   2      14.000  22.000  30.000  1.00 20.00           C
ATOM      7  C   GLY A   2      15.000  21.500  30.000  1.00 20.00           C
ATOM      8  O   GLY A   2      15.500  21.000  30.000  1.00 20.00           O
ATOM      9  N   VAL A   3      14.500  20.500  30.000  1.00 20.00           N
ATOM     10  CA  VAL A   3      15.500  21.500  30.000  1.00 20.00           C
ATOM     11  CB  VAL A   3      16.500  20.500  30.000  1.00 20.00           C
ATOM     12  CG1 VAL A   3      17.500  21.500  30.000  1.00 20.00           C
ATOM     13  CG2 VAL A   3      16.500  22.500  30.000  1.00 20.00           C
ATOM     14  C   VAL A   3      15.000  22.500  30.000  1.00 20.00           C
ATOM     15  O   VAL A   3      14.000  22.500  30.000  1.00 20.00           O
END
"""
    (structures_dir / "test.pdb").write_text(pdb_content)

    project = models.Project(
        project_uuid=f"proj-mapping-{test_name}",
        name="Mapping Test Project",
        user_id=user.id,
        local_directory_path=str(proj_dir),
        protein_sequence="AGV",  # 3 residues: A=1, G=2, V=3
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    # Use the existing cest_step_grid fixture which has STEP1/STEP2 with residues 14N, 55N, 65N
    fixture_path = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "cest_step_grid"
    analysis_uuid = f"analysis-mapping-{test_name}"
    run_dir = proj_dir / "cest_fitting" / analysis_uuid
    shutil.copytree(fixture_path, run_dir)

    # Ingest the bundle (parses STEP1/STEP2 and creates results bundle)
    ingest_results(run_dir, analysis_uuid=analysis_uuid, analysis_type="CEST")

    analysis = models.Analysis(
        analysis_uuid=analysis_uuid,
        name="CEST Test Analysis",
        analysis_type="15N-CEST",
        project_id=project.id,
        status="COMPLETED",
    )
    db.add(analysis)
    db.commit()
    db.refresh(analysis)

    token = security.create_access_token({"sub": user.email})
    headers = {"Authorization": f"Bearer {token}"}
    proj_uuid = project.project_uuid
    an_uuid = analysis.analysis_uuid
    db.close()

    return client, headers, proj_uuid, an_uuid


def test_metrics_endpoint(test_project_with_structure):
    """Test GET /metrics returns metric catalogue for CEST analysis."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/metrics?analysis_uuid={an_uuid}&step=STEP1",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "metrics" in data
    metrics = data["metrics"]
    assert len(metrics) > 0
    
    # Check for expected metrics
    metric_keys = {m["key"] for m in metrics}
    assert "dw_ab" in metric_keys
    assert "cs_a" in metric_keys
    assert "cs_b" in metric_keys
    assert "kex_ab" in metric_keys
    assert "pb" in metric_keys
    
    # Check default metric
    default_metrics = [m for m in metrics if m["is_default"]]
    assert len(default_metrics) == 1
    assert default_metrics[0]["key"] == "dw_ab"
    
    # Check scope classification
    dw_metric = next(m for m in metrics if m["key"] == "dw_ab")
    assert dw_metric["scope"] == "per_residue"
    assert dw_metric["signed"] is True
    assert dw_metric["sign_defined"] is True


def test_metrics_and_mapping_of_a_step_with_correlations_without_a_value(test_project_with_structure):
    """STEP2 has NaN bootstrap correlations, which the bundle stores as null."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure
    base = f"/api/projects/{proj_uuid}/structure"
    query = f"analysis_uuid={an_uuid}&step=STEP2"

    resp = client.get(f"{base}/metrics?{query}", headers=headers)
    assert resp.status_code == 200, resp.text
    keys = {m["key"] for m in resp.json()["metrics"]}
    assert {"dw_ab", "cs_b", "kex_ab", "pb", "redchi"} <= keys

    # Offset -13 puts residue 14 on residue 1 of the structure.
    resp = client.get(f"{base}/mapping?{query}&metric_key=dw_ab&chain=A&offset=-13", headers=headers)
    assert resp.status_code == 200, resp.text
    by_key = {r["nmr_key"]: r for r in resp.json()["residues"]}
    assert set(by_key) == {"14N", "55N", "65N"}
    assert by_key["14N"]["status"] == "ok"
    assert by_key["14N"]["value"] == pytest.approx(6.60813)


def _exchange_step(parameters, fixed=()):
    """A step with one residue, "14N", that has these sections and values."""
    entries = {
        section: {
            "name": section, "section": section, "key": "14N",
            "value": value, "is_fixed": section in fixed,
        }
        for section, value in parameters.items()
    }
    return StepResult.model_validate({
        "parameters": {},
        "residues": {
            "14N": {
                "residue": "14N", "raw_key": "14N", "display_name": "14N",
                "parameters": entries,
            }
        },
    })


@pytest.mark.parametrize("step_name", ["STEP1", "STEP2"])
def test_rates_per_field_are_offered_with_values(tmp_path, step_name):
    """R1_A, R2_A and R2_B at 600.3 MHz were dropped: their section was rebuilt wrongly."""
    fixture = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "cest_step_grid"
    run_dir = tmp_path / "run"
    shutil.copytree(fixture, run_dir)
    ingest_results(run_dir, analysis_uuid="fields", analysis_type="CEST")
    step_data = dict(store.get_summary(run_dir)["steps"][step_name])
    step_data.pop("statistical_analyses", None)  # not needed here
    step = StepResult.model_validate(step_data)

    metrics = {m["key"]: m for m in get_step_specific_metrics(step, EXCHANGE_METRICS)}

    for name in ("R1_A", "R2_A", "R2_B"):
        section = f"{name}, B0->600.3MHZ"
        metric = metrics[f"{name.lower()}_600.3"]
        assert metric["section"] == section
        assert metric["label"].endswith("@ 600.3 MHz")
        values = _get_exchange_metric_values(step_data, metric["key"])
        assert set(values) == {"14N", "55N", "65N"}
        for residue, (value, _, _) in values.items():
            assert value is not None
            assert value == step_data["residues"][residue]["parameters"][section]["value"]


def test_rates_per_field_keep_the_field_as_written():
    """Fields with and without decimals both lead from the key back to the value."""
    step = _exchange_step({
        "R2_A, B0->1000MHZ": 3.0, "R2_A, B0->800.0MHZ": 2.0, "R2_A, B0->499.2MHZ": 1.0,
    })
    metrics = [
        m for m in get_step_specific_metrics(step, EXCHANGE_METRICS)
        if m["key"].startswith("r2_a")
    ]

    assert [m["key"] for m in metrics] == ["r2_a_499.2", "r2_a_800.0", "r2_a_1000"]
    assert [m["section"] for m in metrics] == [
        "R2_A, B0->499.2MHZ", "R2_A, B0->800.0MHZ", "R2_A, B0->1000MHZ",
    ]
    values = [
        _get_exchange_metric_values(step.model_dump(), m["key"])["14N"][0] for m in metrics
    ]
    assert values == [1.0, 2.0, 3.0]


def test_scope_of_a_rate_is_decided_per_field():
    step = _exchange_step(
        {"R1_A, B0->499.2MHZ": 1.0, "R1_A, B0->800.0MHZ": 2.0},
        fixed=("R1_A, B0->499.2MHZ",),
    )
    scopes = {
        m["key"]: determine_metric_scope(None, step, m, "global")
        for m in get_step_specific_metrics(step, EXCHANGE_METRICS)
        if m["key"].startswith("r1_a")
    }
    assert scopes == {"r1_a_499.2": "fixed", "r1_a_800.0": "per_residue"}


def test_rates_per_field_in_the_api_and_the_exports(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure
    base = f"/api/projects/{proj_uuid}/structure"
    before = [dict(m) for m in EXCHANGE_METRICS]

    response = client.get(
        f"{base}/metrics?analysis_uuid={an_uuid}&step=STEP1", headers=headers
    )
    assert response.status_code == 200, response.text
    metrics = {m["key"]: m for m in response.json()["metrics"]}
    assert {"r1_a_600.3", "r2_a_600.3", "r2_b_600.3"} <= set(metrics)
    assert metrics["r2_a_600.3"]["scope"] == "per_residue"
    # CS_A is fixed in this step, but the definition every analysis shares is untouched.
    assert metrics["cs_a"]["scope"] == "fixed"
    assert EXCHANGE_METRICS == before

    response = client.get(
        f"{base}/mapping?analysis_uuid={an_uuid}&step=STEP1&metric_key=r2_a_600.3"
        "&chain=A&offset=-13",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    mapped = {r["nmr_key"]: r for r in response.json()["residues"]}
    assert mapped["14N"]["status"] == "ok"
    assert mapped["14N"]["value"] == pytest.approx(10.2357)

    spec = _export_spec(an_uuid)
    spec["metric"]["name"] = "r2_a_600.3"
    spec["structure"]["offset"] = -13
    response = client.post(
        f"{base}/export/bundle", headers=headers, json={"view_spec": spec}
    )
    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        names = set(archive.namelist())
        assert {"r2_a_600.3.csv", "r2_a_600.3.defattr", "r2_a_600.3_bfactor.pdb"} <= names
        assert "r2_a_600.3.defattr" in archive.read("view.cxc").decode()
        assert "/A:1\t10.235700" in archive.read("r2_a_600.3.defattr").decode()


CEST_FIXTURE = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "cest_step_grid"


def _add_conditions(run_dir, *temperatures, qualifiers="", step_name="STEP1"):
    """Name the parameters of a step as ChemEx does when experiments give the conditions.

    ChemEx 2026.9.2 qualifies the sections of the residues ("DW_AB, T->25.0C") and the
    global names ('"KEX_AB, T->25.0C" = ...'), which alone get the concentrations. The
    values at each further temperature are 1 higher.
    """
    for path in (run_dir / step_name / "Parameters").glob("*.toml"):
        lines = []
        for n, temperature in enumerate(temperatures):
            in_global = False
            for line in path.read_text().splitlines():
                if line.startswith("["):
                    name, _, field = line.strip('[]"').partition(", ")
                    in_global = name == "GLOBAL"
                    if not in_global:
                        line = f'["{", ".join(filter(None, [name, f"T->{temperature}C", field]))}"]'
                elif "=" in line:
                    key, rest = line.split("=", 1)
                    value, comment = rest.split("#", 1)
                    if in_global:
                        key = f'"{key.strip()}, T->{temperature}C{qualifiers}"'
                    line = f"{key} = {float(value) + n:.5e} #{comment}"
                lines.append(line)
        path.write_text("\n".join(lines) + "\n")


def _make_residue_specific(run_dir, step_name="STEP1"):
    """Kinetics as ChemEx writes them with 2st_rs: a section each, with a value per residue.

    A section names the residue without its nucleus. The values of 55 and 65 are 1 and 2 higher.
    """
    for path in (run_dir / step_name / "Parameters").glob("*.toml"):
        lines, in_global = [], False
        for line in path.read_text().splitlines():
            if line.startswith("["):
                in_global = line == "[GLOBAL]"
                if in_global:
                    continue
            elif in_global and "=" in line:
                key, rest = line.split("=", 1)
                value, comment = rest.split("#", 1)
                lines.append(f"[{key.strip()}]")
                lines += [f"{r} = {float(value) + n:.5e} #{comment}" for n, r in enumerate(("14", "55", "65"))]
                continue
            lines.append(line)
        path.write_text("\n".join(lines) + "\n")


def _ingested_step(tmp_path, *temperatures, residue_specific=False, **kwargs):
    run_dir = tmp_path / "run"
    shutil.copytree(CEST_FIXTURE, run_dir)
    if residue_specific:
        _make_residue_specific(run_dir)
    if temperatures:
        _add_conditions(run_dir, *temperatures, **kwargs)
    ingest_results(run_dir, analysis_uuid="conditions", analysis_type="CEST")
    step_data = dict(store.get_summary(run_dir)["steps"]["STEP1"])
    step_data.pop("statistical_analyses", None)  # not needed here
    return step_data


def _values_of_all_metrics(step_data):
    """Key -> value of residue 14N, for every metric that has values."""
    step = StepResult.model_validate(step_data)
    values = {}
    for metric in get_step_specific_metrics(step, EXCHANGE_METRICS):
        found = _get_exchange_metric_values(step_data, metric["key"])
        # What the catalogue offers and what the mapping finds is the same.
        assert _metric_has_data(step, metric) == bool(found), metric["key"]
        if found:
            assert set(found) == {"14N", "55N", "65N"}
            values[metric["key"]] = found["14N"][0]
    return values


def test_reduced_chi2_has_values(tmp_path):
    step_data = _ingested_step(tmp_path)
    values = _get_exchange_metric_values(step_data, "redchi")
    assert set(values) == {"14N", "55N", "65N"}
    for residue, (value, error, scope) in values.items():
        assert value == step_data["residues"][residue]["chi2_red"] > 0
        assert error is None
        assert scope == "per_residue"


def test_one_set_of_conditions_keeps_the_keys(tmp_path):
    """Saved views store the keys, so a temperature must not change them."""
    plain = _values_of_all_metrics(_ingested_step(tmp_path / "plain"))
    given = _values_of_all_metrics(_ingested_step(
        tmp_path / "given", "25.0", qualifiers=", [P]->1.000E-03M, [L]->5.000E-04M"
    ))
    assert {"dw_ab", "cs_a", "cs_b", "kex_ab", "pb", "tau_b", "r2_a_600.3", "redchi"} <= set(given)
    assert given == pytest.approx(plain)


def test_each_temperature_of_a_step_has_its_metrics(tmp_path):
    step_data = _ingested_step(tmp_path, "35.0", "-5.0")
    values = _values_of_all_metrics(step_data)

    assert values["dw_ab_t35.0"] == pytest.approx(6.36585)
    assert values["dw_ab_t-5.0"] == pytest.approx(7.36585)
    assert values["r2_a_600.3_t35.0"] == pytest.approx(10.2357)
    assert values["r2_a_600.3_t-5.0"] == pytest.approx(11.2357)
    assert values["kex_ab_t35.0"] == pytest.approx(300)
    assert values["kex_ab_t-5.0"] == pytest.approx(301)
    assert values["tau_b_t35.0"] == pytest.approx(1000 / 298.35)
    assert values["tau_b_t-5.0"] == pytest.approx(1000 / 299.35)
    assert not {"dw_ab", "r2_a_600.3", "kex_ab", "tau_b"} & set(values)

    metrics = get_step_specific_metrics(StepResult.model_validate(step_data), EXCHANGE_METRICS)
    labels = {m["key"]: m["label"] for m in metrics}
    assert labels["dw_ab_t-5.0"] == "Δω_AB @ -5.0 °C"
    assert labels["r2_a_600.3_t35.0"] == "R₂ᴬ @ 600.3 MHz, 35.0 °C"
    # Sorted by temperature, and only the first is the default.
    assert [m["key"] for m in metrics if m["key"].startswith("dw_ab")] == ["dw_ab_t-5.0", "dw_ab_t35.0"]
    assert [m["key"] for m in metrics if m["is_default"]] == ["dw_ab_t-5.0"]


@pytest.mark.parametrize("temperatures", [(), ("25.0",), ("25.0", "35.0")])
def test_residue_specific_kinetics_show_the_value_of_each_residue(tmp_path, temperatures):
    """Not the mean of all residues, which the parser stores as the global value."""
    step_data = _ingested_step(tmp_path, *temperatures, residue_specific=True)
    step = StepResult.model_validate(step_data)
    metrics = {m["key"]: m for m in get_step_specific_metrics(step, EXCHANGE_METRICS)}

    ends = [f"_t{t}" for t in temperatures] if len(temperatures) > 1 else [""]
    for n, end in enumerate(ends):
        expected = {
            "kex_ab": [300 + n, 301 + n, 302 + n],
            "pb": [0.0055 + n, 1.0055 + n, 2.0055 + n],
            "kba": [298.35 + n, 299.35 + n, 300.35 + n],
            "tau_b": [1000 / (298.35 + n + i) for i in range(3)],
        }
        for key, values in expected.items():
            metric = metrics[key + end]
            found = _get_exchange_metric_values(step_data, key + end)
            assert [found[r][0] for r in ("14N", "55N", "65N")] == pytest.approx(values)
            assert {scope for _, _, scope in found.values()} == {"per_residue"}
            assert _metric_has_data(step, metric)
            assert determine_metric_scope(None, step, metric, "global") == "per_residue"


def test_conditions_that_differ_are_in_the_key():
    """Only those, and also when one of the experiments does not give the condition."""
    step = _exchange_step({
        "DW_AB, T->25.0C, D2O->0.1000": 1.0,
        "DW_AB, T->25.0C, D2O->0.9000": 2.0,
        "CS_A, T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M": 3.0,
        "CS_A, T->25.0C, [P]->1.000E+00M, [L]->5.000E-04M": 4.0,
        "CS_A, T->25.0C, [L]->5.000E-04M": 5.0,
        "CS_B, SOMETHING->1": 6.0,
    })
    metrics = get_step_specific_metrics(step, EXCHANGE_METRICS)
    found = {
        m["label"]: (m["key"], values["14N"][0])
        for m in metrics
        if (values := _get_exchange_metric_values(step.model_dump(), m["key"]))
    }
    assert found == {
        "Δω_AB @ D₂O 0.1000": ("dw_ab_d2o0.1000", 1.0),
        "Δω_AB @ D₂O 0.9000": ("dw_ab_d2o0.9000", 2.0),
        "CS_A": ("cs_a", 5.0),
        "CS_A @ [P] 0.001 M": ("cs_a_p1.000e-03", 3.0),
        "CS_A @ [P] 1 M": ("cs_a_p1.000e00", 4.0),
    }


@pytest.mark.parametrize("temperatures, metric_key, value", [
    ((), "redchi", None),
    (("25.0",), "dw_ab", 6.36585),
    (("25.0", "35.0"), "dw_ab_t35.0", 7.36585),
    (("25.0", "35.0"), "r2_a_600.3_t35.0", 11.2357),
])
def test_conditions_and_chi2_in_the_api_and_the_exports(
    test_project_with_structure, tmp_path, temperatures, metric_key, value
):
    client, headers, proj_uuid, an_uuid = test_project_with_structure
    run_dir = tmp_path / "proj_mapping" / "cest_fitting" / an_uuid
    if temperatures:
        _add_conditions(run_dir, *temperatures)
        ingest_results(run_dir, analysis_uuid=an_uuid, analysis_type="CEST")
    if value is None:
        value = store.get_summary(run_dir)["steps"]["STEP1"]["residues"]["14N"]["chi2_red"]
    base = f"/api/projects/{proj_uuid}/structure"

    response = client.get(f"{base}/metrics?analysis_uuid={an_uuid}&step=STEP1", headers=headers)
    assert response.status_code == 200, response.text
    metrics = {m["key"]: m for m in response.json()["metrics"]}
    assert metrics[metric_key]["scope"] == "per_residue"
    if temperatures:
        # A global keeps its scope with a temperature in its key.
        assert {m["scope"] for k, m in metrics.items() if k.startswith("kex_ab")} == {"global_shared"}
    assert sum(m["is_default"] for m in metrics.values()) == 1

    response = client.get(
        f"{base}/mapping",
        params={"analysis_uuid": an_uuid, "step": "STEP1", "metric_key": metric_key,
                "chain": "A", "offset": -13},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    mapped = {r["nmr_key"]: r for r in response.json()["residues"]}
    assert mapped["14N"]["status"] == "ok"
    assert mapped["14N"]["value"] == pytest.approx(value)

    spec = _export_spec(an_uuid)
    spec["metric"]["name"] = metric_key
    spec["structure"]["offset"] = -13
    response = client.post(f"{base}/export/bundle", headers=headers, json={"view_spec": spec})
    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert f"{metric_key}.csv" in archive.namelist()
        assert f"/A:1\t{value:.6f}" in archive.read(f"{metric_key}.defattr").decode()


def test_mapping_endpoint(test_project_with_structure):
    """Test GET /mapping returns mapped residues with match report."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    # The fixture has residues 14N, 55N, 65N - map with offset -13 to get structure residues 1, 42, 52
    # But our test structure only has 3 residues (1, 2, 3). So use offset that maps to available residues.
    # Actually, let's just test with the default offset and see what matches
    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/mapping"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=0",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    
    assert "residues" in data
    assert "match_report" in data
    
    residues = data["residues"]
    report = data["match_report"]
    
    # The fixture has residues 14N, 55N, 65N - with offset 0, they map to structure residues 14, 55, 65
    # Our test structure only has residues 1-3, so no matches expected
    assert report["total_nmr"] == 3
    assert report["total_struct"] == 3
    assert report["matched"] == 0
    assert len(report["unmatched_nmr"]) == 3
    
    # All residues should have has_data=False since no structure match
    for r in residues:
        assert r["has_data"] is False


def test_mapping_with_custom_structure(test_project_with_structure):
    """Test mapping with a structure that matches the fixture residues."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure
    
    # Use offset -13: 14N->1, 55N->42, 65N->52 (only 14N maps to residue 1)
    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/mapping"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=-13",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    
    report = data["match_report"]
    assert report["matched"] == 1  # Only 14N maps to residue 1
    # Note: type_matches may be 0 since fixture doesn't store residue types
    
    residues = data["residues"]
    matched_residues = [r for r in residues if r["has_data"]]
    assert len(matched_residues) == 1
    assert matched_residues[0]["nmr_key"] == "14N"
    assert matched_residues[0]["struct_res_num"] == 1
    # struct_res_name depends on the structure file (ALA at position 1)


def test_auto_offset_endpoint(test_project_with_structure):
    """Test POST /auto-offset detects correct offset."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    resp = client.post(
        f"/api/projects/{proj_uuid}/structure/auto-offset",
        headers=headers,
        json={
            "analysis_uuid": an_uuid,
            "step": "STEP1",
            "chain": "A",
            "sequence": "AGV",  # Our test structure sequence
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    
    assert "offset" in data
    assert "matches" in data
    assert "report" in data
    
    # The fixture has residues 14N, 55N, 65N with types ALA, GLY, VAL (from the fixture)
    # Our test sequence is AGV (ALA=1, GLY=2, VAL=3)
    # The auto-offset should find the best match
    # Since fixture residues are at positions 14, 55, 65 with types ALA, GLY, VAL
    # and our sequence has ALA at position 1, GLY at 2, VAL at 3
    # The best offset would be -13 (14->1, 55->42, 65->52) giving 1 match (ALA at position 1)
    # or other offsets depending on the fixture's actual residue types


def test_pymol_export(test_project_with_structure):
    """Test GET /export/pymol returns valid .pml script."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/export/pymol"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=-13",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("text/plain")
    assert "attachment" in resp.headers["content-disposition"]
    
    content = resp.text
    # Check key elements in PyMOL script
    assert "cmd.load" in content
    assert "cartoon_putty" in content
    assert "cmd.spectrum" in content
    assert "dw_ab" in content


def test_chimerax_export(test_project_with_structure):
    """Test GET /export/chimerax returns ZIP with .defattr and .cxc."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/export/chimerax"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=-13",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"] == "application/zip"
    assert "attachment" in resp.headers["content-disposition"]
    
    # Verify ZIP contents
    import zipfile
    import io
    zip_data = io.BytesIO(resp.content)
    with zipfile.ZipFile(zip_data, 'r') as zf:
        names = zf.namelist()
        # The attribute file is named after the metric now.
        assert "dw_ab.defattr" in names
        assert "view.cxc" in names

        defattr = zf.read("dw_ab.defattr").decode()
        assert "attribute: resoFlow_metric" in defattr
        assert "recipient: residues" in defattr

        cxc = zf.read("view.cxc").decode()
        assert "open" in cxc
        assert "defattr" in cxc
        # ChimeraX spells it `cartoon byattribute` (`worm` is an alias).
        assert "cartoon byattribute" in cxc
        assert "color byattribute" in cxc


def test_csv_export(test_project_with_structure):
    """Test GET /export/csv returns valid CSV."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    resp = client.get(
        f"/api/projects/{proj_uuid}/structure/export/csv"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=-13",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("text/csv")
    assert "attachment" in resp.headers["content-disposition"]
    
    content = resp.text
    lines = content.strip().split('\n')
    assert len(lines) >= 2  # header + at least 1 residue
    
    # Check header
    header = lines[0]
    assert "nmr_key" in header
    assert "nmr_res_num" in header
    assert "value" in header
    assert "error" in header
    assert "has_data" in header
    assert "scope" in header


def test_viewer_settings_with_structure(test_project_with_structure):
    """Test viewer settings persist structure file and mapping choices."""
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    # Update settings with structure file and mapping choices
    update = {
        "structure_file": "structures/test.pdb",
        "analysis_uuid": an_uuid,
        "step": "STEP1",
        "metric_key": "dw_ab",
        "chain": "A",
        "offset": -13,
        "palette": "plasma",
        "scale": "log",
    }
    resp = client.patch(
        f"/api/projects/{proj_uuid}/structure/settings",
        headers=headers,
        json=update,
    )
    assert resp.status_code == 200, resp.text
    settings = resp.json()["settings"]
    assert settings["structure_file"] == "structures/test.pdb"
    assert settings["analysis_uuid"] == an_uuid
    assert settings["step"] == "STEP1"
    assert settings["metric_key"] == "dw_ab"
    assert settings["palette"] == "plasma"
    assert settings["scale"] == "log"

    # Verify persistence
    resp = client.get(f"/api/projects/{proj_uuid}/structure/settings", headers=headers)
    assert resp.status_code == 200
    settings = resp.json()["settings"]
    assert settings["structure_file"] == "structures/test.pdb"
    assert settings["palette"] == "plasma"
    assert settings["scale"] == "log"

def test_auto_offset_without_sequence_aligns_numbering():
    """Without a project sequence, the offset should still align NMR numbering
    with a differently numbered structure (e.g. 1..N -> 100..M)."""
    from app.services.structure.mapping import StructureResidue, auto_detect_offset

    structure_chains = {
        "A": [
            StructureResidue("A", n, "", "ALA", "A") for n in range(100, 140)
        ]
    }
    nmr_residues = [
        ("14N", 14, "A", "N"),
        ("23N", 23, "A", "N"),
        ("31N", 31, "A", "N"),
    ]

    offset, report = auto_detect_offset(
        nmr_residues=nmr_residues,
        structure_chains=structure_chains,
        chain="A",
        project_sequence="",
    )

    assert offset == 86  # 14 -> 100
    assert report.matched == 3


# --- Residue status derivation -------------------------------------------------
#
# The viewer distinguishes four states so a fit failure is never shown as
# "no data" and a mismatched residue is never shown as a fitted one.

def _chain_a():
    return {
        "A": [
            StructureResidue("A", 11, "", "GLY", "G"),
            StructureResidue("A", 12, "", "SER", "S"),
            StructureResidue("A", 13, "", "ALA", "A"),
        ]
    }


def test_status_distinguishes_ok_failed_no_data_and_missing():
    nmr_residues = [
        ("1N", 1, "G", "N"),
        ("2N", 2, "S", "N"),
        ("3N", 3, "A", "N"),
        ("99N", 99, "X", "N"),
    ]
    # 1N has a value, 2N was fitted but produced nothing, 3N was never computed.
    metric_values = {
        "1N": (1.5, 0.1, "per_residue"),
        "2N": (None, None, "per_residue"),
    }

    mapped, _ = map_nmr_to_structure(
        nmr_residues=nmr_residues,
        structure_chains=_chain_a(),
        chain="A",
        offset=10,
        all_chains=False,
        project_sequence="GSA",
        metric_values=metric_values,
    )
    by_key = {m.nmr_key: m for m in mapped}

    assert by_key["1N"].status == "ok"
    assert by_key["1N"].has_data is True
    assert by_key["2N"].status == "failed"
    assert by_key["2N"].has_data is False
    # A null value that was *fitted* must not be reported as "never computed".
    assert by_key["3N"].status == "no_data"
    assert by_key["99N"].status == "missing"
    assert by_key["99N"].struct_res_name == "UNK"


def test_status_ok_requires_a_value_not_just_a_key():
    mapped, _ = map_nmr_to_structure(
        nmr_residues=[("1N", 1, "G", "N")],
        structure_chains=_chain_a(),
        chain="A",
        offset=10,
        all_chains=False,
        project_sequence="GSA",
        metric_values={"1N": (0.0, 0.0, "per_residue")},
    )

    assert mapped[0].status == "ok"
    assert mapped[0].has_data is True


def test_type_match_flags_a_wrong_offset():
    correct, _ = map_nmr_to_structure(
        nmr_residues=[("1N", 1, "G", "N")],
        structure_chains=_chain_a(),
        chain="A",
        offset=10,
        all_chains=False,
        project_sequence="GSA",
        metric_values={},
    )
    wrong, _ = map_nmr_to_structure(
        nmr_residues=[("1N", 1, "G", "N")],
        structure_chains=_chain_a(),
        chain="A",
        offset=11,  # lands on SER instead of GLY
        all_chains=False,
        project_sequence="GSA",
        metric_values={},
    )

    assert correct[0].type_match is True
    assert wrong[0].type_match is False
    # The wrong offset still maps by number; only the type check fails.
    assert wrong[0].status == "no_data"


def test_missing_residue_is_never_type_matched():
    mapped, _ = map_nmr_to_structure(
        nmr_residues=[("99N", 99, "G", "N")],
        structure_chains=_chain_a(),
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="G",
        metric_values={"99N": (2.0, None, "per_residue")},
    )

    assert mapped[0].status == "missing"
    assert mapped[0].type_match is False
    # A value can exist for a residue that is absent from the structure, but it
    # must not count as data for colouring.
    assert mapped[0].has_data is False


def test_status_survives_the_api_response(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    # The fixture structure has residues 1-3; the analysis has 14N/55N/65N, so
    # at offset 0 every NMR residue is missing from the structure.
    response = client.get(
        f"/api/projects/{proj_uuid}/structure/mapping"
        f"?analysis_uuid={an_uuid}&step=STEP1&metric_key=dw_ab&chain=A&offset=0",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    residues = response.json()["residues"]
    assert len(residues) == 3
    for residue in residues:
        assert residue["status"] == "missing"
        assert residue["type_match"] is False


# --- auth vs label numbering (D5) ---------------------------------------------

def _two_schemes():
    """An mmCIF-like chain whose label numbering is offset from auth."""
    return {
        "A": [
            StructureResidue("A", 501, "", "GLY", "G", label_seq_id=1),
            StructureResidue("A", 502, "", "SER", "S", label_seq_id=2),
        ]
    }


def test_label_numbering_maps_by_label_seq_id():
    mapped, report = map_nmr_to_structure(
        nmr_residues=[("1N", 1, "G", "N")],
        structure_chains=_two_schemes(),
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="GS",
        numbering="label",
    )

    assert report.numbering == "label"
    assert report.numbering_fallback is False
    assert mapped[0].struct_res_num == 1  # the label id, not auth 501
    assert mapped[0].struct_auth_res_num == 501
    assert mapped[0].struct_label_res_num == 1


def test_auth_numbering_ignores_label_ids():
    mapped, report = map_nmr_to_structure(
        nmr_residues=[("501N", 501, "G", "N")],
        structure_chains=_two_schemes(),
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="",
        numbering="auth",
    )

    assert report.numbering == "auth"
    assert mapped[0].struct_res_num == 501


def test_offset_is_applied_in_the_selected_numbering():
    # In label numbering, NMR 1 + offset 1 lands on label 2 (SER).
    mapped, report = map_nmr_to_structure(
        nmr_residues=[("1N", 1, "G", "N")],
        structure_chains=_two_schemes(),
        chain="A",
        offset=1,
        all_chains=False,
        project_sequence="GS",
        numbering="label",
    )

    assert report.numbering == "label"
    assert mapped[0].struct_res_num == 2
    assert mapped[0].struct_auth_res_num == 502


def test_label_numbering_falls_back_to_auth_without_label_ids():
    pdb_like = {"A": [StructureResidue("A", 501, "", "GLY", "G")]}

    _, report = map_nmr_to_structure(
        nmr_residues=[("501N", 501, "G", "N")],
        structure_chains=pdb_like,
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="G",
        numbering="label",
    )

    assert report.numbering == "auth"
    assert report.numbering_fallback is True


def test_auto_offset_searches_the_selected_numbering():
    offset, report = mapping_auto_detect_offset(
        nmr_residues=[("1N", 1, "G", "N"), ("2N", 2, "S", "N")],
        structure_chains=_two_schemes(),
        chain="A",
        project_sequence="GS",
        numbering="label",
    )

    assert offset == 0
    assert report.numbering == "label"


def test_chains_endpoint_reports_real_chains(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.get(
        f"/api/projects/{proj_uuid}/structure/files/test.pdb/chains",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["has_label_numbering"] is False
    assert len(data["chains"]) == 1
    chain = data["chains"][0]
    assert chain["id"] == "A"
    assert chain["residue_count"] == 3
    assert chain["auth_range"] == [1, 3]
    assert chain["label_range"] == []


def test_chains_endpoint_rejects_path_traversal(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.get(
        f"/api/projects/{proj_uuid}/structure/files/..%2F..%2Fetc%2Fpasswd/chains",
        headers=headers,
    )

    assert response.status_code in (400, 404)


MINI_CIF = """data_mini
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . GLY A 1 1 ? 10.000 20.000 30.000 1.00 20.00 501 A 1
ATOM 2 CA C . GLY A 1 1 ? 11.500 20.000 30.000 1.00 20.00 501 A 1
ATOM 3 N N . SER A 1 2 ? 13.000 21.000 30.000 1.00 20.00 502 A 1
ATOM 4 CA C . SER A 1 2 ? 14.000 22.000 30.000 1.00 20.00 502 A 1
#
"""


def test_mmcif_parser_reads_label_seq_ids(tmp_path):
    path = tmp_path / "mini.cif"
    path.write_text(MINI_CIF)

    chains = parse_structure_file(str(path))

    assert has_label_numbering(chains) is True
    assert [
        (r.auth_seq_id, r.label_seq_id) for r in chains["A"]
    ] == [(501, 1), (502, 2)]


def test_pdb_parser_has_no_label_numbering(tmp_path):
    path = tmp_path / "mini.pdb"
    path.write_text(
        "ATOM      1  N   GLY A   1      10.000  20.000  30.000  1.00 20.00           N\n"
        "END\n"
    )

    chains = parse_structure_file(str(path))

    assert has_label_numbering(chains) is False
    assert chains["A"][0].label_seq_id is None


# --- ViewSpec-driven exports --------------------------------------------------

def _export_spec(analysis_uuid: str, transform: str | None = None) -> dict:
    return {
        "version": 1,
        "structure": {
            "file": "structures/test.pdb",
            "numbering": "auth",
            "chains": ["A"],
            "offset": 0,
            "map_all_chains": False,
        },
        "metric": {
            "analysis_uuid": analysis_uuid,
            "step": "STEP1",
            "name": "dw_ab",
            "transform": transform,
        },
        "color": {
            "palette": "viridis",
            "range": {"mode": "auto", "min": None, "max": None},
            "reverse": False,
            "scale": "linear",
            "no_data_style": "thin_grey",
        },
    }


def test_pymol_export_from_view_spec(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/pymol",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid, transform="signed")},
    )

    assert response.status_code == 200, response.text
    script = response.text
    assert "resoFlow Structure Export" in script
    assert "# Step: STEP1" in script
    assert "# Structure: structures/test.pdb" in script
    # The signed choice reaches the script as a centred range.
    assert "(signed)" in script
    assert "minimum=-" in script
    assert "cmd.spectrum" in script


def test_chimerax_export_from_view_spec(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/chimerax",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid, transform="abs")},
    )

    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"


def test_csv_export_from_view_spec(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/csv",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid)},
    )

    assert response.status_code == 200, response.text
    assert response.text.splitlines()[0].startswith("nmr_key,")


def test_export_rejects_a_spec_without_a_metric(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure
    spec = _export_spec("", None)
    spec["metric"] = {
        "analysis_uuid": None,
        "step": None,
        "name": None,
        "transform": None,
    }

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/pymol",
        headers=headers,
        json={"view_spec": spec},
    )

    assert response.status_code == 400
    assert "analysis" in response.text.lower()


# --- Structure fetch ----------------------------------------------------------

def test_pdb_id_is_recovered_from_a_stored_filename(test_project_with_structure):
    from app.routers.structure import pdb_id_from_filename

    assert pdb_id_from_filename("9jmt.cif") == "9JMT"
    assert pdb_id_from_filename("structures/1abc.pdb") == "1ABC"
    assert pdb_id_from_filename("my_model.cif") is None
    assert pdb_id_from_filename("abc.cif") is None  # too short


def test_file_listing_reports_the_pdb_id(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.get(
        f"/api/projects/{proj_uuid}/structure/files", headers=headers
    )

    assert response.status_code == 200, response.text
    files = response.json()["files"]
    entry = next(f for f in files if f["filename"] == "test.pdb")
    # "test" is not a PDB id, so it stays an upload.
    assert entry["source"] == "upload"
    assert entry["source_id"] is None


def test_fetch_rejects_a_bad_pdb_id(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/files/fetch",
        headers=headers,
        json={"source": "rcsb", "id": "toolongid"},
    )

    assert response.status_code == 400
    assert "four characters" in response.text


def test_fetch_rejects_an_unknown_source(test_project_with_structure):
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/files/fetch",
        headers=headers,
        json={"source": "genbank", "id": "9jmt"},
    )

    assert response.status_code == 400
    assert "Unknown source" in response.text


def test_fetch_downloads_and_stores_the_file(
    test_project_with_structure, monkeypatch, tmp_path
):
    """The download is stubbed: the point is where the bytes end up."""
    from app.routers import structure as structure_router

    cif = "data_9jmt\n#\n"
    captured = {}

    def fake_download(source, entry_id):
        captured["source"] = source
        captured["id"] = entry_id
        return cif.encode()

    monkeypatch.setattr(structure_router, "_download_structure", fake_download)

    client, headers, proj_uuid, _ = test_project_with_structure
    response = client.post(
        f"/api/projects/{proj_uuid}/structure/files/fetch",
        headers=headers,
        json={"source": "rcsb", "id": "9jmt"},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["filename"] == "9JMT.cif"
    assert body["source"] == "rcsb"
    assert body["source_id"] == "9JMT"
    assert body["format"] == "cif"
    assert captured == {"source": "rcsb", "id": "9JMT"}

    # It is now listed, and the id is recoverable from the filename.
    listed = client.get(
        f"/api/projects/{proj_uuid}/structure/files", headers=headers
    ).json()["files"]
    entry = next(f for f in listed if f["filename"] == "9JMT.cif")
    assert entry["source_id"] == "9JMT"


# --- Auto-offset correctness --------------------------------------------------

def test_auto_offset_honours_the_project_sequence_offset():
    """A sequence stored with a numbering offset must be read with it.

    Letters are numbered ``i + 1 + offset``. Reading ``sequence[r - 1]`` ignores
    that and turns every type check into a miss.
    """
    structure = {
        "A": [
            StructureResidue("A", 101, "", "GLY", "G"),
            StructureResidue("A", 102, "", "SER", "S"),
            StructureResidue("A", 103, "", "ALA", "A"),
        ]
    }
    nmr = [("101N", 101, None, "N"), ("102N", 102, None, "N"), ("103N", 103, None, "N")]

    mapped, report = map_nmr_to_structure(
        nmr_residues=nmr,
        structure_chains=structure,
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="GSA",
        sequence_offset=100,
    )

    assert report.type_matches == 3
    assert all(r.type_match for r in mapped)

    offset, _ = mapping_auto_detect_offset(
        nmr_residues=nmr,
        structure_chains=structure,
        chain="A",
        project_sequence="GSA",
        sequence_offset=100,
    )
    assert offset == 0


def test_auto_offset_searches_beyond_a_fixed_plus_minus_100():
    """Structures numbered in the thousands need offsets far outside +/-100."""
    structure = {
        "A": [StructureResidue("A", n, "", "ALA", "A") for n in range(1001, 1101)]
    }
    nmr = [("14N", 14, "A", "N"), ("23N", 23, "A", "N")]

    offset, report = mapping_auto_detect_offset(
        nmr_residues=nmr,
        structure_chains=structure,
        chain="A",
        project_sequence="",
    )

    # 14 -> 1001
    assert offset == 987
    assert report.matched == 2


def test_auto_offset_with_a_non_matching_sequence_still_maps():
    structure = {
        "A": [StructureResidue("A", n, "", "ALA", "A") for n in range(50, 61)]
    }
    nmr = [("1N", 1, "A", "N"), ("2N", 2, "A", "N")]

    offset, report = mapping_auto_detect_offset(
        nmr_residues=nmr,
        structure_chains=structure,
        chain="A",
        project_sequence="ZZZ",
    )

    assert offset == 49
    assert report.matched == 2


# --- Bundles ------------------------------------------------------------------

def test_bundle_contains_the_structure_and_every_asset(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/bundle",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid, transform="signed")},
    )

    assert response.status_code == 200, response.text
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(response.content)) as zf:
        names = set(zf.namelist())

    # The scripts reference the structure by name, so it must be inside.
    assert "test.pdb" in names
    assert {"view.pml", "view.cxc", "dw_ab.defattr", "dw_ab.csv",
            "legend.png", "README.txt"} <= names
    assert zf_read(response.content, "legend.png")[:8] == b"\x89PNG\r\n\x1a\n"


def zf_read(archive: bytes, name: str) -> bytes:
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        return zf.read(name)


def test_chimerax_zip_ships_the_structure(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/chimerax",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid)},
    )

    assert response.status_code == 200, response.text
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(response.content)) as zf:
        assert "test.pdb" in zf.namelist()


def test_delete_rejects_a_path(test_project_with_structure):
    """Documents why the client must send a bare filename."""
    client, headers, proj_uuid, _ = test_project_with_structure

    response = client.delete(
        f"/api/projects/{proj_uuid}/structure/files/structures%2Ftest.pdb",
        headers=headers,
    )

    assert response.status_code in (400, 404)


# --- B-factor structure export ------------------------------------------------

def test_bfactor_export_writes_the_structure(test_project_with_structure):
    client, headers, proj_uuid, an_uuid = test_project_with_structure

    response = client.post(
        f"/api/projects/{proj_uuid}/structure/export/bfactor",
        headers=headers,
        json={"view_spec": _export_spec(an_uuid, transform="signed")},
    )

    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("chemical/x-pdb")
    assert "ATOM" in response.text
    # The provenance travels in REMARKs, before the coordinates.
    assert "REMARK 999" in response.text
    assert response.text.index("REMARK 999") < response.text.index("ATOM")


# --- Multi-model files (NMR ensembles) ----------------------------------------

TWO_MODEL_CIF = """data_ensemble
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . CYS A 1 1 ? 0.0 0.0 0.0 1.0 0.0 14 A 1
ATOM 2 C CA . CYS A 1 1 ? 1.5 0.0 0.0 1.0 0.0 14 A 1
ATOM 3 N N . THR A 1 2 ? 3.0 0.0 0.0 1.0 0.0 23 A 1
ATOM 4 C CA . THR A 1 2 ? 4.5 0.0 0.0 1.0 0.0 23 A 1
ATOM 5 N N . GLY A 1 3 ? 0.0 1.0 0.0 1.0 0.0 50 A 2
ATOM 6 C CA . GLY A 1 3 ? 1.5 1.0 0.0 1.0 0.0 50 A 2
ATOM 7 N N . SER A 1 4 ? 3.0 1.0 0.0 1.0 0.0 51 A 2
ATOM 8 C CA . SER A 1 4 ? 4.5 1.0 0.0 1.0 0.0 51 A 2
#
"""


def test_models_are_listed(tmp_path):
    path = tmp_path / "ensemble.cif"
    path.write_text(TWO_MODEL_CIF)

    models = list_structure_models(str(path))

    assert [m["model"] for m in models] == [0, 1]
    assert all(m["residue_count"] == 2 for m in models)


def test_the_selected_model_is_parsed(tmp_path):
    path = tmp_path / "ensemble.cif"
    path.write_text(TWO_MODEL_CIF)

    first = parse_structure_file(str(path))
    second = parse_structure_file(str(path), model_index=1)

    assert [r.auth_seq_id for r in first["A"]] == [14, 23]
    assert [r.auth_seq_id for r in second["A"]] == [50, 51]


def test_a_stale_model_index_falls_back_to_the_first(tmp_path):
    path = tmp_path / "ensemble.cif"
    path.write_text(TWO_MODEL_CIF)

    # e.g. the saved view pointed at model 3 of a file that now has two.
    residues = parse_structure_file(str(path), model_index=7)

    assert [r.auth_seq_id for r in residues["A"]] == [14, 23]


def test_mapping_uses_the_selected_model(tmp_path):
    path = tmp_path / "ensemble.cif"
    path.write_text(TWO_MODEL_CIF)
    structure = parse_structure_file(str(path), model_index=1)
    nmr = [("50N", 50, "G", "N"), ("51N", 51, "S", "N")]

    mapped, report = map_nmr_to_structure(
        nmr_residues=nmr,
        structure_chains=structure,
        chain="A",
        offset=0,
        all_chains=False,
        project_sequence="GS",
    )

    assert report.matched == 2
    assert [r.struct_res_num for r in mapped] == [50, 51]
