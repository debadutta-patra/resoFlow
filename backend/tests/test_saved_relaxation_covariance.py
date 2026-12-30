"""R1, R2 and hetNOE runs made before 2027.1 get correct covariance errors when they are read."""

import copy
import json
from types import SimpleNamespace

import numpy as np
import pytest

from app.services.fitting.relaxation_uncertainty import (
    compute_hetnoe_covariance,
    compute_relaxation_covariance,
    correct_saved_covariance,
    covariance_statistics,
    uncertainty_result_to_statistics_payload,
)
from app.services.fitting.sdm_sources import load_rate_series
from app.services.reporting.model import build_report_model
from app.services.results_bundle import store

RATE, INTENSITY = "R2, NUC->3LYS", "I0, NUC->3LYS"


def _payload(analysis_type, peak):
    result, correlations = covariance_statistics([peak], analysis_type)
    return {
        "peak_results": [peak],
        "uncertainty_statistics": uncertainty_result_to_statistics_payload(
            {"covariance": result}, {"covariance": correlations}
        ),
        "uncertainty_results": {"covariance": result.model_dump()},
    }


def _r2_run(resampled=False):
    """A run as it is saved now, and the same as older versions saved it."""
    times = np.array([0.01, 0.03, 0.05, 0.05, 0.08, 0.12, 0.15])
    amplitude, rate = 3.9e8, 8.3
    intensities, noise = amplitude * np.exp(-rate * times), np.full_like(times, 5.5e6)
    errors, cov, diagnostics = compute_relaxation_covariance(times, intensities, noise, amplitude, rate)
    peak = {
        "assignment": "3LYS", "res_num": 3, "res_name": "LYS", "rate": rate, "amplitude": amplitude, **errors,
        "redchi": 1.0, "chisqr": 5.0, "times": times.tolist(), "intensities": intensities.tolist(),
        "intensities_err": noise.tolist(), "cov_matrix": cov.tolist(), "covariance_diagnostics": diagnostics,
    }
    wrong = {"rate_err": errors["rate_err"] / 2, "amplitude_err": 3e-9}
    old_peak = {**peak, **wrong}
    if resampled:
        for p, e in ((peak, errors), (old_peak, wrong)):
            p.update({"rate_err": 0.21, "amplitude_err": 6e6, "rate_err_cov": e["rate_err"], "amplitude_err_cov": e["amplitude_err"]})
    old = _payload("R2", old_peak)
    old["uncertainty_statistics"]["methods"]["covariance"]["correlations"]["matrix"] = []
    return json.loads(json.dumps(_payload("R2", peak))), json.loads(json.dumps(old))


def _without_provenance(payload):
    """Without when and with which versions it was run, which stay those of the run."""
    found = copy.deepcopy(payload)
    found["uncertainty_results"]["covariance"].pop("provenance")
    for method in (found["uncertainty_statistics"]["covariance"], found["uncertainty_statistics"]["methods"]["covariance"]):
        method.pop("provenance")
    return found


@pytest.mark.parametrize("resampled", [False, True])
def test_an_older_run_reads_as_if_it_was_made_now(resampled):
    now, old = _r2_run(resampled)
    provenance = copy.deepcopy(old["uncertainty_results"]["covariance"]["provenance"])

    found = json.loads(json.dumps(correct_saved_covariance(old)))

    assert _without_provenance(found) == _without_provenance(now)
    assert found["uncertainty_results"]["covariance"]["provenance"] == provenance
    if resampled:
        assert found["peak_results"][0]["rate_err"] == 0.21


def test_a_current_run_and_other_results_stay_as_they_are():
    now, _ = _r2_run()
    before = copy.deepcopy(now)
    assert correct_saved_covariance(now) == before
    _, incomplete = _r2_run()
    del incomplete["peak_results"][0]["intensities_err"]
    before = copy.deepcopy(incomplete)
    assert correct_saved_covariance(incomplete) == before
    for other in ({}, [], {"residues": {}}, {"uncertainty_statistics": None}, None):
        assert correct_saved_covariance(copy.deepcopy(other)) == other


def test_hetnoe_gets_its_correlation_and_keeps_its_error():
    ratio, error, *_, diagnostics = compute_hetnoe_covariance(80.0, 100.0, 2.0, 1.5)
    peak = {
        "assignment": "3LYS", "rate": ratio, "rate_err": error, "amplitude": 100.0, "amplitude_err": 1.5,
        "intensities": [100.0, 80.0], "intensities_err": [1.5, 2.0], "covariance_diagnostics": {},
    }
    old = _payload("HETNOE", peak)
    old["uncertainty_statistics"]["methods"]["covariance"]["correlations"]["matrix"] = []
    found = correct_saved_covariance(old)
    assert found["peak_results"][0]["rate_err"] == error
    matrix = found["uncertainty_statistics"]["covariance"]["correlations"]["matrix"]
    assert matrix[0][1] == matrix[1][0] == diagnostics["correlation"] < 0


def test_every_reader_gets_the_correct_error_and_the_file_is_not_changed(tmp_path):
    now, old = _r2_run()
    expected = now["peak_results"][0]["rate_err"]
    file = tmp_path / "results.json"
    file.write_text(json.dumps(old))
    before = file.read_bytes()

    assert store.get_summary(tmp_path)["peak_results"][0]["rate_err"] == pytest.approx(expected)

    model = build_report_model(tmp_path, "R2 run", "R2", use_cache=False)
    assert model.residues[0].rate.err_low == pytest.approx(expected)

    analysis = SimpleNamespace(
        name="R2 run", status="COMPLETED", results_path=str(file), analysis_uuid="a", analysis_type="R2",
        parameters=None, project=None, spectra=[],
    )
    series = load_rate_series(analysis)
    assert list(series.errors.values()) == [pytest.approx(expected)]
    assert file.read_bytes() == before
