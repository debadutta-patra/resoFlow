"""The correlations in a report, and in its derived kinetics, are those that ChemEx recorded."""

import json
import shutil
from pathlib import Path

import numpy as np
import pytest
from chemex.parameters.name import ParamName

from app.services.export.zip_export import build_derived_kinetics_csv
from app.services.fitting.chemex_output import parse_output_tree
from app.services.fitting.chemex_output.correlations import fitted_correlations, full_name, parameter_id
from app.services.reporting import figures
from app.services.reporting.model import ReportModel, build_report_model, resolve_kinetics
from app.services.reporting.render import (
    COVARIANCE_COUPLING_THRESHOLD,
    build_statistics_data,
    render_html,
)
from app.services.reporting.uncertainty import UncertaintyResolver, UncertaintySource
from app.services.results_bundle.ingest import ingest_results

TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"
EVIDENCE = Path("Statistics") / "Covariance" / "evidence.json"
HEADINGS = ("Parameter Correlation Matrix", "Parameter Couplings")


@pytest.fixture()
def run(tmp_path):
    """Copies a tree, since reading and rendering can write beside the results."""
    return lambda name: Path(shutil.copytree(TREES / name, tmp_path / name / "Output")).parent


@pytest.fixture()
def drawn(monkeypatch):
    """The matrices given to the plot, as (matrix, labels)."""
    calls = []

    def plot(corr_mat, labels, **kwargs):
        calls.append((np.array(corr_mat), list(labels)))
        return "data:image/png;base64,"

    monkeypatch.setattr(figures, "correlation_matrix_plot", plot)
    return calls


def _model(run_dir: Path, **kwargs) -> ReportModel:
    return build_report_model(run_dir, "Test", "CEST", **kwargs)


def _evidence(path: Path) -> tuple[list[str], np.ndarray]:
    recorded = json.loads((path / EVIDENCE).read_text(encoding="utf-8"))["correlations"]
    assert {cell["outcome"] for row in recorded["entries"] for cell in row} == {"AVAILABLE"}
    return recorded["output_ids"], np.array(
        [[float.fromhex(cell["value"]["binary64"]) for cell in row] for row in recorded["entries"]]
    )


def _write_evidence(step_dir: Path, ids: list[str], value) -> None:
    """Evidence with ``value(i, j)`` as the correlation of two parameters, None if unavailable."""
    def cell(i, j):
        r = 1.0 if i == j else value(i, j)
        return {"outcome": "INVALID_VARIANCE", "value": None} if r is None else {
            "outcome": "AVAILABLE", "value": {"binary64": float(r).hex()}
        }

    (step_dir / EVIDENCE).parent.mkdir(parents=True, exist_ok=True)
    (step_dir / EVIDENCE).write_text(json.dumps({"correlations": {
        "output_ids": ids, "entries": [[cell(i, j) for j in range(len(ids))] for i in range(len(ids))],
    }}), encoding="utf-8")


@pytest.mark.parametrize("name, residue", [
    ("KEX_AB", ""),
    ("KEX_AB, T->25.0C", ""),
    ("PB, T->25.0C, [P]->5.000E-04M, [L]->1.000E-04M", ""),
    ("DW_AB", "15N"),
    ("DW_AB, T->-5.0C", "G15N-H"),
    ("R2_A, T->25.0C, B0->600.3MHZ", "14N"),
    ("R2_A, B0->800.0MHZ, D2O->0.1000", "C14N"),
])
def test_ids_are_those_of_chemex(name, residue):
    assert parameter_id(name, residue) == ParamName.from_section(full_name(name, residue)).id_


LABELS = {
    "__KEX_AB": "k_ex (s⁻¹)",
    "__PB": "p_b (%)",
    "__DW_AB_15N": "Δω (15N)",
    "__DW_AB_31N": "Δω (31N)",
    "__R2_A_15N_500_0MHZ": "R₂A (15N), 500.0 MHz",
    "__R2_A_15N_800_0MHZ": "R₂A (15N), 800.0 MHz",
    "__R2_A_31N_500_0MHZ": "R₂A (31N), 500.0 MHz",
    "__R2_A_31N_800_0MHZ": "R₂A (31N), 800.0 MHz",
}


def _check(drawn, statistics, step_dir):
    """Matrix and table of one step against its evidence.json."""
    ids, expected = _evidence(step_dir)
    (matrix, labels), = drawn
    assert labels == [LABELS[i] for i in ids]
    np.testing.assert_allclose(matrix, expected, rtol=0, atol=1e-12)

    method, = statistics["methods"]
    n = len(ids)
    strongest = sorted(
        ((expected[i, j], i, j) for i in range(n) for j in range(i + 1, n)), key=lambda pair: -abs(pair[0])
    )
    rows = [
        (f"{labels[i]} ↔ {labels[j]}", f"{r:+.3f}")
        for r, i, j in strongest if abs(r) >= COVARIANCE_COUPLING_THRESHOLD
    ][:6] or [("No parameter pairs with |r| ≥ 0.25", "—")]
    assert [(row["pair"], row["r_str"]) for row in method["couplings"]] == rows
    assert method["couplings_listed"] == "|r| ≥ 0.25"


def test_single_step_shows_the_recorded_correlations(run, drawn):
    run_dir = run("single_step")
    _check(drawn, build_statistics_data(_model(run_dir), "CEST"), run_dir / "Output")


@pytest.mark.parametrize("index", [0, 1])
def test_each_step_shows_its_recorded_correlations(run, drawn, index):
    run_dir = run("multi_step")
    model = _model(run_dir)
    assert model.correlations is None  # those of a step are in the step
    step = model.steps[index]
    _check(drawn, build_statistics_data(step, "CEST"), run_dir / "Output" / step.step_name)


def test_correlations_survive_the_results_bundle(run):
    run_dir = run("cest_grid_edge")
    ingest_results(run_dir, analysis_uuid="u", analysis_type="CEST")
    assert (run_dir / "results" / "report_model.json").is_file()
    stored = _model(run_dir)
    fresh = _model(run_dir, use_cache=False)
    assert [s.correlations for s in stored.steps] == [s.correlations for s in fresh.steps]

    found = stored.steps[1].correlations
    r = dict(zip(found["names"], found["matrix"][found["names"].index("KEX_AB")]))
    assert r["DW_AB, NUC->13N"] == pytest.approx(0.251, abs=1e-3)
    assert r["PB"] == pytest.approx(-0.9498, abs=1e-3)


def test_heading_names_the_threshold_of_the_table(run):
    html = render_html(_model(run("multi_step")))
    assert "Parameter Couplings (|r| ≥ 0.25)" in html
    html = render_html(_model(run("cest_grid_edge")))
    assert "Parameter Couplings (|r| ≥ 0.25, strongest 6 of 8)" in html
    html = render_html(_model(run("single_step")))
    assert "Trade-Offs (|r| ≥ 0.25)" in html
    html = render_html(_model(run("stat_fit")))
    assert "Trade-Offs (|r| ≥ 0.40)" in html and "Trade-Offs (|r| ≥ 0.25)" not in html


@pytest.mark.parametrize("name", ["single_step", "multi_step"])
@pytest.mark.parametrize("evidence", ["missing", "unavailable", "unreadable", "null"])
def test_no_matrix_without_recorded_correlations(run, name, evidence):
    run_dir = run(name)
    for path in run_dir.rglob(str(EVIDENCE)):
        if evidence == "missing":
            path.unlink()
        elif evidence == "unavailable":
            _write_evidence(path.parents[2], _evidence(path.parents[2])[0], lambda i, j: None)
        else:
            path.write_text("{" if evidence == "unreadable" else '{"correlations": null}', encoding="utf-8")
    model = _model(run_dir)
    for item in model.steps or [model]:
        method, = build_statistics_data(item, "CEST")["methods"]
        assert method["distributions"]
        assert method["corr_img"] is None and method["couplings"] == []
    html = render_html(model)
    assert "Covariance" in html
    assert not any(heading in html for heading in HEADINGS)


def test_an_unavailable_entry_is_left_empty(run, drawn):
    """One parameter has no variance, and one pair of the others no value."""
    run_dir = run("single_step")
    ids, _ = _evidence(run_dir / "Output")
    _write_evidence(run_dir / "Output", ids, lambda i, j: None if 0 in (i, j) or {i, j} == {1, 2} else 0.5)
    method, = build_statistics_data(_model(run_dir), "CEST")["methods"]
    (matrix, labels), = drawn
    assert labels == [LABELS[i] for i in ids[1:]]
    assert np.isnan(matrix[0, 1]) and np.isnan(matrix).sum() == 2
    assert not any("k_ex" in row["pair"] and "p_b" in row["pair"] for row in method["couplings"])


def test_empty_cells_can_be_drawn():
    assert "–" not in figures.correlation_matrix_plot(np.eye(2), ["a", "b"], fmt="svg")
    assert figures.correlation_matrix_plot(np.array([[1, np.nan], [np.nan, 1]]), ["a", "b"], fmt="svg")


def test_several_temperatures_keep_their_own_correlations(run, drawn):
    run_dir = run("two_temperatures")
    shutil.rmtree(run_dir / "Output" / "Statistics")
    names = [
        "KEX_AB, T->35.0C", "KEX_AB, T->25.0C", "PB, T->35.0C", "PB, T->25.0C",
        "R2_A, NUC->14N, T->25.0C, B0->600.3MHZ", "R2_A, NUC->14N, T->35.0C, B0->600.3MHZ",
    ]
    ids = [ParamName.from_section(name).id_ for name in names]
    _write_evidence(run_dir / "Output", ids, lambda i, j: (10 * min(i, j) + max(i, j)) / 100)

    model = _model(run_dir)
    assert model.correlations["names"] == names
    method, = build_statistics_data(model, "CEST")["methods"]
    (matrix, labels), = drawn
    assert labels == [
        "k_ex (s⁻¹), 35.0 °C", "k_ex (s⁻¹), 25.0 °C", "p_b (%), 35.0 °C", "p_b (%), 25.0 °C",
        "R₂A (14N), 25.0 °C", "R₂A (14N), 35.0 °C",
    ]
    assert matrix[0, 2] == pytest.approx(0.02) and matrix[1, 3] == pytest.approx(0.13)
    assert [row["pair"] for row in method["couplings"]] == [
        f"{labels[i]} ↔ {labels[j]}" for i, j in ((4, 5), (3, 5), (3, 4), (2, 5))
    ]


def test_excluded_residues_are_left_out(run, drawn):
    run_dir = run("multi_step")
    build_statistics_data(_model(run_dir, excluded_residues=["31N"]).steps[1], "CEST")
    (matrix, labels), = drawn
    assert labels == ["Δω (15N)", "R₂A (15N), 500.0 MHz", "R₂A (15N), 800.0 MHz"]
    assert matrix.shape == (3, 3)


def test_parameters_that_were_not_fitted_are_not_named(tmp_path):
    """Ids that no fitted parameter of the step has, such as those of an earlier fit."""
    _write_evidence(tmp_path, ["__KEX_AB", "__PB", "__OTHER"], lambda i, j: 0.5)
    fitted = {"GLOBAL": {"KEX_AB": 1, "PB": 1}}
    assert fitted_correlations(tmp_path, fitted) == {"names": ["KEX_AB", "PB"], "matrix": [[1.0, 0.5], [0.5, 1.0]]}
    assert fitted_correlations(tmp_path, {"GLOBAL": {"PB": 1}}) is None


# --- errors of k_AB, k_BA, tau_A and tau_B -----------------------------------


@pytest.mark.parametrize("name, step", [("single_step", None), ("multi_step", "STEP1"), ("cest_grid_edge", "STEP2")])
def test_derived_kinetics_have_the_errors_of_chemex(run, name, step):
    run_dir = run(name)
    model = _model(run_dir)
    item = next(s for s in model.steps if s.step_name == step) if step else model
    constrained = parse_output_tree(str(run_dir / "Output")).steps[step or ""].parameters.constrained["GLOBAL"]
    exported = resolve_kinetics(UncertaintyResolver(run_dir, step_name=step))[1]
    for derived in (item.derived_kinetics, exported):
        for rate, lifetime in (("kab", "tau_a"), ("kba", "tau_b")):
            expected = constrained[rate.upper()]
            assert derived[rate].value == pytest.approx(expected.value, rel=1e-5)
            assert derived[rate].sigma == pytest.approx(expected.stderr, rel=1e-4)
            assert derived[lifetime].sigma == pytest.approx(1000 * expected.stderr / expected.value**2, rel=1e-4)
        for result in derived.values():
            assert (result.propagation_method, result.source) == ("COVARIANCE", UncertaintySource.COVARIANCE)
            assert -1 < result.correlation_r < 0
    assert ",COVARIANCE," in build_derived_kinetics_csv(exported)


def _check_independent(derived, kex, pb):
    """The errors ignore the correlation, and say so."""
    assert derived["kab"].sigma == pytest.approx(np.hypot(pb.value * kex.sigma, kex.value * pb.sigma) / 100)
    for result in derived.values():
        assert (result.propagation_method, result.correlation_r) == ("INDEPENDENT_QUADRATURE", None)


@pytest.mark.parametrize("evidence", ["missing", "unavailable"])
def test_derived_kinetics_without_recorded_correlations(run, evidence):
    run_dir = run("single_step")
    if evidence == "missing":
        (run_dir / "Output" / EVIDENCE).unlink()
    else:  # for this pair only
        ids, _ = _evidence(run_dir / "Output")
        pair = {ids.index("__KEX_AB"), ids.index("__PB")}
        _write_evidence(run_dir / "Output", ids, lambda i, j: None if {i, j} == pair else 0.5)
    model = _model(run_dir)
    params = dict(model.global_params)
    _check_independent(model.derived_kinetics, params["kex_ab"], params["pb"])


@pytest.mark.parametrize("name, source", [("stat_fit", "RESAMPLED"), ("two_temperatures_grid", "GRID")])
def test_the_recorded_correlation_is_not_used_with_other_errors(run, monkeypatch, name, source):
    run_dir = run(name)
    # As if k_ex and p_B had samples of different methods, which cannot be combined
    monkeypatch.setattr("app.services.reporting.model.kinetic_samples", lambda *args: None)
    if name == "two_temperatures_grid":
        names = [f"{p}, T->{t}.0C" for p in ("KEX_AB", "PB") for t in (25, 35)]
        _write_evidence(run_dir / "Output", [parameter_id(n) for n in names], lambda i, j: -0.9)
    params, derived = resolve_kinetics(UncertaintyResolver(run_dir))
    params = dict(params)
    for suffix in {name.removeprefix("kab") for name in derived if name.startswith("kab")}:
        kex, pb = params["kex_ab" + suffix], params["pb" + suffix]
        assert kex.source == pb.source == source
        of_set = {key: derived[key + suffix] for key in ("kab", "kba", "tau_a", "tau_b")}
        _check_independent(of_set, kex, pb)


def test_each_temperature_has_its_own_correlation(run):
    step_dir = run("grid_two_temperatures") / "Output" / "STEP2"
    names = ["PB, T->35.0C", "KEX_AB, T->25.0C", "KEX_AB, T->35.0C", "PB, T->25.0C"]
    recorded = {(0, 2): -0.8, (1, 3): -0.6}
    _write_evidence(step_dir, [parameter_id(n) for n in names], lambda i, j: recorded.get((min(i, j), max(i, j)), 0.3))
    params, derived = resolve_kinetics(UncertaintyResolver(step_dir.parents[1], step_name="STEP2"))
    params = dict(params)
    for suffix, r in ((", T->25.0C", -0.6), (", T->35.0C", -0.8)):
        kex, pb, kab = params["kex_ab" + suffix], params["pb" + suffix], derived["kab" + suffix]
        a, b = pb.value * kex.sigma / 100, kex.value * pb.sigma / 100
        assert kab.correlation_r == r
        assert kab.sigma == pytest.approx(np.sqrt(a**2 + b**2 + 2 * r * a * b))
