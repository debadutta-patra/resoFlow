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

"""Values, lists and checks of the processing module: no spex, no NMRPipe."""

from __future__ import annotations

import copy

import numpy as np
import pytest
from pydantic import ValidationError

from app.services.processing import checks, engine, phasing
from app.services.processing.errors import ProcessingError
from app.services.processing.lists import pair_with_planes, parse_list
from app.services.processing.recipe import AutoPhase, Carriers, ConversionForm, ProcessingForm
from tests.processing_forms import CONVERSION, INTERLEAVED, PROCESSING, SPLIT

SHELL_TEXT = ["1`touch MARK`", "1; touch MARK", "1\ntouch MARK", "$HOME", "a|b", "'", '"', "../x"]


def _leaves(node, path=()):
    items = node.items() if isinstance(node, dict) else enumerate(node) if isinstance(node, list) else ()
    for key, value in items:
        if isinstance(value, (dict, list)):
            yield from _leaves(value, (*path, key))
        else:
            yield (*path, key)


def _texts(node):
    for path in _leaves(node):
        value = node
        for key in path:
            value = value[key]
        if isinstance(value, str):
            yield value


def _with(form: dict, path: tuple, value: object) -> dict:
    changed = copy.deepcopy(form)
    node = changed
    for key in path[:-1]:
        node = node[key]
    node[path[-1]] = value
    return changed


AUTO_PHASED = {
    **PROCESSING,
    "x": {**PROCESSING["x"], "p0": "Auto"},
    "autophase": AutoPhase(mode="rms").model_dump(),
}


@pytest.mark.parametrize(
    "model, form",
    [
        (ConversionForm, CONVERSION),
        (ConversionForm, INTERLEAVED),
        (ProcessingForm, PROCESSING),
        (ProcessingForm, AUTO_PHASED),
    ],
)
def test_no_field_lets_shell_text_through(model, form):
    """Every field of both forms, with every kind of shell text."""
    for path in _leaves(form):
        for text in SHELL_TEXT:
            try:
                sent = model.model_validate(_with(form, path, text)).to_spex()
            except ValidationError:
                continue
            assert all(text not in value for value in _texts(sent)), path


def test_resoflow_sets_files_and_plane_numbers_itself():
    form = {**CONVERSION, "input": "/etc/passwd", "output": "../../x", "tauList": [9, 9, 9, 9]}
    sent = ConversionForm.model_validate(form).to_spex()
    assert (sent["input"], sent["output"]) == ("./ser", "./fid/test%03d.fid")
    assert sent["tauList"] == [1.0, 2.0, 3.0, 4.0]
    sent = ProcessingForm.model_validate({**PROCESSING, "input": "/x", "output": "/y"}).to_spex()
    assert (sent["input"], sent["output"]) == ("fid/test%03d.fid", "ft/test%03d.ft2")


@pytest.mark.parametrize(
    "change",
    [
        {"script": "rm -rf /"},
        {"autophase": {"plane": 2}},
        {"autophase": {"x1": "`id`"}},
        {"extrap": {"method": "ist"}},
        {"resample": {"input": "a"}},
        {"xyPlane": {}},
        {"intermediate": "x"},
        {"z": PROCESSING["y"]},
        {"pseudo3d": False},
        {"y": {**PROCESSING["y"], "p0": "auto"}},
    ],
)
def test_unsupported_processing_is_refused_not_dropped(change):
    with pytest.raises(ValidationError):
        ProcessingForm.model_validate({**PROCESSING, **change})


def test_conversion_needs_exactly_one_series_axis_and_no_nus():
    assert ConversionForm.model_validate(CONVERSION).planes == 4
    assert ConversionForm.model_validate(CONVERSION).ser_bytes == 512 * 4 * 32 * 4
    for change in (
        _with(CONVERSION, ("dims", 1, "mode"), "Complex"),
        _with(CONVERSION, ("dims", 2, "mode"), "Real"),
        {**CONVERSION, "nus": {"rows": [[1]]}},
        {**CONVERSION, "dims": CONVERSION["dims"][:2]},
        {**CONVERSION, "interleave": SPLIT},
        {**INTERLEAVED, "interleave": None},
        _with(INTERLEAVED, ("dims", 1, "mode"), "TPPI"),
        _with(CONVERSION, ("dims", 2, "n"), 31),  # half a complex point
        _with(CONVERSION, ("dims", 0, "swHz"), float("nan")),
    ):
        with pytest.raises(ValidationError):
            ConversionForm.model_validate(change)


def test_a_split_2d_has_the_rows_of_its_split_and_planes_as_recorded():
    # The rows count, not the sizes of the axis: TopSpin 4 leaves the inner loop out of those.
    form = _with(INTERLEAVED, ("dims", 1, "n"), 31)
    form["interleave"] = {**SPLIT, "tau": [2.0, 1.0]}  # spex would sort the planes by these
    form = ConversionForm.model_validate(form)
    assert (form.planes, form.ser_bytes) == (2, 512 * 64 * 4)
    assert "tau" not in form.to_spex()["interleave"]


def test_new_runs_start_from_water_at_the_recorded_temperature():
    assert Carriers().model_dump() == {"calibration": "h2o", "temperature": None}


@pytest.mark.parametrize(
    "name, text, values",
    [
        ("vdlist", "10m\n0.5s\n2\n\n# end\n300u\n5ms\n", [0.01, 0.5, 2.0, 0.0003, 0.005]),
        ("vclist", "0\n4\n8", [0, 4, 8]),
        ("fq3list", "bf ppm\n101\n101.5\n", [101, 101.5]),
    ],
)
def test_lists_become_plain_numbers(name, text, values):
    series = parse_list(name, text)
    assert series.problem is None
    assert series.values == pytest.approx(values)
    assert [float(v) for v in series.text.split()] == pytest.approx(values)


@pytest.mark.parametrize(
    "name, text",
    [
        ("vdlist", "1\nten\n"),
        ("vclist", "4\n8m\n"),
        ("vdlist", "\n"),
        ("fq3list", "bf hz\n100\n"),
        ("fq3list", "100\n200\n"),
        ("fq3list", "bf ppm\n100\nx\n"),
        ("fq3list", "bf ppm\nnan\n"),
    ],
)
def test_lists_that_could_be_misread_are_refused(name, text):
    series = parse_list(name, text)
    assert series.problem
    assert not pair_with_planes(series, 2).usable


def test_pairing_with_planes():
    offsets = parse_list("fq3list", "bf ppm\n" + "\n".join(str(100 + i) for i in range(63)))
    pairing = pair_with_planes(offsets, 64)
    assert (pairing.usable, pairing.needs_confirmation, pairing.reference_planes) == (True, True, 1)
    pairing = pair_with_planes(offsets, 63)
    assert (pairing.usable, pairing.needs_confirmation) == (True, False)
    pairing = pair_with_planes(offsets, 60)
    assert (pairing.usable, pairing.needs_confirmation, pairing.reference_planes) == (True, True, 0)

    delays = parse_list("vdlist", "1\n2\n3")
    assert not pair_with_planes(delays, 4).usable
    assert not pair_with_planes(parse_list("vplist", "1\n2"), 2).usable


def _write_spectrum(path, data):
    import nmrglue as ng

    udic = {"ndim": 3}
    for axis, size in enumerate(data.shape):
        udic[axis] = {
            "sw": 1000.0, "complex": False, "obs": 60.0, "car": 0.0, "size": size,
            "label": f"A{axis}", "encoding": "direct", "time": False, "freq": True,
        }  # fmt: skip
    dic = ng.pipe.create_dic(udic)
    dic["FDPIPEFLAG"] = 1.0
    ng.pipe.write_single(str(path), dic, data.astype("float32"), overwrite=True)


def test_spectrum_checks(tmp_path):
    rng = np.random.default_rng(0)
    good = rng.normal(0, 1, (3, 32, 64))
    good[:, 10, 20] = 500
    path = tmp_path / "s.ft2"

    with pytest.raises(ProcessingError, match="without writing"):
        checks.check_spectrum(path, 3)
    _write_spectrum(path, good)
    assert checks.check_spectrum(path, 3) == []
    with pytest.raises(ProcessingError, match="4 planes were expected"):
        checks.check_spectrum(path, 4)

    empty = good.copy()
    empty[1] = 0
    _write_spectrum(path, empty)
    with pytest.raises(ProcessingError, match="without any signal or noise: 2"):
        checks.check_spectrum(path, 3)

    broken = good.copy()
    broken[0, 0, 0] = np.nan
    _write_spectrum(path, broken)
    with pytest.raises(ProcessingError, match="not numbers"):
        checks.check_spectrum(path, 3)

    _write_spectrum(path, rng.normal(0, 1, (3, 32, 64)))
    assert "No plane has a clear peak" in checks.check_spectrum(path, 3)[0]


def test_converted_planes_must_be_complete(tmp_path):
    (tmp_path / "fid").mkdir()
    for i in (1, 2, 4):
        (tmp_path / "fid" / f"test{i:03d}.fid").write_bytes(b"x" * 4096)
    (tmp_path / "fid" / "test003.fid").write_bytes(b"x" * 100)
    with pytest.raises(ProcessingError, match="3 of 4 planes"):
        checks.check_fids(tmp_path, 4)
    (tmp_path / "fid" / "test003.fid").write_bytes(b"x" * 4096)
    checks.check_fids(tmp_path, 4)


def test_job_container_is_locked_down(tmp_path, monkeypatch):
    monkeypatch.setenv("RESOFLOW_HOST_DATA_ROOT", "/host/data")
    monkeypatch.setenv("RESOFLOW_CONTAINER_DATA_ROOT", str(tmp_path))
    monkeypatch.setenv("RESOFLOW_SELINUX_MOUNT", "true")
    command = engine.container_command("process", tmp_path / "p" / "processing" / "r", "r", "t")
    for flag in (
        "--network=none", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--userns=keep-id", "--pull=never", "--rm",
    ):  # fmt: skip
        assert flag in command
    assert command.count("-v") == 1
    mount = command[command.index("-v") + 1]
    assert mount.startswith("/host/data/p/processing/r:/work")


def _plane(x: float, y: float, noise: float = 1.0) -> np.ndarray:
    """Peaks that are in phase once ``x`` and ``y`` degrees are added to P0."""
    rng = np.random.default_rng(2)
    t2, t1 = np.arange(256), np.arange(128)

    def lines(t, size, shifts, width, phase):
        fids = [np.exp((2j * np.pi * f - width) * t) for f in shifts]
        for fid in fids:
            fid[0] /= 2
        turned = np.exp(-1j * np.radians(phase))
        return [np.fft.fftshift(np.fft.fft(fid, size) * turned)[::-1].real for fid in fids]

    peaks = zip(
        lines(t1, 256, (-0.31, 0.02, 0.27), 0.05, y), lines(t2, 512, (0.11, -0.2, 0.3), 0.04, x)
    )
    plane = sum(height * np.outer(*peak) for height, peak in zip((3.0, 2.0, 2.5), peaks))
    return plane + rng.normal(0, noise, plane.shape)


@pytest.mark.parametrize("x, y", [(0, 0), (130, 90), (-50, 45), (-137, -90), (20, 180)])
def test_both_phases_are_found_together(x, y):
    found = phasing.find_phases(_plane(x, y))
    wrong = [phasing.normalised(a - b) for a, b in zip(found, (x, y))]
    # 180 degrees on both axes at once is the same spectrum.
    assert all(abs(d) <= 6 for d in wrong) or all(abs(d) >= 174 for d in wrong), found


def test_phases_are_not_made_up_from_noise():
    for plane in (np.random.default_rng(0).normal(0, 1, (64, 128)), np.zeros((64, 128))):
        with pytest.raises(ProcessingError, match="no clear peaks"):
            phasing.find_phases(plane)
    assert [phasing.normalised(d) for d in (190, -180, 180, 360, -0.0)] == [-170, 180, 180, 0, 0]
