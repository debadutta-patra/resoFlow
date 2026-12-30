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

"""The processing API from raw folder to spectrum, with stand-ins for spex and NMRPipe."""

from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path

import httpx
import numpy as np
import pytest

from app import database, models
from app.routers import processing_viewer
from app.services.path_auth import NEUTRAL_DENIED_MESSAGE
from app.services.processing import engine, runs
from app.services.processing.errors import ProcessingError
from app.services.processing.tasks import run_processing_stage_task
from tests.bruker_pseudo3d import write_interleaved, write_pseudo3d
from tests.processing_forms import CONVERSION, INTERLEAVED, PROCESSING, SPLIT
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401
from tests.test_processing_values import _with, _write_spectrum

PLANES = 4


class FakeSpex:
    """What the API uses of spex-server, with its real answers for the synthetic data."""

    form = CONVERSION
    version = "0.1.0"

    def __init__(self, root: Path):
        self.root = Path(root)

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        pass

    def inspect_conversion(self, calibration, temperature):
        return self.form

    def conversion_script(self, spec):
        return f"#!/bin/csh\n# {spec['output']}\n"

    def processing_defaults(self, fid):
        return PROCESSING

    def processing_script(self, params):
        return f"#!/bin/csh\n# p0 {params['x']['p0']}\n"

    def health(self):
        return {"status": "ok", "version": self.version, "access": "view"}

    def open_spectrum(self, path):
        assert (self.root / path).is_file()
        return {"id": "s1-1", "path": path, "dims": 3}

    def read_spectrum(self, path, part, query=None, body=None):
        headers = {"content-type": "application/octet-stream", "x-dim-x": "64", "server": "spex"}
        return httpx.Response(200, headers=headers, content=f"{part} {query or body}".encode())


def fake_script(stage, run_dir, run_uuid, task_id, log, should_stop):
    log.write(b"NMRPipe installation 1.2.3\nworking\n")
    script = run_dir / "nmrproc.com"
    if stage == "process" and "p0 Auto" in script.read_text():
        log.write(b"Auto-Phase ...\n\nAuto-Phase xP0: -98.0\n\n")
    log.flush()
    if stage == "convert":
        for i in range(1, PLANES + 1):
            (run_dir / "fid" / f"test{i:03d}.fid").write_bytes(b"x" * 4096)
    else:
        data = np.random.default_rng(0).normal(0, 1, (PLANES, 32, 64))
        data[:, 10, 20] = 500
        _write_spectrum(run_dir / "spectrum.ft2", data)
    return 0


@pytest.fixture(params=["multi_user", "single_user"])
def env(request, multi_user_env, monkeypatch):  # noqa: F811
    """A project of alice, and raw data in her read-only archive. Jobs wait in ``queue``."""
    monkeypatch.setenv("RESOFLOW_PATH_SCOPING_MODE", request.param)
    monkeypatch.setenv("RESOFLOW_ENABLE_PROCESSING", "true")
    monkeypatch.setattr(runs, "SpexServer", FakeSpex)
    monkeypatch.setattr(processing_viewer, "SpexServer", FakeSpex)
    monkeypatch.setattr(engine, "run_script", fake_script)

    def get_db():
        session = multi_user_env["Session"]()
        try:
            yield session
        finally:
            session.close()

    monkeypatch.setattr(database, "get_db", get_db)
    queue = []
    monkeypatch.setattr(
        run_processing_stage_task,
        "apply_async",
        lambda args, task_id: queue.append((args, task_id)),
    )

    layout, client = multi_user_env["layout"], multi_user_env["client"]
    raw = write_pseudo3d(
        layout["alice_archive"] / "10",
        planes=PLANES,
        lists={"vdlist": "10m\n20m\n40m\n80m\n", "fq3list": "bf ppm\n110\n111\n112\n"},
    )
    headers = multi_user_env["headers"](multi_user_env["alice"])
    (layout["alice_ws"] / "p").mkdir()
    (layout["bob_ws"] / "p").mkdir()
    project = client.post(
        "/api/projects",
        json={"name": "P", "local_directory_path": str(layout["alice_ws"] / "p")},
        headers=headers,
    ).json()

    class Env:
        mode = request.param
        session = multi_user_env["Session"]
        users = multi_user_env
        base = f"/api/projects/{project['project_uuid']}/processing"
        project_dir = Path(project["local_directory_path"])
        source = raw

        @staticmethod
        def call(method, path="", /, status=None, user=None, **body):
            auth = multi_user_env["headers"](multi_user_env[user]) if user else headers
            url = path if path.startswith("/api") else Env.base + path
            response = client.request(
                method, url, headers=auth, **({"json": body} if body else {})
            )
            if status is not None:
                assert response.status_code == status, response.text
            return response.json() if response.content else None

        @staticmethod
        def get(url):
            response = client.get(url, headers=headers)
            assert response.status_code == 200, response.text
            return response

        @staticmethod
        def work():
            """Do what the worker would do with everything queued."""
            while queue:
                args, task_id = queue.pop(0)
                run_processing_stage_task.apply(args=args, task_id=task_id).get()

        @staticmethod
        def create(**changes):
            body = {"name": "CEST 25 Hz", "source_path": str(raw), **changes}
            return Env.call("POST", status=201, **body)["run_uuid"]

        @staticmethod
        def folder(run):
            return Env.project_dir / "processing" / run

        @staticmethod
        def convert(run, status=202, **changes):
            return Env.call("POST", f"/{run}/convert", status, conversion={**CONVERSION, **changes})

        @staticmethod
        def process(run, status=202, **changes):
            return Env.call("POST", f"/{run}/process", status, processing={**PROCESSING, **changes})

        @staticmethod
        def processed():
            run = Env.create()
            Env.convert(run)
            Env.work()
            Env.process(run)
            Env.work()
            assert Env.call("GET", f"/{run}")["status"] == "COMPLETED"
            return run

    Env.queue = queue
    return Env


def test_disabled_by_default(env, monkeypatch):
    monkeypatch.delenv("RESOFLOW_ENABLE_PROCESSING")
    assert "RESOFLOW_ENABLE_PROCESSING" in env.call("GET", status=404)["detail"]
    capabilities = env.call("GET", "/api/capabilities")
    assert capabilities["features"]["processing"] is False


def test_raw_folder_becomes_a_spectrum(env):
    run = env.create()
    detail = env.call("GET", f"/{run}", 200)
    assert (detail["stage"], detail["status"]) == ("staged", "COMPLETED")
    assert detail["recipe"]["carriers"] == {"calibration": "h2o", "temperature": None}
    assert sorted(p.name for p in env.folder(run).iterdir()) == [
        "acqu2s", "acqu3s", "acqus", "fq3list", "recipe.json", "ser", "vdlist",
    ]  # fmt: skip
    assert env.call("POST", f"/{run}/conversion-defaults", 200, calibration="o1") == CONVERSION
    env.call("GET", f"/{run}/processing-defaults", 409)

    assert env.convert(run)["status"] == "PENDING"
    env.work()
    detail = env.call("GET", f"/{run}", 200)
    assert (detail["stage"], detail["status"]) == ("convert", "COMPLETED")
    assert detail["nmrpipe_version"] == "1.2.3" and detail["spex_version"] == "0.1.0"
    assert "scripts" not in detail["recipe"]

    # Phases are adjusted by processing again.
    for p0 in ("0.0", "35.0"):
        env.process(run, x={**PROCESSING["x"], "p0": p0})
        env.work()
    scripts = env.call("GET", f"/{run}/scripts", 200)
    assert "p0 35.0" in scripts["nmrproc.com"] and "spectrum.ft2" in scripts["join.com"]
    log = env.call("GET", f"/{run}/log?offset=27", 200)
    assert log["text"] == "working\n"
    assert env.call("GET", f"/{run}/log?offset={log['next_offset']}")["text"] == ""

    spectrum = env.call(
        "POST", f"/{run}/register", 201, name="R1", experiment_type="T1", list_file="vdlist"
    )
    assert spectrum["b0"] == pytest.approx(600.262821222)
    assert spectrum["file_path"] == str(env.folder(run) / "spectrum.ft2")
    assert np.loadtxt(spectrum["vdlist_path"]) == pytest.approx([0.01, 0.02, 0.04, 0.08])

    left = {p.name for p in env.folder(run).iterdir()}
    assert not left & {"ser", "fid", "ft"} and {"recipe.json", "run.log"} <= left
    recipe = json.loads((env.folder(run) / "recipe.json").read_text())
    assert recipe["processing"]["x"]["p0"] == "35.0" and recipe["series"]["file"] == "vdlist"
    index = json.loads((env.project_dir / "project.json").read_text())
    assert index["spectra_files"] == [f"spectrum_{spectrum['spectrum_uuid']}.json"]

    env.convert(run, 409)
    env.call("POST", f"/{run}/register", 409, name="again")
    env.call("DELETE", f"/{run}", 409)
    env.call("DELETE", f"{env.base[: -len('/processing')]}/spectra/{spectrum['spectrum_uuid']}", 200)
    env.call("DELETE", f"/{run}", 204)
    assert not env.folder(run).exists()


def test_reference_planes_must_be_confirmed(env):
    run = env.processed()
    lists = {item["file"]: item for item in env.call("GET", f"/{run}")["lists"]}
    assert lists["fq3list"]["reference_planes"] == 1 and lists["fq3list"]["needs_confirmation"]
    assert not lists["vdlist"]["needs_confirmation"]
    body = {"name": "CEST", "experiment_type": "CEST", "list_file": "fq3list", "b1": 25.0}
    refused = env.call("POST", f"/{run}/register", 409, **body)
    assert "reference" in refused["detail"]
    env.call("POST", f"/{run}/register", 400, name="x", experiment_type="CEST", list_file="vdlist")
    env.call("POST", f"/{run}/register", 400, name="x", experiment_type="CEST", list_file="ser")
    spectrum = env.call("POST", f"/{run}/register", 201, **body, confirm_list=True)
    assert Path(spectrum["f3list_path"]).read_text() == "110\n111\n112\n"


def _again(env, run, **process):
    """Process the raw data of a finished run again, as its button does."""
    old = env.call("GET", f"/{run}")
    again = env.create(name=old["name"], source_path=old["source_path"], values_from=run, start=True)
    env.work()
    if process:
        env.process(again, **process)
        env.work()
    return again


def test_processing_again_replaces_the_spectrum_and_keeps_its_settings(env):
    first = env.processed()
    assert env.call("GET", f"/{first}")["replaceable"] == []
    body = {"name": "CEST", "experiment_type": "CEST", "list_file": "fq3list", "confirm_list": True}
    old = env.call("POST", f"/{first}/register", 201, **body, b1=25)
    project = env.base.removesuffix("/processing")
    with env.session() as db:  # peaks were picked, moved and fitted
        db.query(models.Spectrum).filter_by(spectrum_uuid=old["spectrum_uuid"]).update(
            {"is_fitted": True, "results_json_path": "/x.json", "peaktable_json_path": "/p.json",
             "excluded_residues": ["23"]}
        )  # fmt: skip
        db.commit()

    run = _again(env, first, x={**PROCESSING["x"], "p0": "35.0"})
    (choice,) = env.call("GET", f"/{run}")["replaceable"]
    assert choice["spectrum_uuid"] == old["spectrum_uuid"] and choice["obstacle"] is None
    assert choice["is_fitted"] and choice["b1"] == 25
    env.call("POST", f"/{run}/replace-spectrum", 404, spectrum_uuid="other")
    new = env.call("POST", f"/{run}/replace-spectrum", 200, spectrum_uuid=old["spectrum_uuid"])

    changed = {k for k in old if old[k] != new[k]}
    assert changed <= {
        "file_path", "f3list_path", "processing_run_uuid", "excluded_residues", "peaktable_json_path",
    }  # fmt: skip
    assert new["file_path"] == str(env.folder(run) / "spectrum.ft2")
    assert new["processing_run_uuid"] == run and new["excluded_residues"] == ["23"]
    assert new["is_fitted"] is False and new["results_json_path"] is None
    assert new["peaktable_json_path"] == "/p.json"
    recipe = json.loads((env.folder(run) / "recipe.json").read_text())
    assert recipe["series"]["file"] == "fq3list" and recipe["processing"]["x"]["p0"] == "35.0"
    assert not (env.folder(run) / "ser").exists()

    # The old run is free now, and nothing of the spectrum was left in its folder.
    text = Path(new["f3list_path"]).read_text()
    assert [r["in_project"] for r in env.call("GET")] == [True, False]
    env.call("DELETE", f"/{first}", 204)
    assert Path(new["f3list_path"]).read_text() == text
    env.call("DELETE", f"/{run}", 409)
    (listed,) = env.call("GET", project)["spectra"]
    assert listed["file_path_exists"]
    env.call("POST", f"/{run}/replace-spectrum", 409, spectrum_uuid=old["spectrum_uuid"])


def test_a_spectrum_in_use_is_not_replaced(env):
    first = env.processed()
    old = env.call("POST", f"/{first}/register", 201, name="CEST", experiment_type="CEST")
    run = _again(env, first)
    project = env.base.removesuffix("/processing")
    url, body = f"/{run}/replace-spectrum", {"spectrum_uuid": old["spectrum_uuid"]}

    def refused(reason):
        assert reason in env.call("GET", f"/{run}")["replaceable"][0]["obstacle"]
        assert reason in env.call("POST", url, 409, **body)["detail"]

    with env.session() as db:
        project_id = db.query(models.Project).filter_by(name="P").one().id
        db.add(models.Job(project_id=project_id, spectrum_id=old["id"], status="RUNNING"))
        db.commit()
    refused("being fitted")
    with env.session() as db:
        db.query(models.Job).update({"status": "COMPLETED"})
        db.commit()

    # One analysis names its spectra in its configuration, the other in the database.
    made = env.call("POST", f"{project}/analysis", 200, name="Exchange", analysis_type="CEST")
    folder = env.project_dir / "cest_fitting" / made["analysis_uuid"]
    folder.mkdir(parents=True)
    (folder / "config.json").write_text(json.dumps({"spectrum_ids": [old["id"]]}))
    refused("“Exchange”")
    (folder / "config.json").write_text(json.dumps({"spectrum_ids": []}))
    with env.session() as db:
        relaxation = models.Analysis(name="R1", analysis_type="R1", project_id=project_id)
        relaxation.spectra = [db.get(models.Spectrum, old["id"])]
        db.add(relaxation)
        db.commit()
    refused("“R1”")

    # It can still be added beside the old one.
    new = env.call("POST", f"/{run}/register", 201, name="CEST 2")
    spectra = env.call("GET", project)["spectra"]
    assert {s["file_path"] for s in spectra} == {old["file_path"], new["file_path"]}


def test_only_spectra_of_the_same_data_and_planes_can_be_replaced(env, tmp_path):
    first = env.processed()
    old = env.call("POST", f"/{first}/register", 201, name="CEST")
    run = _again(env, first)
    with env.session() as db:
        other = db.query(models.ProcessingRun).filter_by(run_uuid=first).one()
        source, other.recipe = other.source_path, {**other.recipe, "planes": 5}
        db.commit()
    assert "5 planes" in env.call("GET", f"/{run}")["replaceable"][0]["obstacle"]
    with env.session() as db:
        other = db.query(models.ProcessingRun).filter_by(run_uuid=first).one()
        other.source_path = source + "0"
        db.commit()
    assert env.call("GET", f"/{run}")["replaceable"] == []
    env.call("POST", f"/{run}/replace-spectrum", 404, spectrum_uuid=old["spectrum_uuid"])


def test_carrier_is_the_one_the_list_refers_to(env):
    """O3/BF3, not the carrier calculated from water that the axis of the spectrum has."""
    run = env.create()
    assert env.call("GET", f"/{run}")["recorded_carrier"] is None  # axes not known yet
    env.convert(run)
    assert env.call("GET", f"/{run}")["recorded_carrier"] == pytest.approx(118.0165, abs=1e-4)
    env.work()
    (env.folder(run) / "acqus").write_text("##$SFO3= 60.83097821\n##$SFO1= 1.2.3\n")
    assert env.call("GET", f"/{run}")["recorded_carrier"] is None


def test_phases_found_include_those_already_applied(env):
    run = env.create()
    env.call("POST", f"/{run}/find-phases", 409)
    env.convert(run)
    env.work()
    env.call("POST", f"/{run}/find-phases", 409)
    found = []
    for p0 in ("0.0", "35.0"):
        env.process(run, x={**PROCESSING["x"], "p0": p0, "p1": "12"})
        env.call("POST", f"/{run}/find-phases", 409)  # not from a spectrum being replaced
        env.work()
        found.append(env.call("POST", f"/{run}/find-phases", 200))
    # The stand-in always writes the same spectrum.
    assert found[1]["x"]["p0"] - found[0]["x"]["p0"] == pytest.approx(35)
    assert found[0]["x"]["p1"] == 12 and found[0]["y"] == found[1]["y"]
    assert env.call("GET", f"/{run}")["recipe"]["processing"]["x"]["p0"] == "35.0"
    env.call("POST", f"/{run}/register", 201, name="x")
    env.call("POST", f"/{run}/find-phases", 409)


def test_the_phase_nmrpipe_finds_is_kept_with_the_run(env, monkeypatch):
    run = env.create()
    env.convert(run)
    env.work()
    auto = {"x": {**PROCESSING["x"], "p0": "Auto"}, "autophase": {"mode": "rms"}}
    env.process(run, **auto)
    assert env.call("GET", f"/{run}")["recipe"]["auto_p0"] is None
    env.work()
    recipe = env.call("GET", f"/{run}")["recipe"]
    assert (recipe["processing"]["x"]["p0"], recipe["auto_p0"]) == ("Auto", -98.0)
    assert recipe["processing"]["autophase"]["mode"] == "rms"
    assert json.loads((env.folder(run) / "recipe.json").read_text())["auto_p0"] == -98.0
    applied = env.call("POST", f"/{run}/find-phases", 200)["x"]["p0"]

    env.process(run, x={**PROCESSING["x"], "p0": "-98"})
    env.work()
    assert env.call("GET", f"/{run}")["recipe"]["auto_p0"] is None
    assert env.call("POST", f"/{run}/find-phases", 200)["x"]["p0"] == pytest.approx(applied)

    def silent(stage, run_dir, *args):
        (run_dir / "nmrproc.com").write_text("")
        return fake_script(stage, run_dir, *args)

    monkeypatch.setattr(engine, "run_script", silent)
    env.process(run, **auto)
    env.work()
    detail = env.call("GET", f"/{run}")
    assert detail["status"] == "FAILED" and "did not find a phase" in detail["error_message"]


def test_viewer_shows_the_fids_until_the_spectrum_is_added(env):
    run = env.create()
    viewer = f"/{run}/viewer/api/v1"
    open_it = ("POST", f"{viewer}/spectra/open")
    fids = "fid/test%03d.fid"
    env.call(*open_it, 409, path=fids)
    env.convert(run)
    env.call(*open_it, 409, path=fids)  # nothing half written
    env.work()
    assert env.call("GET", f"{viewer}/health", 200)["access"] == "view"
    # The stand-in for spex wants a real name, where spex takes the series.
    (env.folder(run) / fids).write_bytes(b"x")
    assert env.call(*open_it, 200, path=fids)["id"] == f"{run}-fid"
    env.get(f"{env.base}{viewer}/spectra/{run}-fid/plane?z=1")
    env.call("GET", f"{viewer}/spectra/{run}/plane", 409)
    env.process(run)
    env.call(*open_it, 200, path=fids)
    env.work()
    env.call("POST", f"/{run}/register", 201, name="x")
    env.call(*open_it, 409, path=fids)


def test_scripts_cannot_be_sent(env):
    run = env.create()
    env.call("POST", f"/{run}/convert", 422, conversion=CONVERSION, script="touch MARK")
    env.convert(run, 422, script="touch MARK")
    env.call("PUT", f"/{run}/scripts", 405, **{"fid.com": "touch MARK"})
    # A script changed on disk is written again from the stored values.
    env.convert(run)
    env.work()
    (env.folder(run) / "fid.com").write_text("touch MARK")
    env.process(run)
    env.work()
    assert "MARK" not in (env.folder(run) / "fid.com").read_text()


def test_sizes_are_compared_with_the_raw_data(env):
    run = env.create()
    dims = [dict(d) for d in CONVERSION["dims"]]
    dims[1]["n"] = dims[1]["t"] = 5
    assert "stopped early" in env.convert(run, 422, dims=dims)["detail"]
    dims[1]["n"] = dims[1]["t"] = 3
    assert "left out" in env.convert(run, dims=dims)["warnings"][0]


def test_what_is_not_a_pseudo3d_leaves_nothing_behind(env, monkeypatch):
    shutil.copytree(env.source, env.source.parent / "11")
    (env.source.parent / "11" / "acqu2s").unlink()
    for path, status in ((env.source.parent / "11", 400), (env.source.parent / "nope", 400)):
        env.call("POST", status=status, name="x", source_path=str(path))
    for change in ({"nus": {"rows": [[1]]}}, {"tauList": None}):
        monkeypatch.setattr(FakeSpex, "form", {**CONVERSION, **change})
        env.call("POST", status=400, name="x", source_path=str(env.source))
    assert list((env.project_dir / "processing").iterdir()) == []
    assert env.call("GET", status=200) == []


def test_failures_are_reported_and_can_be_repeated(env, monkeypatch):
    run = env.create()

    def fails(stage, run_dir, run_uuid, task_id, log, should_stop):
        log.write(b"bruk2pipe: bad\n")
        return 3

    def writes_nothing(*_args):
        return 0

    def explodes(*_args):
        raise RuntimeError("secret detail")

    def no_image(*_args):
        raise ProcessingError("no image")

    for script, message in (
        (fails, "exit code 3"),
        (writes_nothing, "0 of 4 planes"),
        (explodes, "unexpected error"),
        (no_image, "no image"),
    ):
        monkeypatch.setattr(engine, "run_script", script)
        env.convert(run)
        env.work()
        detail = env.call("GET", f"/{run}")
        assert detail["status"] == "FAILED" and message in detail["error_message"]
        assert "secret" not in detail["error_message"]
        env.process(run, 409)
    monkeypatch.setattr(engine, "run_script", fake_script)
    env.convert(run)
    env.work()
    assert env.call("GET", f"/{run}")["status"] == "COMPLETED"


def test_one_job_at_a_time_and_cancel(env, monkeypatch):
    run = env.create()
    env.convert(run)
    env.convert(run, 409)
    env.call("DELETE", f"/{run}", 409)
    assert env.call("POST", f"/{run}/cancel", 200)["status"] == "CANCELLED"
    env.work()
    assert not (env.folder(run) / "fid").exists()  # the worker left it alone

    def cancelled_meanwhile(stage, run_dir, run_uuid, task_id, log, should_stop):
        assert not should_stop()
        env.call("POST", f"/{run}/cancel", 200)
        assert should_stop()
        fake_script(stage, run_dir, run_uuid, task_id, log, should_stop)
        return 0

    monkeypatch.setattr(engine, "run_script", cancelled_meanwhile)
    env.convert(run)
    env.work()
    assert env.call("GET", f"/{run}")["status"] == "CANCELLED"

    def replaced_meanwhile(*args):
        env.call("POST", f"/{run}/cancel", 200)
        env.convert(run)
        return cancelled_result(*args)

    cancelled_result = fake_script
    monkeypatch.setattr(engine, "run_script", replaced_meanwhile)
    env.convert(run)
    args, task_id = env.queue.pop(0)
    run_processing_stage_task.apply(args=args, task_id=task_id).get()
    assert env.call("GET", f"/{run}")["status"] == "PENDING"  # the newer job's state
    monkeypatch.setattr(engine, "run_script", fake_script)
    env.work()
    assert env.call("GET", f"/{run}")["status"] == "COMPLETED"


def test_viewer_shows_the_finished_spectrum_only(env):
    run = env.create()
    viewer = f"/{run}/viewer/api/v1"
    open_it = ("POST", f"{viewer}/spectra/open")
    env.call(*open_it, 409, path="spectrum.ft2")
    env.convert(run)
    env.work()
    env.process(run)
    env.call(*open_it, 409, path="spectrum.ft2")  # nothing half written
    env.work()

    assert env.call("GET", f"{viewer}/health", 200)["access"] == "view"
    # The id is the run's: spex starts anew for each request.
    assert env.call(*open_it, 200, path="spectrum.ft2")["id"] == run
    assert env.call("GET", f"{viewer}/spectra/{run}", 200)["dims"] == 3
    env.call("DELETE", f"{viewer}/spectra/{run}", 204)
    for path in ("ser", "../other/spectrum.ft2", "/etc/passwd", "fid/test001.fid"):
        env.call(*open_it, 404, path=path)
    env.call("GET", f"{viewer}/spectra/s1-1/plane", 404)
    for method, path in (
        ("GET", "files/com?path=fid.com"), ("GET", "files/list?path="), ("GET", "jobs"),
        ("POST", "jobs"), ("PUT", "files/com?path=fid.com"), ("POST", "conversion/emit"),
        ("GET", "ws"),
    ):  # fmt: skip
        env.call(method, f"{viewer}/{path}", 404, **({"text": "x"} if method != "GET" else {}))
    env.call("POST", f"{viewer}/spectra/{run}/calibrate", 405, x=1)

    client, headers = env.users["client"], env.users["headers"](env.users["alice"])
    plane = client.get(f"{env.base}{viewer}/spectra/{run}/plane?z=2", headers=headers)
    assert plane.content == b"plane z=2" and plane.headers["x-dim-x"] == "64"
    assert plane.headers["cache-control"] == "no-store" and "server" not in plane.headers

    env.call("POST", f"/{run}/register", 201, name="x")
    env.call(*open_it, 200, path="spectrum.ft2")


def test_other_users_get_nothing(env):
    run = env.processed()
    bob = env.call(
        "POST",
        "/api/projects",
        user="bob",
        name="B",
        local_directory_path=str(env.users["layout"]["bob_ws"] / "p"),
    )
    foreign = f"/api/projects/{bob['project_uuid']}/processing"
    routes = [
        ("GET", "", {}), ("GET", "/scripts", {}), ("GET", "/log", {}), ("DELETE", "", {}),
        ("GET", "/processing-defaults", {}), ("POST", "/cancel", {}), ("POST", "/find-phases", {}),
        ("GET", "/related-experiments", {}),
        ("POST", "/conversion-defaults", {"calibration": "o1"}),
        ("POST", "/convert", {"conversion": CONVERSION}),
        ("POST", "/process", {"processing": PROCESSING}), ("POST", "/register", {"name": "x"}),
        ("POST", "/replace-spectrum", {"spectrum_uuid": "x"}),
        ("GET", "/viewer/api/v1/health", {}), ("GET", f"/viewer/api/v1/spectra/{run}/plane", {}),
        ("POST", "/viewer/api/v1/spectra/open", {"path": "spectrum.ft2"}),
    ]  # fmt: skip
    for method, path, body in routes:
        env.call(method, f"/{run}{path}", 403, user="bob", **body)
        env.call(method, f"{foreign}/{run}{path}", 404, user="bob", **body)
    env.call("GET", status=403, user="bob")
    body = {"name": "x", "source_path": str(env.source), "values_from": run}
    env.call("POST", foreign, status=404, user="bob", **body)
    env.call("POST", status=403, user="bob", name="x", source_path=str(env.source))
    if env.mode == "multi_user":  # administrators do not see user data either
        env.call("GET", f"/{run}", 403, user="admin")


def test_raw_data_outside_the_grants(env):
    if env.mode != "multi_user":
        pytest.skip("grants exist in multi-user mode only")
    secret = write_pseudo3d(env.users["layout"]["bob_private"] / "10")
    assert env.call("POST", status=403, name="x", source_path=str(secret)) == {
        "detail": NEUTRAL_DENIED_MESSAGE
    }
    for name in ("ser", "vdlist", "pulseprogram"):
        folder = env.source.parent / f"link-{name}"
        shutil.copytree(env.source, folder)
        (folder / name).unlink(missing_ok=True)
        os.symlink(env.users["layout"]["bob_private"] / "secret.txt", folder / name)
        env.call("POST", status=403, name="x", source_path=str(folder))
    # A processing folder that leads out of the project.
    run_root = env.project_dir / "processing"
    shutil.rmtree(run_root, ignore_errors=True)
    os.symlink(env.users["layout"]["bob_private"], run_root)
    env.call("POST", status=403, name="x", source_path=str(env.source))
    assert sorted(p.name for p in env.users["layout"]["bob_private"].iterdir()) == ["10", "secret.txt"]


@pytest.mark.parametrize("when", ["queued", "running"])
def test_access_withdrawn_before_the_result(env, monkeypatch, when):
    if env.mode != "multi_user":
        pytest.skip("grants exist in multi-user mode only")
    run = env.create()
    env.convert(run)

    def withdraw():
        with env.session() as db:
            db.query(models.PathGrant).filter_by(user_id=env.users["alice"].id).delete()
            db.commit()

    def script(*args):
        result = fake_script(*args)
        withdraw()
        return result

    if when == "queued":
        withdraw()
    else:
        monkeypatch.setattr(engine, "run_script", script)
    env.work()
    with env.session() as db:
        stored = db.query(models.ProcessingRun).filter_by(run_uuid=run).one()
        assert (stored.status, stored.error_message) == ("FAILED", NEUTRAL_DENIED_MESSAGE)


def test_deleting_the_project_deletes_its_runs(env):
    run = env.processed()
    env.call("POST", f"/{run}/register", 201, name="x")
    env.create()
    env.call("DELETE", env.base[: -len("/processing")], 200)
    with env.session() as db:
        assert db.query(models.ProcessingRun).count() == db.query(models.Spectrum).count() == 0


def test_engine_stops_its_container(tmp_path, monkeypatch):
    """With a stand-in for the podman program that notes how it is called."""
    calls = tmp_path / "calls"
    podman = tmp_path / "bin" / "podman"
    podman.parent.mkdir()
    podman.write_text(
        f"""#!/bin/sh
echo "$@" >> {calls}
case "$1" in
  run) echo started; [ -e {tmp_path}/broken ] && exit 125; exec sleep 30 ;;
  ps) [ -e {tmp_path}/running ] && echo abc123 ;;
  rm) pkill -f "^sleep 30$" -P {os.getpid()} ;;
esac
exit 0
"""
    )
    podman.chmod(0o755)
    monkeypatch.setenv("PATH", f"{podman.parent}:{os.environ['PATH']}")
    log_file = tmp_path / "log"

    def stop():
        (tmp_path / "running").touch()
        return True

    with log_file.open("wb") as log, pytest.raises(engine.Stopped):
        engine.run_script("convert", tmp_path, "r1", "t1", log, stop)
    assert calls.read_text().splitlines()[-1] == "rm -f abc123"
    assert log_file.read_text() == "started\n"

    (tmp_path / "broken").touch()
    with log_file.open("wb") as log, pytest.raises(ProcessingError, match="build.sh --nmrpipe"):
        engine.run_script("convert", tmp_path, "r1", "t1", log, lambda: False)


# --- using the values of another run -----------------------------------------------------


def _edited(form, **x):
    """The conversion form with the loops swapped and hand-set values."""
    hn, series, nitrogen = form["dims"]
    return {
        **form,
        "dims": [{**hn, "carPpm": 4.7, **x}, {**nitrogen, "mode": "States-TPPI"}, series],
        "scale": None,
    }


def _source(env):
    run = env.create(name="First field")
    env.call("POST", f"/{run}/convert", 202, conversion=_edited(CONVERSION))
    env.work()
    env.process(run, x={**PROCESSING["x"], "p0": "35.0"})
    env.work()
    return run


def _second(env, monkeypatch, name="11", planes=PLANES, **axis):
    """Another experiment with its own number of points and width; ``axis`` changes HN."""
    folder = write_pseudo3d(env.source.parent / name, planes=planes)
    hn, series, nitrogen = CONVERSION["dims"]
    dims = [
        {**hn, "swHz": 9000.0, **axis},
        {**series, "n": planes, "t": planes},
        {**nitrogen, "swHz": 2000.0},
    ]
    monkeypatch.setattr(FakeSpex, "form", {**CONVERSION, "dims": dims})
    return str(folder)


def test_another_experiment_takes_over_what_was_set_by_hand(env, monkeypatch):
    source = _source(env)
    runs_listed = {r["run_uuid"]: r["reusable"] for r in env.call("GET", status=200)}
    assert runs_listed == {source: True}
    folder = _second(env, monkeypatch, label="1H")  # the name of an axis does not matter
    run = env.create(name="Second field", source_path=folder, values_from=source)
    assert env.queue == []

    form = env.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    hn, nitrogen, series = form["dims"]
    assert (hn["swHz"], hn["carPpm"]) == (9000.0, 4.7)  # its own, and the one typed
    assert (nitrogen["swHz"], nitrogen["mode"]) == (2000.0, "States-TPPI")
    assert series["mode"] == "Real" and form["scale"] is None
    # Another source of the carriers replaces the one typed for the old source.
    form = env.call("POST", f"/{run}/conversion-defaults", 200, calibration="o1")
    assert form["dims"][0]["carPpm"] == CONVERSION["dims"][0]["carPpm"]

    env.convert(run)
    env.work()
    detail = env.call("GET", f"/{run}")
    assert detail["stage"] == "convert"  # one step at a time unless asked otherwise
    assert env.call("GET", f"/{run}/processing-defaults", 200)["x"]["p0"] == "35.0"

    # The values were copied: the source can go.
    env.call("DELETE", f"/{source}", 204)
    assert env.call("GET", f"/{run}/processing-defaults", 200)["x"]["p0"] == "35.0"


@pytest.mark.parametrize("turned", ["source", "other"])
@pytest.mark.parametrize("recorded, flag", [("states_tppi", "alt"), ("mirrored", "neg")])
def test_the_transform_follows_the_data_not_the_values_taken_over(env, recorded, flag, turned):
    """hetNOE is often States-TPPI, R1 echo/anti-echo. Wrong, every peak has another shift."""

    folders = {
        name: str(write_pseudo3d(env.source.parent / name, **{recorded: name == turned}))
        for name in ("source", "other")
    }
    source = env.create(source_path=folders["source"])
    env.convert(source)
    env.work()
    y = env.call("GET", f"/{source}/processing-defaults", 200)["y"]
    assert y["ft"] == {**PROCESSING["y"]["ft"], flag: turned == "source"}
    env.process(source, y={**y, "p0": "90"})
    env.work()

    for name in folders:
        run = env.create(source_path=folders[name], values_from=source, start=True)
        env.work()
        started = env.call("GET", f"/{run}")["recipe"]["processing"]["y"]
        assert (started["ft"][flag], started["p0"]) == (turned == name, "90")
        assert env.call("GET", f"/{run}/processing-defaults", 200)["y"] == started


def test_an_increment_without_its_second_half_is_left_out(env, monkeypatch):
    """What an early stop leaves. NMRPipe would wait for the missing half forever."""
    odd = _with(_with(CONVERSION, ("dims", 2, "n"), 31), ("dims", 2, "t"), 15)
    monkeypatch.setattr(FakeSpex, "form", odd)
    run = env.create()
    form = env.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    assert (form["dims"][2]["n"], form["dims"][2]["t"]) == (30, 15)
    assert "31 increments" in form["notes"][-1]
    env.call("POST", f"/{run}/convert", 422, conversion=odd)
    warnings = env.call("POST", f"/{run}/convert", 202, conversion=form)["warnings"]
    assert "The rest is left out" in warnings[0]


def test_started_with_values_it_runs_through(env, monkeypatch):
    source = _source(env)
    folder = _second(env, monkeypatch)
    run = env.create(source_path=folder, values_from=source, start=True)
    detail = env.call("GET", f"/{run}")
    assert (detail["stage"], detail["status"]) == ("convert", "PENDING")

    args, task_id = env.queue.pop(0)
    run_processing_stage_task.apply(args=args, task_id=task_id).get()
    detail = env.call("GET", f"/{run}")
    assert (detail["stage"], detail["status"]) == ("process", "PENDING")
    env.work()
    detail = env.call("GET", f"/{run}")
    assert (detail["stage"], detail["status"]) == ("process", "COMPLETED")
    assert detail["reusable"] and detail["recipe"]["processing"]["x"]["p0"] == "35.0"
    assert "p0 35.0" in env.call("GET", f"/{run}/scripts")["nmrproc.com"]
    env.call("POST", f"/{run}/register", 201, name="Second field")


@pytest.mark.parametrize("cancel_during", ["convert", "process"])
def test_cancel_stops_both_steps(env, monkeypatch, cancel_during):
    source = _source(env)
    run = env.create(source_path=_second(env, monkeypatch), values_from=source, start=True)

    def script(stage, *args):
        if stage == cancel_during:
            env.call("POST", f"/{run}/cancel", 200)
        return fake_script(stage, *args)

    monkeypatch.setattr(engine, "run_script", script)
    env.work()
    detail = env.call("GET", f"/{run}")
    assert (detail["stage"], detail["status"]) == (cancel_during, "CANCELLED")
    assert not (env.folder(run) / "spectrum.ft2").exists() or cancel_during == "process"


def test_values_that_do_not_work_leave_the_run_to_its_user(env, monkeypatch):
    source = _source(env)
    folder = _second(env, monkeypatch, planes=PLANES)
    with open(Path(folder) / "ser", "r+b") as ser:  # stopped early
        ser.truncate(1024)
    run = env.create(source_path=folder, values_from=source, start=True)
    detail = env.call("GET", f"/{run}")
    assert (detail["stage"], detail["status"]) == ("staged", "COMPLETED")
    assert "ser has only 1024" in detail["error_message"] and env.queue == []
    assert detail["recipe"].get("processing") is None

    # Corrected by hand, it goes on as usual, with the message gone.
    monkeypatch.setattr(runs.ConversionForm, "ser_bytes", 1024)
    assert env.convert(run)["error_message"] is None


def test_values_are_refused_where_they_make_no_sense(env, monkeypatch):
    source = env.create()
    body = {"name": "x", "source_path": str(env.source)}
    env.call("POST", status=422, **body, start=True)
    env.call("POST", status=404, **body, values_from="0" * 32)
    env.call("POST", status=409, **body, values_from=source)  # not processed

    source = _source(env)
    folder = _second(env, monkeypatch, label="13C", obsMhz=150.9)
    answer = env.call("POST", status=400, name="x", source_path=folder, values_from=source)
    assert "1H and 15N" in answer["detail"] and "13C and 15N" in answer["detail"]
    assert len(env.call("GET")) == 2


def test_experiments_recorded_beside_a_run(env):
    archive = env.source.parent
    for name in ("9", "100", "20"):
        write_pseudo3d(archive / name, planes=PLANES)
    other = (archive / "9" / "acqus").read_text()
    (archive / "9" / "acqus").write_text(other.replace("##$PULPROG= <", "##$PULPROG= <other_"))
    (archive / "20" / "pdata" / "1").mkdir(parents=True, exist_ok=True)
    (archive / "20" / "pdata" / "1" / "title").write_text("CEST 50 Hz\nsecond line\n")
    (archive / "1").mkdir()
    run = env.create()
    env.create(name="Again", source_path=str(archive / "100"))

    found = env.call("GET", f"/{run}/related-experiments", 200)
    assert [(e["name"], e["alike"], e["title"], e["used_by"]) for e in found] == [
        ("20", True, "CEST 50 Hz", None),
        ("100", True, "", "Again"),
        ("9", False, "", None),
    ]
    assert Path(found[0]["path"]) == archive / "20"


# --- several experiments in one 2D ------------------------------------------------------


def _interleaved(env, monkeypatch, name="50", found=None, **data):
    """A 2D of a hetNOE and its reference, and spex's answer for it."""
    folder = write_interleaved(env.source.parent / name, **data)
    form = {**INTERLEAVED, "interleaveFound": {**INTERLEAVED["interleaveFound"], **(found or {})}}
    if not form["interleaveFound"]["certain"]:
        form["interleave"] = None
    monkeypatch.setattr(FakeSpex, "form", form)
    monkeypatch.setattr(sys.modules[__name__], "PLANES", 2)  # for fake_script
    return str(folder)


def _convert_as_read(env, run, status=202, **changes):
    form = env.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    return env.call("POST", f"/{run}/convert", status, conversion={**form, **changes})


def test_experiments_of_one_2d_become_planes(env, monkeypatch):
    sent = []
    original = FakeSpex.conversion_script
    monkeypatch.setattr(
        FakeSpex, "conversion_script", lambda self, spec: sent.append(spec) or original(self, spec)
    )
    run = env.create(source_path=_interleaved(env, monkeypatch))
    # spex needs these two to tell whether TopSpin has split the data already.
    assert {"acqu2", "audita.txt"} <= {p.name for p in env.folder(run).iterdir()}
    assert _convert_as_read(env, run)["warnings"] == []
    assert sent[0]["interleave"]["names"] == ["NONOE", "NOE"] and sent[0]["tauList"] is None
    env.work()
    env.process(run)
    env.work()
    detail = env.call("GET", f"/{run}")
    assert (detail["status"], detail["recipe"]["planes"]) == ("COMPLETED", 2)
    spectrum = env.call(
        "POST", f"/{run}/register", 201, name="NOE", experiment_type="hetNOE", hetnoe_mode="0,1"
    )
    assert spectrum["hetnoe_mode"] == "0,1"


def test_an_unclear_2d_waits_for_its_user(env, monkeypatch):
    unclear = {"certain": False, "evidence": "Only a phase changes."}
    first = _interleaved(env, monkeypatch, found=unclear)
    run = env.create(source_path=first)
    assert "not clear" in json.dumps(_convert_as_read(env, run, 422))
    chosen = {**SPLIT, "names": ["IP", "AP"], "order": "middle"}
    _convert_as_read(env, run, interleave=chosen)
    env.work()
    env.process(run)
    env.work()

    # The answer holds for data recorded with the same loops, whatever their size.
    fewer = {**unclear, "proposal": {**SPLIT, "rows": 56}}
    other = env.create(
        source_path=_interleaved(env, monkeypatch, "51", fewer), values_from=run, start=True
    )
    split = env.call("GET", f"/{other}")["recipe"]["conversion"]["interleave"]
    assert (split["names"], split["order"], split["rows"]) == (["IP", "AP"], "middle", 56)
    env.work()
    # With other loops it is asked again.
    folder = _interleaved(env, monkeypatch, "52", {**unclear, "key": "another"})
    other = env.create(source_path=folder, values_from=run, start=True)
    detail = env.call("GET", f"/{other}")
    assert detail["stage"] == "staged" and "not clear" in detail["error_message"]


def test_values_go_from_a_series_to_a_split_2d_and_back(env, monkeypatch):
    series = _source(env)
    folder = _interleaved(env, monkeypatch)
    run = env.create(source_path=folder, values_from=series, start=True)
    env.work()
    recipe = env.call("GET", f"/{run}")["recipe"]
    assert [axis["mode"] for axis in recipe["conversion"]["dims"]] == ["DQD", "States-TPPI"]
    assert recipe["conversion"]["dims"][0]["carPpm"] == 4.7
    assert recipe["processing"]["x"]["p0"] == "35.0"

    monkeypatch.setattr(sys.modules[__name__], "PLANES", 4)
    back = env.create(source_path=_second(env, monkeypatch), values_from=run, start=True)
    env.work()
    detail = env.call("GET", f"/{back}")
    assert (detail["stage"], detail["status"]) == ("process", "COMPLETED")
    assert detail["recipe"]["planes"] == 4


@pytest.mark.parametrize(
    "split",
    [
        {**SPLIT, "rows": 62},
        {**SPLIT, "rows": 128},  # more than recorded
        {**SPLIT, "names": ["NOE"]},
        {**SPLIT, "names": ["NOE", "a b"]},
        {**SPLIT, "names": ["NOE", "-ov"]},
        {**SPLIT, "output": "sumDifference"},
        {**SPLIT, "coefficients": [[1, 1], [1, -1]]},
    ],
)
def test_a_split_that_cannot_be_right_is_refused(env, monkeypatch, split):
    run = env.create(source_path=_interleaved(env, monkeypatch))
    _convert_as_read(env, run, 422, interleave=split)


def test_a_2d_of_one_experiment_is_refused_with_the_reason(env, monkeypatch):
    folder = _interleaved(env, monkeypatch, is_split=True)
    note = "TopSpin's split made this data set."
    form = {**INTERLEAVED, "interleave": None, "interleaveFound": None, "notes": [note]}
    monkeypatch.setattr(FakeSpex, "form", form)
    answer = env.call("POST", status=400, name="x", source_path=folder)
    assert "one experiment" in answer["detail"] and note in answer["detail"]
    assert list((env.project_dir / "processing").iterdir()) == []


def test_2ds_are_offered_only_beside_a_2d_with_their_pulse_program(env, monkeypatch):
    archive = env.source.parent
    series = env.create()
    folder = _interleaved(env, monkeypatch)
    write_interleaved(archive / "51")
    write_interleaved(archive / "52", is_split=True)
    write_interleaved(archive / "53")
    other = (archive / "53" / "acqus").read_text()
    (archive / "53" / "acqus").write_text(other.replace("##$PULPROG= <", "##$PULPROG= <other_"))
    run = env.create(source_path=folder)

    def names(uuid):
        return {e["name"] for e in env.call("GET", f"/{uuid}/related-experiments", 200)}

    assert names(run) == {"10", "51"}
    assert names(series) == set()
