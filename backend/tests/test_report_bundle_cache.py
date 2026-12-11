"""Reports built from a cached results bundle, and concurrent ingests of one run.

Regression for an interactive report that failed with "list indices must be integers
or slices, not tuple": the cached report_model.json stores resampling replicates as
JSON lists, and report code slices them column-wise.
"""

import json
import multiprocessing
import shutil
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from app.services.reporting.model import (
    REPORT_MODEL_SCHEMA_VERSION,
    ReportModel,
    build_report_model,
    resampled_from_dict,
)
from app.services.reporting.render import build_kinetic_data, render_html
from app.services.results_bundle.ingest import ingest_results
from app.services.results_bundle.fingerprint import compute_bundle_fingerprint
from app.services.results_bundle.store import get_etag, is_bundle_valid

FIXTURE = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "cest_step_grid"


def _ingested_copy(tmp_path: Path) -> Path:
    run = tmp_path / "run"
    shutil.copytree(FIXTURE, run)
    ingest_results(run, analysis_uuid="u")
    assert (run / "results" / "report_model.json").is_file()
    return run


def test_resampled_from_dict_restores_arrays():
    restored = resampled_from_dict(
        {"MCMC": {"parameter_names": ["[PB]", "[KEX_AB]"], "replicates": [[0.1, 100.0], [0.2, 200.0]], "chisqr": [1.0, 2.0], "is_mcmc": True}}
    )
    reps = restored["MCMC"]["replicates"]
    assert isinstance(reps, np.ndarray) and reps.shape == (2, 2)
    assert list(reps[:, 1]) == [100.0, 200.0]
    assert isinstance(restored["MCMC"]["chisqr"], np.ndarray)
    assert restored["MCMC"]["is_mcmc"] is True
    assert resampled_from_dict(None) == {}


def test_kinetic_plot_from_deserialized_model():
    model = ReportModel.from_dict(
        {
            "analysis_name": "x",
            "resampled": {
                "MCMC": {
                    "parameter_names": ["[PB]", "[KEX_AB]"],
                    "replicates": [[0.05 + 0.001 * i, 300.0 + i] for i in range(50)],
                }
            },
        }
    )
    assert build_kinetic_data(model) is not None


def test_report_renders_from_cached_bundle(tmp_path):
    run = _ingested_copy(tmp_path)
    model = build_report_model(analysis_dir=run, analysis_name="cached", analysis_type="CEST")
    for resampled in [model.resampled, *(s.resampled for s in model.steps)]:
        for entry in resampled.values():
            assert isinstance(entry["replicates"], np.ndarray)
    assert "<html" in render_html(model, style="screen").lower()


def test_concurrent_ingests_of_one_run_all_succeed(tmp_path):
    run = tmp_path / "run"
    shutil.copytree(FIXTURE, run)
    with ProcessPoolExecutor(max_workers=3, mp_context=multiprocessing.get_context("spawn")) as pool:
        results = [f.result() for f in [pool.submit(ingest_results, str(run), "u") for _ in range(3)]]
    assert all(r["status"] == "complete" for r in results)
    assert is_bundle_valid(run)
    assert not (run / "results.tmp").exists()
    assert not (run / "results.old").exists()


def test_queued_duplicate_ingest_reuses_current_bundle(tmp_path):
    run = _ingested_copy(tmp_path)
    manifest = (run / "results" / "manifest.json").read_text()
    meta = ingest_results(run, analysis_uuid="u", skip_if_current=True)
    assert meta["status"] == "complete" and meta.get("reused") is True
    assert meta["summary_n_residues"] > 0
    assert (run / "results" / "manifest.json").read_text() == manifest  # not rebuilt


def test_damaged_bundle_is_invalid_and_rebuilt(tmp_path):
    run = _ingested_copy(tmp_path)
    (run / "results" / "summary.json").unlink()  # what the ingest race left behind
    (run / "results" / "results.sqlite").unlink()
    assert not is_bundle_valid(run)
    meta = ingest_results(run, analysis_uuid="u", skip_if_current=True)
    assert "reused" not in meta
    assert is_bundle_valid(run)


def test_cached_model_from_before_the_schema_version_is_ignored(tmp_path):
    """A report_model.json written before the schema carried experiments must not
    satisfy the cache. The interactive report otherwise draws a profile with axes
    and anchors but no curve, and ingest kept re-storing it."""
    run = _ingested_copy(tmp_path)
    cached = json.loads((run / "results" / "report_model.json").read_text())
    stale = {"analysis_name": cached["analysis_name"], "analysis_type": "CEST", "residues": []}
    (run / "results" / "report_model.json").write_text(json.dumps(stale))

    model = build_report_model(analysis_dir=run, analysis_name="cached", analysis_type="CEST")
    assert len(model.residues) == 3  # rebuilt, not the empty cache


def test_current_cached_model_is_still_used(tmp_path):
    run = _ingested_copy(tmp_path)
    cached = json.loads((run / "results" / "report_model.json").read_text())
    assert cached["model_schema"] == REPORT_MODEL_SCHEMA_VERSION
    model = build_report_model(analysis_dir=run, analysis_name="cached", analysis_type="CEST")
    assert len(model.residues) == len(cached["residues"])


def test_ingest_replaces_a_stale_report_model(tmp_path):
    """Ingest runs while the bundle it replaces is still on disk."""
    run = _ingested_copy(tmp_path)
    (run / "results" / "report_model.json").write_text(
        json.dumps({"analysis_name": "stale", "analysis_type": "CEST", "residues": []})
    )
    ingest_results(run, analysis_uuid="u", analysis_type="CEST")

    stored = json.loads((run / "results" / "report_model.json").read_text())
    assert stored["model_schema"] == REPORT_MODEL_SCHEMA_VERSION
    assert len(stored["residues"]) == 3


def test_etag_ignores_a_manifest_from_an_older_parser(tmp_path):
    run = _ingested_copy(tmp_path)
    manifest_path = run / "results" / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    # A manifest from the old parser carries a fingerprint computed with it;
    # serving that ETag lets a browser answer 304 with the stale report.
    manifest["parser_version"] = "2026.9.2-p2"
    manifest["fingerprint"] = "fingerprint-from-the-old-parser"
    manifest_path.write_text(json.dumps(manifest))

    etag = get_etag(run)
    assert etag != '"fingerprint-from-the-old-parser"'
    assert etag == f'"{compute_bundle_fingerprint(run, use_cache=False)}"'
