"""Fits with several sets of conditions in one step.

``two_temperatures`` is a real CEST fit of three residues at 25 and 35 C with 10 Monte
Carlo samples. Every value must be shown with its own error and conditions, and a fit
with one temperature as one without any.
"""

import csv
import io
import re
import shutil
import tempfile
from pathlib import Path

import numpy as np
import pytest

from app.services.export.plot_export import _render_kinetic_correlation, _render_statistics_plots
from app.services.export.zip_export import build_derived_kinetics_csv, build_parameters_csv
from app.services.fitting.chemex_output import parse_output_tree
from app.services.fitting.chemex_parser import parse_chemex_run_parameters
from app.services.fitting.param_canonicalizer import (
    canonicalize,
    condition_label,
    find_parameter,
    unique_names,
    varying_conditions,
)
from app.services.fitting.statistics_engine import (
    compute_parameter_histogram,
    compute_parameter_summary,
    load_replicates_or_fallback,
)
from app.services.reporting.model import (
    ReportModel,
    build_report_model,
    is_param_excluded,
    kinetic_sets,
    resolve_kinetics,
)
from app.services.reporting.render import build_index_data, build_summary_data, render_html
from app.services.reporting.uncertainty import UncertaintyResolver, UncertaintySource
from app.services.results_bundle.ingest import ingest_results

FIXTURE = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "two_temperatures"
# A copy, since reading the samples stores them in a faster format beside them
_COPY = tempfile.TemporaryDirectory()
TWO = Path(shutil.copytree(FIXTURE, Path(_COPY.name) / "Output"))
COLD, WARM = "T->25.0C", "T->35.0C"


@pytest.fixture(scope="module")
def one(tmp_path_factory) -> Path:
    """The same fit with the values and samples at 25 C only."""
    run = tmp_path_factory.mktemp("one") / "Output"
    shutil.copytree(FIXTURE, run)
    for path in (run / "Parameters").glob("*.toml"):
        sections = re.split(r"(?m)^(?=\[)", path.read_text(encoding="utf-8"))
        kept = (
            "".join(line for line in s.splitlines(True) if WARM not in line)
            for s in sections if WARM not in s.partition("\n")[0]
        )
        path.write_text("".join(kept), encoding="utf-8")
    samples = run / "Statistics" / "MonteCarlo" / "samples.tsv"
    rows = [line.split("\t") for line in samples.read_text(encoding="utf-8").splitlines()]
    columns = [i for i, name in enumerate(rows[0]) if WARM not in name]
    samples.write_text("".join("\t".join(r[i] for i in columns) + "\n" for r in rows), encoding="utf-8")
    return run


def _model(run: Path) -> ReportModel:
    return build_report_model(run, analysis_name="fit", analysis_type="CEST", fixed_timestamp="2026-01-01T00:00:00+00:00")


@pytest.fixture(scope="module")
def two_model() -> ReportModel:
    return _model(TWO)


@pytest.fixture(scope="module")
def one_model(one) -> ReportModel:
    return _model(one)


def _samples(name: str) -> np.ndarray:
    data = load_replicates_or_fallback(TWO / "Statistics" / "MonteCarlo", "monte_carlo")
    return data["replicates"][:, data["parameter_names"].index(name)]


def _interval(name: str, value: float) -> tuple:
    low, high = np.percentile(_samples(name), [15.8655, 84.1345])
    return max(0.0, value - low), max(0.0, high - value)


# --- names -------------------------------------------------------------------


def test_names_keep_their_conditions():
    key = canonicalize("[R2_A, NUC->65N, T->25.0C, B0->600.3MHZ]")
    assert (key.name, key.scope, key.field, key.conditions) == ("R2_A", "65N", "600.3MHZ", "T->25.0C")
    assert canonicalize("DW_AB, T->25.0C") != canonicalize("DW_AB, T->35.0C")
    assert condition_label("KEX_AB, T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M", {"[L]"}) == "[L] 0.0005 M"


def test_unique_names_add_only_the_conditions_that_differ():
    assert varying_conditions(["KEX_AB, T->25.0C", "PB, T->25.0C"]) == set()
    assert unique_names(["[KEX_AB, T->25.0C]"]) == unique_names(["[KEX_AB]"])
    names = unique_names(["[KEX_AB, T->25.0C]", "[KEX_AB, T->35.0C]"])
    assert len(set(names)) == 2


def test_a_name_that_fits_several_parameters_finds_none():
    names = ["[KEX_AB, T->25.0C]", "[KEX_AB, T->35.0C]", "[PB, T->25.0C]"]
    assert find_parameter("kex_ab", names) is None
    assert find_parameter("KEX_AB, T->35.0C", names) == 1
    assert find_parameter("pb", names) == 2


# --- parser ------------------------------------------------------------------


def test_a_residue_has_no_value_without_its_conditions(one):
    residue = parse_output_tree(TWO).primary_step.residues["65N"]
    assert (residue.dw_ab, residue.cs_a, residue.cs_b, residue.r2_a, residue.r2_b, residue.r1_a) == (None,) * 6
    assert residue.parameters[f"DW_AB, {WARM}"].value == pytest.approx(3.67338)
    assert parse_output_tree(one).primary_step.residues["65N"].dw_ab.value == pytest.approx(4.16733)


# --- uncertainties and report ------------------------------------------------


@pytest.mark.parametrize(("conditions", "value"), [(COLD, 4.16733), (WARM, 3.67338)])
def test_a_shift_has_the_errors_of_its_own_samples(conditions, value):
    """65N had the value at 35 C with the error from the samples at 25 C."""
    found = UncertaintyResolver(TWO).resolve("dw_ab", "65N", conditions=conditions)
    assert found.value == pytest.approx(value)
    assert found.source is UncertaintySource.RESAMPLED
    assert (found.err_low, found.err_high) == pytest.approx(_interval(f"[DW_AB, NUC->65N, {conditions}]", value))


def test_no_value_passes_for_all_conditions(one):
    resolver = UncertaintyResolver(TWO)
    assert resolver.condition_sets("kex_ab") == [COLD, WARM]
    assert resolver.resolve("kex_ab").value is None
    assert resolver.resolve("dw_ab", "65N").value is None
    assert UncertaintyResolver(one).resolve("kex_ab").value == pytest.approx(309.718)


def test_report_model_has_each_set(two_model):
    sets = kinetic_sets(two_model)
    assert [s.conditions for s in sets] == ["25.0 °C", "35.0 °C"]
    assert [s.params["kex_ab"].value for s in sets] == pytest.approx([309.718, 452.344])
    assert [s.derived["tau_b"].value for s in sets] == pytest.approx([1000 / 308.564, 1000 / 450.572], rel=1e-4)
    residue = next(r for r in two_model.residues if r.raw_key == "65N")
    assert [(label, p.value) for label, p in residue.values_of("dw")] == [
        ("25.0 °C", pytest.approx(4.16733)), ("35.0 °C", pytest.approx(3.67338)),
    ]
    assert residue.dw.value is None


def test_report_model_survives_the_json(two_model):
    again = ReportModel.from_dict(two_model.to_dict())
    assert again.to_dict() == two_model.to_dict()
    assert [s.conditions for s in kinetic_sets(again)] == ["25.0 °C", "35.0 °C"]


def test_report_rows_name_their_conditions(two_model):
    summary = build_summary_data(two_model)
    names = [row["name"] for row in summary["global_rows"]]
    assert names[:6] == [
        "Exchange Rate, 25.0 °C", "Excited Population, 25.0 °C", "Major State Pop., 25.0 °C",
        "Exchange Rate, 35.0 °C", "Excited Population, 35.0 °C", "Major State Pop., 35.0 °C",
    ]
    assert len(summary["derived_rows"]) == 2 * len({row["symbol"] for row in summary["derived_rows"]})
    row = next(r for r in build_index_data(two_model)["rows"] if r["raw_key"] == "65N")
    assert "25.0 °C" in row["dw_html"] and "35.0 °C" in row["dw_html"]


def test_one_temperature_reads_like_none(one_model):
    summary = build_summary_data(one_model)
    assert [name for name, _ in one_model.global_params][:2] == ["kex_ab", "pb"]
    assert set(one_model.derived_kinetics) == {"kab", "kba", "tau_b", "tau_a"}
    assert not any("°C" in row["name"] for row in summary["global_rows"] + summary["derived_rows"])
    assert not any(r.by_conditions for r in one_model.residues)
    assert "conditions" not in str(one_model.to_dict()["global_params"])


def _reconciliation(run: Path, tmp_path: Path) -> str:
    """The note on the degrees of freedom, which reads the ingested results."""
    folder = tmp_path / "run"
    shutil.copytree(run, folder / "Output")
    ingest_results(folder)
    return _model(folder).provenance.dof_accounting.reconciliation_note


def test_provenance_counts_the_kinetics_of_each_set(one, tmp_path):
    two_note = _reconciliation(TWO, tmp_path / "two")
    assert "4 globally shared exchange parameters (k_ex, p_b at 25.0 °C and 35.0 °C)." in two_note
    assert "2 globally shared exchange parameters (k_ex, p_b)." in _reconciliation(one, tmp_path / "one")


def test_rates_at_their_bound_of_zero_are_short(two_model):
    """R2_B of 14N is 2.4e-18 +44/-2e-18, which pushed the index off the page."""
    html = render_html(two_model)
    assert "<sup>+44</sup><sub>&minus;0</sub>" in html
    text = re.sub(r"<(style|script|svg)\b.*?</\1>|<[^>]+>", " ", html, flags=re.S)
    assert not re.findall(r"\d\.\d{9,}", text)


def test_the_whole_report_renders(two_model):
    html = render_html(two_model)
    assert "Exchange Rate, 25.0 °C" in html and "Exchange Rate, 35.0 °C" in html


def test_an_excluded_residue_is_found_whatever_its_conditions():
    assert is_param_excluded("[DW_AB, NUC->65N, T->25.0C]", ["65N"])
    assert not is_param_excluded("[DW_AB, NUC->65N, T->25.0C]", ["25N"])


# --- archive -----------------------------------------------------------------


def _csv(text: str) -> list:
    return list(csv.reader(line for line in io.StringIO(text) if not line.startswith("#")))


def test_archive_tables_have_each_set(one):
    rows = _csv(build_parameters_csv(UncertaintyResolver(TWO)))
    kex = [r for r in rows if any(c.upper().startswith("KEX_AB") for c in r)]
    assert len(kex) == 2 and {"25.0", "35.0"} == {t for r in kex for t in ("25.0", "35.0") if f"T->{t}C" in str(r)}
    derived = _csv(build_derived_kinetics_csv(resolve_kinetics(UncertaintyResolver(TWO), use_samples=False)[1]))
    assert len([r for r in derived if r[0].startswith("TAU_B")]) == 2

    single = _csv(build_parameters_csv(UncertaintyResolver(one)))
    assert len([r for r in single if any(c.upper().startswith("KEX_AB") for c in r)]) == 1
    derived = _csv(build_derived_kinetics_csv(resolve_kinetics(UncertaintyResolver(one), use_samples=False)[1]))
    assert [r[0] for r in derived].count("TAU_B") == 1


def test_plots_of_two_temperatures_do_not_replace_each_other(two_model, one_model):
    assert len(_render_kinetic_correlation(two_model)) == 2
    assert list(_render_kinetic_correlation(one_model)) == ["kinetic_surface"]
    names = [n for n in _render_statistics_plots(two_model) if "kex_ab" in n]
    assert len(names) == 2


# --- statistics --------------------------------------------------------------


def test_statistics_of_each_set():
    data = load_replicates_or_fallback(TWO / "Statistics" / "MonteCarlo", "monte_carlo")
    fitted = {f"KEX_AB, {COLD}": 309.718, f"KEX_AB, {WARM}": 452.344, f"DW_AB, {WARM}, NUC->65N": 3.67338}
    summary = compute_parameter_summary(data["replicates"], data["parameter_names"], deterministic_values=fitted)
    assert len(summary) == len(data["parameter_names"])
    by_key = {canonicalize(name): stat for name, stat in summary.items()}
    assert by_key[canonicalize(f"KEX_AB, {COLD}")]["deterministic_value"] == 309.718
    assert by_key[canonicalize(f"KEX_AB, {WARM}")]["deterministic_value"] == 452.344
    assert by_key[canonicalize(f"DW_AB, NUC->65N, {WARM}")]["deterministic_value"] == 3.67338
    for name in summary:
        assert compute_parameter_histogram(data["replicates"], data["parameter_names"], name)


# --- inheriting parameters ---------------------------------------------------


def test_inherited_values_belong_to_their_conditions(one):
    parsed = parse_chemex_run_parameters(str(TWO))
    assert "kex_ab" not in parsed["globals"] and set(parsed["residues"]) == {"14N", "55N", "65N"}
    assert [s["conditions"] for s in parsed["condition_sets"]] == ["25.0 °C", "35.0 °C"]
    assert [s["globals"]["kex_ab"]["value"] for s in parsed["condition_sets"]] == [309.718, 452.344]
    assert [s["residues"]["65N"]["dw_ab"]["value"] for s in parsed["condition_sets"]] == [4.16733, 3.67338]

    single = parse_chemex_run_parameters(str(one))
    assert "condition_sets" not in single
    assert single["globals"]["kex_ab"]["value"] == 309.718


def _write(folder: Path, text: str) -> str:
    (folder / "Parameters").mkdir()
    (folder / "Parameters" / "fitted.toml").write_text(text, encoding="utf-8")
    return str(folder)


def test_inherited_kinetics_of_a_residue_specific_model(tmp_path):
    """The global start is the weighted mean, not the value of the last residue."""
    parsed = parse_chemex_run_parameters(_write(tmp_path, (
        '["DW_AB"]\n14N = 6.6 # ±0.1\n55N = 4.7 # ±0.1\n'
        '["KEX_AB"]\n14 = 500.0 # ±50.0\n55 = 300.0 # ±50.0\n'
        '["PB"]\n14 = 0.004 # ±0.001\n55 = 0.002 # ±0.001\n'
    )))
    assert parsed["globals"]["kex_ab"]["value"] == pytest.approx(400.0)
    assert parsed["globals"]["pb"]["value"] == pytest.approx(0.003)
    assert parsed["globals"]["kex_ab"]["stats"]["count"] == 2
    assert set(parsed["residues"]) == {"14N", "55N"}
    assert parsed["residues"]["14N"]["kex_ab"]["value"] == 500.0


def test_inherited_shift_that_all_concentrations_share(tmp_path):
    ligand = "T->25.0C, [P]->1.000E-03M, [L]->{}M"
    parsed = parse_chemex_run_parameters(_write(tmp_path, (
        f'[GLOBAL]\n"KEX_AB, {ligand.format("1.000E-04")}" = 470.0 # ±50.0\n'
        f'"KEX_AB, {ligand.format("5.000E-04")}" = 560.0 # ±50.0\n'
        '["DW_AB, T->25.0C"]\n14N = 6.64 # ±0.1\n'
    )))
    assert parsed["globals"] == {}
    assert parsed["residues"]["14N"]["dw_ab"]["value"] == 6.64
    assert [(s["conditions"], s["globals"]["kex_ab"]["value"], s["residues"]["14N"]["dw_ab"]["value"])
            for s in parsed["condition_sets"]] == [("[L] 0.0001 M", 470.0, 6.64), ("[L] 0.0005 M", 560.0, 6.64)]


STAT_FIT = Path(__file__).parent / "fixtures" / "chemex_trees" / "stat_fit"


def test_several_fields_at_one_temperature_read_as_before():
    model = _model(STAT_FIT)
    residue = model.residues[0]
    assert [label for label, _ in residue.values_of("r2a")] == [""]
    assert not residue.by_conditions
    assert len(residue.rates_by_field["r2_a"]) == 2  # the index lists the rate at each field


def test_a_fixed_rate_does_not_take_the_samples_of_another_one():
    rows = {r["parameter"]: r for r in csv.DictReader(io.StringIO(build_parameters_csv(UncertaintyResolver(STAT_FIT))))}
    fixed, fitted = rows["R1_A, B0->800.0MHZ"], rows["R2_A, B0->800.0MHZ"]
    assert (fixed["status"], fixed["uncertainty_source"], fixed["err_low"]) == ("FIXED", "NONE", "")
    assert fitted["uncertainty_source"] == "RESAMPLED"
