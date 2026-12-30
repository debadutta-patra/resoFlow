# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Reports and archives say how resoFlow processed the spectra behind an analysis."""

from __future__ import annotations

import io
import json
import shutil
import zipfile
from pathlib import Path

import pytest

from app import models
from app.services.processing.records import _record, spectra_processing
from app.services.results_bundle.artifacts import render_key
from tests.processing_forms import CONVERSION, PROCESSING, SPLIT
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401
from tests.test_processing_api import env  # noqa: F401

FIT = Path(__file__).parent / "fixtures" / "chemex_trees" / "single_step"


def _spectrum(env, name: str, **conversion) -> dict:  # noqa: F811
    run = env.create()
    env.call(
        "POST", f"/{run}/convert", 202,
        conversion={**CONVERSION, **conversion.pop("form", {})}, **conversion,
    )  # fmt: skip
    env.work()
    env.process(run, x={**PROCESSING["x"], "p0": "35.0"})
    env.work()
    return env.call("POST", f"/{run}/register", 201, name=name)


@pytest.fixture()
def analysis(env):  # noqa: F811
    """A finished CEST fit of three spectra, one of which was added as a file."""
    hn, *others = CONVERSION["dims"]
    spectra = [
        _spectrum(env, "25 Hz <b>"),
        _spectrum(env, "50 Hz", form={"dims": [{**hn, "carPpm": 4.7}, *others]}),
    ]
    project = env.base.removesuffix("/processing")
    file = {"name": "Old", "file_path": spectra[0]["file_path"], "file_type": "nmrpipe"}
    spectra.append(env.call("POST", f"{project}/spectra", 200, **file))
    made = env.call("POST", f"{project}/analysis", 200, name="Fit", analysis_type="CEST")
    run_dir = env.project_dir / "cest_fitting" / made["analysis_uuid"]
    shutil.copytree(FIT, run_dir)
    (run_dir / "config.json").write_text(json.dumps({"spectrum_ids": [s["id"] for s in spectra]}))
    with env.session() as db:
        db.query(models.Analysis).filter_by(analysis_uuid=made["analysis_uuid"]).update(
            {"status": "COMPLETED"}
        )
        db.commit()
    return made["analysis_uuid"], run_dir, spectra


def _records(env, uuid, run_dir):  # noqa: F811
    with env.session() as db:
        found = db.query(models.Analysis).filter_by(analysis_uuid=uuid).one()
        return spectra_processing(db, found, run_dir)


def test_records_cover_what_resoflow_processed(env, analysis):  # noqa: F811
    uuid, run_dir, spectra = analysis
    first, second = _records(env, uuid, run_dir)
    assert first["spectrum"] == "25 Hz <b>" and first["planes"] == 4
    assert first["experiment"].endswith("/10") and first["experiment"].count("/") == 1
    assert first["carriers"] == "Water at 298.15 K" and second["carrier_source"] == "hand"
    assert (first["x"]["label"], first["y"]["label"]) == ("HN", "15N")
    assert first["x"]["p0"] == "35.0" and first["x"]["window"].startswith("SP ")
    assert "p0 35.0" in first["scripts"]["nmrproc.com"]
    assert spectra[0]["processing_run_uuid"] == first["run_uuid"]
    assert spectra[2]["processing_run_uuid"] is None

    # Without a list of its own, the analysis is asked for its spectra.
    (run_dir / "config.json").write_text("not json")
    assert _records(env, uuid, run_dir) == []


def test_a_phase_found_by_nmrpipe_is_reported_as_a_number(env):  # noqa: F811
    run = env.create()
    env.convert(run)
    env.work()
    env.process(run, x={**PROCESSING["x"], "p0": "Auto"})
    env.work()
    spectrum = env.call("POST", f"/{run}/register", 201, name="Auto")
    with env.session() as db:
        record = _record(db.get(models.Spectrum, spectrum["id"]))
    assert (record["x"]["p0"], record["x"]["p0_source"]) == ("-98.0", "nmrpipe")
    assert record["y"]["p0_source"] == "form"
    assert record["values"]["auto_p0"] == -98.0


def test_experiments_split_from_one_2d_are_named(env, analysis):  # noqa: F811
    uuid, run_dir, spectra = analysis
    with env.session() as db:
        run = db.get(models.Spectrum, spectra[0]["id"]).processing_run
        hn, _, nitrogen = CONVERSION["dims"]
        conversion = {**CONVERSION, "dims": [hn, nitrogen], "interleave": SPLIT}
        run.recipe = {**run.recipe, "conversion": conversion, "planes": 2}
        db.commit()
    first, second = _records(env, uuid, run_dir)
    assert first["interleaved"] == ["NONOE", "NOE"] and second["interleaved"] is None
    assert first["y"]["label"] == "15N"


def test_spectral_density_mapping_reports_its_sources(env):  # noqa: F811
    spectrum = _spectrum(env, "R1 delays")
    with env.session() as db:
        project = db.query(models.Project).filter_by(name="P").one()
        source = models.Analysis(name="R1", analysis_type="R1", project_id=project.id)
        source.spectra = [db.get(models.Spectrum, spectrum["id"])]
        db.add(source)
        db.flush()
        sdm = models.Analysis(
            name="SDM", analysis_type="SDM", project_id=project.id,
            parameters=json.dumps({"source_r1_analysis_uuid": source.analysis_uuid}),
        )  # fmt: skip
        db.add(sdm)
        db.flush()
        assert [r["spectrum"] for r in spectra_processing(db, sdm, env.project_dir)] == ["R1 delays"]


def test_report_and_archive_name_nmrpipe(env, analysis):  # noqa: F811
    uuid, run_dir, _ = analysis
    base = env.base.removesuffix("/processing") + f"/analysis/{uuid}"
    page = env.get(f"{base}/report.html").text
    assert "Spectrum Processing" in page and "Delaglio" in page and "NMRPipe 1.2.3" in page
    assert "25 Hz &lt;b&gt;" in page and "25 Hz <b>" not in page
    assert "same source" in page  # one was entered by hand

    archive = zipfile.ZipFile(io.BytesIO(env.get(f"{base}/export").content))
    name = next(n for n in archive.namelist() if n.endswith("/spectra_processing.json"))
    document = json.loads(archive.read(name))
    assert [s["spectrum"] for s in document["spectra"]] == ["25 Hz <b>", "50 Hz"]
    assert document["spectra"][0]["values"]["processing"]["x"]["p0"] == "35.0"
    assert str(env.project_dir) not in archive.read(name).decode()


def test_the_cached_report_follows_the_record():
    plain = render_key("f", "report")
    assert render_key("f", "report", spectra_processing=[]) == plain
    first = render_key("f", "report", spectra_processing=[{"spectrum": "a"}])
    assert first not in (plain, render_key("f", "report", spectra_processing=[{"spectrum": "b"}]))
