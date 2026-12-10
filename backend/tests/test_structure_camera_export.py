"""Camera conversion: maths, and validation against the real programs.

PyMOL's view layout is checked against its own ``get_view``/``get_position``
output, so the test fails if the convention ever changes rather than silently
exporting a wrong pose.
"""

from __future__ import annotations

import math
import shutil
import subprocess
from pathlib import Path

import pytest

from app.services.structure.exporters.camera import (
    CameraPose,
    chimerax_view_matrix,
    pymol_view,
)


POSE = CameraPose(
    position=(10.0, 20.0, 30.0),
    target=(1.0, 2.0, 3.0),
    up=(0.0, 1.0, 0.0),
    fov=45.0,
    radius=12.0,
)


def _dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def test_basis_is_orthonormal_and_faces_the_target():
    x_axis, y_axis, z_axis = POSE.basis()

    for axis in (x_axis, y_axis, z_axis):
        assert math.isclose(_dot(axis, axis), 1.0, rel_tol=1e-9)
    assert math.isclose(_dot(x_axis, y_axis), 0.0, abs_tol=1e-9)
    assert math.isclose(_dot(x_axis, z_axis), 0.0, abs_tol=1e-9)
    assert math.isclose(_dot(y_axis, z_axis), 0.0, abs_tol=1e-9)

    # z points from the target towards the eye.
    direction = [POSE.position[i] - POSE.target[i] for i in range(3)]
    assert _dot(z_axis, direction) > 0


def test_pymol_view_layout_matches_the_documented_convention():
    view = pymol_view(POSE)

    assert len(view) == 18
    # 9-11: target relative to the camera, in camera space.
    distance = POSE.distance
    assert view[9:12] == pytest.approx([0.0, 0.0, -distance])
    # 12-14: the target in model space.
    assert view[12:15] == pytest.approx(list(POSE.target))
    # 17: perspective is a negative field of view.
    assert view[17] == pytest.approx(-45.0)

    # 0-8 is the column-major model->camera rotation.
    x_axis, y_axis, z_axis = POSE.basis()
    assert view[0:3] == pytest.approx([x_axis[0], y_axis[0], z_axis[0]])
    assert view[3:6] == pytest.approx([x_axis[1], y_axis[1], z_axis[1]])


def test_orthographic_flips_the_field_of_view_sign():
    pose = CameraPose(POSE.position, POSE.target, POSE.up, fov=30.0, orthographic=True)
    assert pymol_view(pose)[17] == pytest.approx(30.0)
    assert pymol_view(POSE)[17] == pytest.approx(-30.0 - 15.0)


def test_chimerax_matrix_puts_the_camera_at_the_origin():
    matrix = chimerax_view_matrix(POSE)
    assert len(matrix) == 12

    rotation = [matrix[0:3], matrix[3:6], matrix[6:9]]
    translation = matrix[9:12]
    # camera coords = R * model + t, and the camera position must land at 0.
    for axis, offset in zip(rotation, translation):
        assert math.isclose(_dot(axis, POSE.position) + offset, 0.0, abs_tol=1e-6)

    # The target must sit on -z at the camera distance.
    target_cam = [
        _dot(axis, POSE.target) + offset
        for axis, offset in zip(rotation, translation)
    ]
    assert target_cam[0] == pytest.approx(0.0, abs=1e-6)
    assert target_cam[1] == pytest.approx(0.0, abs=1e-6)
    assert target_cam[2] == pytest.approx(-POSE.distance, abs=1e-6)


# --- live validation ----------------------------------------------------------

def _pymol_argv(script: Path) -> list[str] | None:
    candidates = [["/usr/bin/python3", "-m", "pymol"], ["python3", "-m", "pymol"]]
    for prefix in candidates:
        try:
            probe = subprocess.run(prefix + ["-cq", "-d", "pass"], capture_output=True, timeout=120)
        except (OSError, subprocess.SubprocessError):
            continue
        if probe.returncode == 0 and b"No module named" not in probe.stderr:
            return prefix + ["-cq", str(script)]
    if shutil.which("pymol"):
        return ["pymol", "-cq", str(script)]
    return None


@pytest.mark.skipif(_pymol_argv(Path("x")) is None, reason="PyMOL is not installed")
def test_pymol_accepts_the_view_and_reads_back_the_same_pose(tmp_path):
    view = pymol_view(POSE)
    literal = ", ".join(f"{value:.6f}" for value in view)

    out_file = tmp_path / "out.json"
    script = tmp_path / "check.pml"
    # One statement per line: PyMOL executes .pml Python line by line.
    script.write_text(
        "from pymol import cmd\n"
        "import json\n"
        f"cmd.set_view([{literal}])\n"
        "info = {'view': list(cmd.get_view()), 'position': list(cmd.get_position())}\n"
        f"open(r'{out_file}', 'w').write(json.dumps(info))\n"
    )

    argv = _pymol_argv(script)
    assert argv is not None
    run = subprocess.run(argv, check=False, capture_output=True, timeout=300)
    assert out_file.exists(), (run.stdout + run.stderr)[-2000:]

    import json

    data = json.loads(out_file.read_text())

    # get_position() is the model-space rotation origin: our target.
    assert data["position"] == pytest.approx(list(POSE.target), abs=1e-3)
    # The view round-trips unchanged.
    assert data["view"][9:12] == pytest.approx([0.0, 0.0, -POSE.distance], abs=1e-3)
    assert data["view"][12:15] == pytest.approx(list(POSE.target), abs=1e-3)


@pytest.mark.skipif(shutil.which("chimerax") is None, reason="ChimeraX is not installed")
def test_chimerax_accepts_the_view_matrix(tmp_path):
    values = ",".join(f"{value:.6f}" for value in chimerax_view_matrix(POSE))
    script = tmp_path / "check.cxc"
    script.write_text(f"view matrix camera {values}\n")

    result = subprocess.run(
        ["chimerax", "--nogui", "--exit", "--script", str(script)],
        capture_output=True,
        text=True,
        timeout=300,
    )
    output = result.stdout + result.stderr
    assert "Traceback" not in output, output[-1500:]
    assert "UserError" not in output, output[-1500:]
