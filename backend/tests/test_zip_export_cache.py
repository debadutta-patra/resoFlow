"""The ZIP archive takes its PDF from the report cache of the results bundle."""

import io
import json
import shutil
import zipfile
from pathlib import Path

import pytest

from app.services.export import zip_export
from app.services.export.zip_export import stream_analysis_zip
from app.services.fitting.sdm_runner import NOE_THRESHOLD_UNSET
from app.services.path_auth import PathAccessDeniedError
from app.services.reporting.model import build_report_model
from app.services.reporting.render import build_report_context
from app.services.reporting.report_generator import ReportBuilder
from app.services.results_bundle.artifacts import get_or_render_artifact, render_key

FIXTURES = Path(__file__).parent / "fixtures" / "chemex_trees"


@pytest.fixture
def run_dir(tmp_path):
    """A finished run with a results bundle, in the layout of a project."""
    run = tmp_path / "project" / "cest_fitting" / "11111111-aaaa"
    shutil.copytree(FIXTURES / "single_step", run / "Output")
    (run / "results").mkdir()
    (run / "results" / "manifest.json").write_text(json.dumps({"artifacts": {}}))
    return run


@pytest.fixture
def renders(monkeypatch):
    """Replace the slow rendering; one entry per PDF made, with the residues it leaves out."""
    made = []

    def render_pdf(self):
        made.append(list(self.model.excluded_residues or []))
        return io.BytesIO(b"%PDF " + str(len(made)).encode())

    monkeypatch.setattr(ReportBuilder, "render_pdf", render_pdf)
    return made


def _export(run, **options):
    data = b"".join(stream_analysis_zip(run, "demo", "CEST", **options))
    archive = zipfile.ZipFile(io.BytesIO(data))
    assert archive.testzip() is None
    return data, archive


def _report(archive):
    return archive.read(next(n for n in archive.namelist() if n.endswith("/report.pdf")))


def test_uses_the_pdf_prepared_after_the_fit(run_dir, renders):
    # As prebuild_artifacts_task calls it
    prepared = get_or_render_artifact(run_dir=run_dir, kind="report", analysis_name="demo", analysis_type="CEST")
    first, archive = _export(run_dir)
    second, _ = _export(run_dir)
    assert _report(archive) == prepared.read_bytes()
    assert first == second
    assert len(renders) == 1


def test_first_export_fills_the_cache(run_dir, renders):
    _export(run_dir)
    _export(run_dir)
    assert len(renders) == 1


def test_new_fit_gets_a_new_pdf(run_dir, renders):
    _, before = _export(run_dir)
    # Written by a worker, so nothing tells this process
    next((run_dir / "Output").rglob("*.toml")).write_text("# fitted again\n")
    _, after = _export(run_dir)
    assert len(renders) == 2
    assert _report(before) != _report(after)


def test_leaves_out_the_excluded_residues(run_dir, renders):
    _export(run_dir)
    _export(run_dir, excluded_residues=["14N"])
    assert renders == [[], ["14N"]]


def test_renders_directly_when_the_cache_cannot_be_written(run_dir, renders, monkeypatch):
    def read_only(*args, **kwargs):
        raise OSError(30, "Read-only file system")

    monkeypatch.setattr(zip_export, "get_or_render_artifact", read_only)
    _, archive = _export(run_dir)
    assert _report(archive) == b"%PDF 1"


def test_without_a_bundle_nothing_is_written_to_the_run(run_dir, renders):
    shutil.rmtree(run_dir / "results")
    _, archive = _export(run_dir)
    assert _report(archive) == b"%PDF 1"
    assert not (run_dir / "results").exists()


def test_refuses_a_cached_pdf_that_links_out_of_the_project(run_dir, renders, tmp_path):
    prepared = get_or_render_artifact(run_dir=run_dir, kind="report", analysis_name="demo", analysis_type="CEST")
    secret = tmp_path / "secret.pdf"
    secret.write_bytes(b"secret")
    prepared.unlink()
    prepared.symlink_to(secret)
    with pytest.raises(PathAccessDeniedError):
        _export(run_dir)


def test_compressed_files_are_stored(run_dir, renders):
    _, archive = _export(run_dir)
    for info in archive.infolist():
        stored = info.filename.endswith((".npz", ".pdf", ".png"))
        assert info.compress_type == (zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED)


def test_report_button_shares_the_key_of_the_background_task():
    """The marker for "no cutoff given" is an object, whose text differs in every process."""
    assert render_key("fp", "report", noe_threshold=NOE_THRESHOLD_UNSET) == render_key("fp", "report")
    assert render_key("fp", "report", noe_threshold=0.65) != render_key("fp", "report")


def test_multi_step_report_draws_only_the_figures_of_the_steps(monkeypatch):
    from app.services.reporting import render

    drawn = []
    monkeypatch.setattr(render, "build_profile_curves", lambda source, **k: drawn.append(source) or [])
    monkeypatch.setattr(render, "build_detailed_residues", lambda *a, **k: [])
    monkeypatch.setattr(render, "build_statistics_data", lambda *a: None)
    model = build_report_model(FIXTURES / "multi_step", "demo", "CEST", use_cache=False)
    context = build_report_context(model)
    assert len(model.steps) > 1
    assert [step["name"] for step in context["steps_data"]] == [step.step_name for step in model.steps]
    assert drawn == [step.residues for step in model.steps]
