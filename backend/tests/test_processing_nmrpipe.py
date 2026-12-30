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

"""The processing module with the real spex-server and NMRPipe.

Needs ``spex-server`` (``RESOFLOW_SPEX_SERVER`` or on the path) and the image built by
``containers/build.sh --nmrpipe``. Skipped without them, also in CI: run these before a
release and after changing the pinned spex commit or NMRPipe checksums.
"""

from __future__ import annotations

import copy
import subprocess

import numpy as np
import pytest

from app.routers import processing_viewer
from app.services.processing import engine, runs
from app.services.processing.spex_server import SpexServer, spex_binary
from tests.bruker_pseudo3d import write_interleaved, write_pseudo3d
from tests.processing_forms import CONVERSION, INTERLEAVED, PROCESSING
from tests.test_path_scoping_matrix import multi_user_env  # noqa: F401
from tests.test_processing_api import env  # noqa: F401
from tests.test_processing_values import SHELL_TEXT, _leaves, _with

REAL_ENGINE = engine.run_script


def _image_exists() -> bool:
    try:
        found = subprocess.run(
            ["podman", "image", "exists", engine.image_name()], capture_output=True, timeout=30
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return found.returncode == 0


needs_spex = pytest.mark.skipif(spex_binary() is None, reason="spex-server is not installed")
needs_image = pytest.mark.skipif(not _image_exists(), reason="no resoflow-nmrpipe image")
pytestmark = [pytest.mark.nmrpipe, needs_spex]


@pytest.fixture
def real(env, monkeypatch):  # noqa: F811
    monkeypatch.setattr(runs, "SpexServer", SpexServer)
    monkeypatch.setattr(processing_viewer, "SpexServer", SpexServer)
    monkeypatch.setattr(engine, "run_script", REAL_ENGINE)
    return env


def _finished(env, run):  # noqa: F811
    env.work()
    detail = env.call("GET", f"/{run}", 200)
    assert detail["status"] == "COMPLETED", (
        detail["error_message"],
        env.call("GET", f"/{run}/log")["text"][-2000:],
    )
    return detail


def test_stand_in_forms_are_what_spex_returns(tmp_path):
    """The tests without spex use these; they must not drift from the pinned version."""
    write_pseudo3d(tmp_path)
    with SpexServer(tmp_path) as spex:
        assert spex.inspect_conversion("h2o", None) == CONVERSION
        script = spex.processing_script(runs.ProcessingForm.model_validate(PROCESSING).to_spex())
        assert "pipe2xyz -out ft/test%03d.ft2 -ov" in script


def test_stand_in_for_a_2d_of_two_experiments_is_what_spex_returns(tmp_path):
    write_interleaved(tmp_path)
    with SpexServer(tmp_path) as spex:
        read = spex.inspect_conversion("h2o", None)
    # The text is spex's to choose; what is used of it is that it names the loops.
    for form in (read, expected := copy.deepcopy(INTERLEAVED)):
        assert form["interleaveFound"].pop("key") and form["interleaveFound"].pop("evidence")
    for unused in ("choices", "notes", "output"):
        read.pop(unused), expected.pop(unused)
    assert read == expected


@pytest.mark.parametrize(
    "data, certain",
    [({}, True), ({"is_clear": False}, False), ({"is_split": True}, None)],
)
def test_a_2d_is_split_only_when_its_pulse_program_is_clear(real, data, certain):
    folder = str(write_interleaved(real.source.parent / "40", **data))
    if certain is None:
        answer = real.call("POST", status=400, name="x", source_path=folder)
        assert "split made this data set" in answer["detail"]
        return
    run = real.create(source_path=folder)
    form = real.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    assert form["interleaveFound"]["certain"] is certain
    assert bool(form["interleave"]) is certain


def test_spex_gets_none_of_our_environment_and_ends(tmp_path, monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "do-not-leak")
    with SpexServer(tmp_path) as spex:
        pid = spex._process.pid
        with open(f"/proc/{pid}/environ", "rb") as f:
            assert b"do-not-leak" not in f.read()
    assert spex._process.returncode is not None


def _viewer_shows(real, run, data):
    client, headers = real.users["client"], real.users["headers"](real.users["alice"])
    base = f"{real.base}/{run}/viewer/api/v1/spectra"
    meta = client.post(f"{base}/open", json={"path": "spectrum.ft2"}, headers=headers).json()
    assert [axis["size"] for axis in meta["axes"]] == list(data.shape[::-1])

    def read(response):
        assert response.status_code == 200, response.text
        return np.frombuffer(response.content, "<f4")

    plane = client.get(f"{base}/{meta['id']}/plane?z=2", headers=headers)
    assert np.array_equal(read(plane).reshape(data.shape[1:]), data[2])
    row = client.get(f"{base}/{meta['id']}/slice1d?axis=0&x=0&y=5&z=1&a=0", headers=headers)
    assert np.array_equal(read(row), data[1, 5])
    bad = client.get(f"{base}/{meta['id']}/plane?z=99", headers=headers)
    assert bad.status_code == 422 and bad.json()["detail"]


@needs_image
def test_known_peak_comes_out_where_it_should(real):
    import nmrglue as ng

    run = real.create()
    form = real.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    real.call("POST", f"/{run}/convert", 202, conversion=form)
    assert _finished(real, run)["nmrpipe_version"]
    real.call(
        "POST", f"/{run}/process", 202, processing=real.call("GET", f"/{run}/processing-defaults")
    )
    assert _finished(real, run)["warnings"] == []
    spectrum = real.call(
        "POST", f"/{run}/register", 201, name="R1", experiment_type="T1", list_file="vdlist"
    )

    dic, data = ng.pipe.read(spectrum["file_path"])
    assert data.shape[0] == 4
    _viewer_shows(real, run, data)
    _, y, x = np.unravel_index(np.argmax(np.abs(data)), data.shape)
    # +900 Hz of 1H and ±300 Hz of 15N from the carriers (the sign depends on the pulse program).
    axes = [ng.pipe.make_uc(dic, data, dim=dim) for dim in (1, 2)]
    assert abs(axes[1].ppm(x) - (4.7715 + 900 / 600.263)) < 0.03
    assert abs(abs(axes[0].ppm(y) - 117.805) - 300 / 60.831) < 0.6
    heights = np.abs(data[:, y, x])
    assert heights / heights[0] == pytest.approx(np.exp(-0.4 * np.arange(4)), abs=0.02)


@needs_image
def test_phases_found_put_the_spectrum_in_phase(real):
    """The signs are NMRPipe's: processed with the phases found, next to nothing is left.

    The hardest case: one peak, and a baseline correction misled by the wrong phase. The first
    search comes close and the second one finishes.
    """
    run = real.create()
    real.call(
        "POST",
        f"/{run}/convert",
        202,
        conversion=real.call("POST", f"/{run}/conversion-defaults", calibration="h2o"),
    )
    _finished(real, run)
    client, headers = real.users["client"], real.users["headers"](real.users["alice"])
    viewer = f"{real.base}/{run}/viewer/api/v1/spectra"
    fids = client.post(f"{viewer}/open", json={"path": "fid/test%03d.fid"}, headers=headers).json()
    assert [axis["domain"] for axis in fids["axes"]] == ["time"] * 3
    assert client.get(f"{viewer}/{fids['id']}/plane?z=2", headers=headers).status_code == 200

    form = real.call("GET", f"/{run}/processing-defaults", 200)
    form["x"]["p0"], form["y"]["p0"] = "70", "-60"
    left = []
    for _ in range(3):
        real.call("POST", f"/{run}/process", 202, processing=form)
        _finished(real, run)
        found = real.call("POST", f"/{run}/find-phases", 200)
        turns = [abs(found[key]["p0"] - float(form[key]["p0"])) % 180 for key in ("x", "y")]
        left.append(max(min(turn, 180 - turn) for turn in turns))
        for key in ("x", "y"):
            form[key]["p0"] = str(found[key]["p0"])
    assert left[0] > 45 and left[1] <= 12 and left[2] <= 4, left


@needs_image
def test_nmrpipe_finds_the_phase_of_the_direct_axis(real):
    """With the indirect axis in phase, its search and ours agree."""
    run = real.create()
    form = real.call("POST", f"/{run}/conversion-defaults", calibration="h2o")
    real.call("POST", f"/{run}/convert", 202, conversion=form)
    _finished(real, run)
    form = real.call("GET", f"/{run}/processing-defaults", 200)
    for _ in range(2):
        real.call("POST", f"/{run}/process", 202, processing=form)
        _finished(real, run)
        found = real.call("POST", f"/{run}/find-phases", 200)
        form["x"]["p0"], form["y"]["p0"] = (str(found[key]["p0"]) for key in ("x", "y"))
    form["x"]["p0"] = "Auto"
    form["autophase"] = {"mode": "sumNeg", "y1": "0%", "yn": "100%"}
    real.call("POST", f"/{run}/process", 202, processing=form)
    recipe = _finished(real, run)["recipe"]
    turn = abs(recipe["auto_p0"] - found["x"]["p0"]) % 180
    assert min(turn, 180 - turn) <= 8, (recipe["auto_p0"], found)
    assert not list(real.folder(run).glob("tmp_*"))


@needs_image
def test_the_peak_does_not_depend_on_how_the_axis_was_recorded(real):
    """States-TPPI needs ``FT -alt`` and a mirrored axis ``-neg``; spex sets neither."""

    def peak(run, mode="Complex"):
        form = real.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
        assert form["dims"][2]["mode"] == "Complex"
        form["dims"][2]["mode"] = mode
        real.call("POST", f"/{run}/convert", 202, conversion=form)
        _finished(real, run)
        values = real.call("GET", f"/{run}/processing-defaults")
        real.call("POST", f"/{run}/process", 202, processing=values)
        _finished(real, run)
        _, data = ng.pipe.read(str(real.folder(run) / "spectrum.ft2"))
        return np.unravel_index(np.argmax(np.abs(data)), data.shape)

    import nmrglue as ng

    alternating = str(write_pseudo3d(real.source.parent / "30", states_tppi=True))
    mirrored = str(write_pseudo3d(real.source.parent / "31", mirrored=True))
    both = str(write_pseudo3d(real.source.parent / "32", states_tppi=True, mirrored=True))
    expected = peak(real.create())
    assert peak(real.create(source_path=alternating)) == expected
    assert peak(real.create(source_path=alternating), "States-TPPI") == expected
    assert peak(real.create(source_path=mirrored)) == expected
    assert peak(real.create(source_path=both)) == expected


@needs_image
@pytest.mark.parametrize(
    "order, echo, heights",
    [
        ("inner", True, (1.0, 0.8)),
        ("inner", False, (1.0, 0.8)),
        ("middle", False, (1.0, 0.5, -0.3)),
        ("outer", True, (1.0, -0.3)),
    ],
)
def test_experiments_of_one_2d_are_separated(real, order, echo, heights):
    """Each plane has the peak where a recorded series has it, with its own height."""
    import nmrglue as ng

    folder = write_interleaved(real.source.parent / "41", heights, order, echo)
    run = real.create(source_path=str(folder))
    form = real.call("POST", f"/{run}/conversion-defaults", 200, calibration="h2o")
    assert form["interleave"]["order"] == order
    real.call("POST", f"/{run}/convert", 202, conversion=form)
    _finished(real, run)
    values = real.call("GET", f"/{run}/processing-defaults", 200)
    if echo:
        values["y"]["p0"] = "-90"  # the phase these made-up signals have
    real.call("POST", f"/{run}/process", 202, processing=values)
    assert _finished(real, run)["warnings"] == []

    dic, data = ng.pipe.read(str(real.folder(run) / "spectrum.ft2"))
    assert data.shape[0] == len(heights)
    _, y, x = np.unravel_index(np.argmax(np.abs(data)), data.shape)
    axes = [ng.pipe.make_uc(dic, data, dim=dim) for dim in (1, 2)]
    assert abs(axes[1].ppm(x) - (4.7715 + 900 / 600.263)) < 0.03
    assert abs(abs(axes[0].ppm(y) - 117.805) - 300 / 60.831) < 0.6
    assert data[:, y, x] / data[0, y, x] == pytest.approx(heights, abs=0.02)
    # Rows of another experiment, or in the wrong place, would show the peak a second time.
    rest = np.abs(data).max(axis=2)
    near = np.minimum(abs(np.arange(rest.shape[1]) - y), rest.shape[1] - abs(np.arange(rest.shape[1]) - y))
    assert rest[:, near > 12].max() < 0.1 * rest[0].max()


def test_spex_refuses_shell_text_in_every_value(tmp_path):
    """Second line of defence: the same values sent to spex past resoFlow's own patterns."""
    write_pseudo3d(tmp_path)
    accepted = []
    with SpexServer(tmp_path) as spex:
        for form, emit, skip in (
            (CONVERSION, spex.conversion_script, {"input", "output", "notes", "choices"}),
            (
                {**INTERLEAVED, "output": "./fid/test%03d.fid"},
                spex.conversion_script,
                {"input", "output", "notes", "choices", "interleaveFound"},
            ),
            (PROCESSING, spex.processing_script, {"input", "output"}),
        ):
            for path in _leaves(form):
                if path[0] in skip:
                    continue
                for text in SHELL_TEXT[:5]:
                    try:
                        script = emit(_with(form, path, text))
                    except runs.ProcessingError:
                        continue
                    if text in script:
                        accepted.append((path, text))
    assert accepted == []


MARKER = "`touch MARK`"
CRAFTED = {
    "NUC1": f"<{MARKER}>",
    "NUC3": f"<{MARKER}>",
    "DECIM": f"1{MARKER}",
    "DSPFVS": f"20{MARKER}",
    "GRPDLY": f"67{MARKER}",
    "PULPROG": f"<{MARKER}>",
    "TE": f"298{MARKER}",
    "SW_h": f"8000{MARKER}",
    "NC": f"0{MARKER}",
}


@needs_image
@pytest.mark.parametrize("field", [*CRAFTED, "vdlist", "pulseprogram"])
def test_crafted_data_files_run_nothing(field, tmp_path):
    """Skips resoFlow's own patterns, so that it fails when spex would let the text through."""
    raw = tmp_path / "crafted"
    if field in CRAFTED:
        changes = {field: CRAFTED[field]}
        if field in ("DECIM", "DSPFVS", "GRPDLY"):
            changes = {"DECIM": 2080, "DSPFVS": 20, "GRPDLY": 67, **changes}
        write_pseudo3d(raw, **changes)
    else:
        write_pseudo3d(raw, lists={field: f"1{MARKER}\n2{MARKER}\n3\n4\n"})
    try:
        with SpexServer(raw) as spex:
            script = spex.conversion_script(spex.inspect_conversion("h2o", None))
    except runs.ProcessingError:
        return  # refused, which is as good
    (raw / "fid.com").write_text(script)
    (raw / "fid").mkdir()
    with (tmp_path / "log").open("wb") as log:
        REAL_ENGINE("convert", raw, "crafted", f"crafted-{field.lower()}", log, lambda: False)
    assert not list(raw.rglob("MARK*")), script
