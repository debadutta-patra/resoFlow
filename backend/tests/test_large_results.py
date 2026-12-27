"""A long MCMC run must not slow down the app.

Regression: ingest copied all MCMC samples into summary.json, results.json (1.5 GB) and
report_model.json (5.8 GB), and each load of the dashboard parsed results.json up to three
times for one number. Parsing held up every other request, the login included.
"""

import json
import shutil
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from app.routers import dashboard
from app.services.fitting.chemex_output import parse_output_tree
from app.services.reporting.model import ReportModel, build_report_model
from app.services.results_bundle import headline as headline_module
from app.services.results_bundle.headline import read_headline
from app.services.results_bundle.ingest import ingest_results

FIXTURE = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "stat_fit"


@pytest.fixture
def run(tmp_path):
    run_dir = tmp_path / "run"
    shutil.copytree(FIXTURE, run_dir)
    ingest_results(run_dir, analysis_uuid="u")
    return run_dir


def _analysis(run_dir, **columns):
    values = {
        "analysis_uuid": "u",
        "analysis_type": "15N-CEST",
        "parameters": None,
        "results_path": str(run_dir / "results.json"),
        "summary_redchi": None,
        "summary_n_residues": None,
        "project": SimpleNamespace(local_directory_path=str(run_dir.parent), path_group_id=None),
    }
    return SimpleNamespace(**{**values, **columns})


def _keys(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from _keys(value)
    elif isinstance(node, list):
        for value in node:
            yield from _keys(value)


@pytest.mark.parametrize("name", ["results.json", "results/summary.json", "results/report_model.json"])
def test_json_files_hold_no_raw_samples(run, name):
    keys = set(_keys(json.loads((run / name).read_text())))
    assert not keys & {"samples", "replicates", "chains"}


def test_sample_count_is_kept():
    stats = parse_output_tree(FIXTURE).primary_step.statistical_analyses
    assert stats.monte_carlo.sample_count == 4
    assert stats.mcmc.sample_count == stats.mcmc.diagnostics.retained_samples > 0


def test_cached_report_model_reads_the_samples_from_the_run(run):
    fresh = build_report_model(run, "u", use_cache=False)
    cached = build_report_model(run, "u")
    assert fresh.resampled and cached.resampled.keys() == fresh.resampled.keys()
    for method, entry in fresh.resampled.items():
        np.testing.assert_array_equal(cached.resampled[method]["replicates"], entry["replicates"])
        assert cached.resampled[method]["parameter_names"] == entry["parameter_names"]


def test_cached_report_model_stays_in_the_run_folder(run):
    data = json.loads((run / "results" / "report_model.json").read_text())
    next(iter(data["resampled"].values()))["samples_from"]["dir"] = "../elsewhere"
    with pytest.raises(ValueError, match="outside its run folder"):
        ReportModel.from_dict(data, analysis_dir=run)


def test_report_model_of_an_older_parser_is_not_read(run, monkeypatch):
    manifest_path = run / "results" / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["parser_version"] = "2026.9.2-p3"
    manifest_path.write_text(json.dumps(manifest))
    monkeypatch.setattr(ReportModel, "from_dict", lambda *a, **k: pytest.fail("read the outdated model"))
    assert build_report_model(run, "u").residues


def test_dashboard_does_not_read_the_results_of_a_bundled_run(run):
    expected = json.loads((run / "results.json").read_text())["global"]["chi2_red"]
    (run / "results.json").write_text("not JSON: only the manifest may be read")
    analysis = _analysis(run)
    assert dashboard._get_analysis_reduced_chi2(analysis) == expected
    assert dashboard._get_analysis_fit_mode(analysis) == "Global"
    assert read_headline(analysis).n_residues > 0


def test_restored_run_shows_its_own_chi2(run):
    """The columns can be those of the run that was replaced."""
    expected = json.loads((run / "results.json").read_text())["global"]["chi2_red"]
    assert read_headline(_analysis(run, summary_redchi=99.0)).chi2_red == expected


def test_results_without_a_bundle_are_still_read(run):
    shutil.rmtree(run / "results")
    (run / "results.json").write_text(json.dumps({"peak_results": [{"redchi": 1.0}, {"redchi": 3.0}, {}]}))
    assert read_headline(_analysis(run)).chi2_red == 2.0


def test_oversized_results_of_an_old_bundle_are_not_parsed(run, monkeypatch):
    shutil.rmtree(run / "results")
    monkeypatch.setattr(headline_module, "MAX_RESULTS_BYTES", 10)
    monkeypatch.setattr(headline_module, "_from_results", lambda data: pytest.fail("parsed the file"))
    assert read_headline(_analysis(run, summary_redchi=1.5, summary_n_residues=29)).chi2_red == 1.5
