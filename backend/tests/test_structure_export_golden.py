"""Golden-file tests for the structure-view exporters.

The scripts are compared byte-for-byte against committed fixtures. Anything
that changes what PyMOL/ChimeraX is told must change the golden deliberately,
so a refactor cannot silently alter a published figure.

Regenerate with::

    RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from app.services.structure.exporters import get_exporter
from app.services.structure.exporters.colors import resolve_color_range
from app.services.structure.exporters.model import ResolvedExport, ResolvedResidue

GOLDEN_DIR = Path(__file__).parent / "golden" / "structure_export"
UPDATE = os.environ.get("RESOFLOW_UPDATE_GOLDENS") == "1"


def _residues() -> list[ResolvedResidue]:
    """A fixture that exercises every interesting case.

    * 14  a positive value
    * 23  a negative value (the signed case)
    * 30  fitted but no value
    * 31  metric never computed
    * 40  missing from the structure
    * 50  an insertion code
    """
    return [
        ResolvedResidue("14N", 14, "C", "CYS", "A", 14, 14, None, "", "CYS", 6.523, 0.041, "ok", "N", "per_residue"),
        ResolvedResidue("23N", 23, "T", "THR", "A", 23, 23, None, "", "THR", -4.232, 0.037, "ok", "N", "per_residue"),
        ResolvedResidue("30N", 30, "A", "ALA", "A", 30, 30, None, "", "ALA", None, None, "failed", "N", "per_residue"),
        ResolvedResidue("31N", 31, "G", "GLY", "A", 31, 31, None, "", "GLY", None, None, "no_data", "N", "per_residue"),
        ResolvedResidue("40N", 40, "S", "SER", "A", 140, None, None, "", "UNK", None, None, "missing", "N", "per_residue"),
        ResolvedResidue("50N", 50, "V", "VAL", "A", 150, 150, None, "A", "VAL", 1.5, 0.01, "ok", "N", "per_residue"),
    ]


def _export(palette: str = "blue_white_red", reverse: bool = False, transform: str = "signed") -> ResolvedExport:
    residues = _residues()
    values = [r.value for r in residues if r.status == "ok" and r.value is not None]
    return ResolvedExport(
        spec=__import__(
            "app.services.structure.view_spec", fromlist=["ViewSpec"]
        ).ViewSpec(),
        analysis_name="CEST Figure 2",
        analysis_uuid="abcdef12-3456-7890-abcd-ef1234567890",
        step="STEP2",
        metric_key="dw_ab",
        metric_label="dw_AB",
        metric_unit="ppm",
        structure_filename="structures/9jmt.cif",
        # The goldens are about script text; the smoke tests place the structure
        # file themselves, so no host path is needed here.
        structure_path="",
        residues=residues,
        color_range=resolve_color_range(values, transform),
        palette=__import__(
            "app.services.structure.exporters.palettes", fromlist=["get_palette"]
        ).get_palette(palette),
        reverse=reverse,
        numbering="auth",
        # A fixed timestamp keeps the golden stable.
        generated_at="2026-12-10T00:00:00+00:00",
    )


def _normalise(text: str) -> str:
    """Drop the one field that legitimately changes per run."""
    return "\n".join(
        line for line in text.splitlines() if not line.startswith("# Generated:")
    )


def _golden(name: str, actual: bytes, monkeypatch=None) -> str:
    path = GOLDEN_DIR / name
    text = _normalise(actual.decode("utf-8"))
    if UPDATE:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text + "\n")
        return text
    expected = _normalise(path.read_text())
    return text, expected


def test_pymol_golden():
    files = get_exporter("pymol").build(_export())
    text = _normalise(files["view.pml"].decode())

    if UPDATE:
        GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
        (GOLDEN_DIR / "view.pml").write_text(text + "\n")
        return

    expected = _normalise((GOLDEN_DIR / "view.pml").read_text())
    assert text == expected


def test_pymol_golden_abs_transform():
    files = get_exporter("pymol").build(_export(palette="viridis", transform="abs"))
    text = _normalise(files["view.pml"].decode())

    if UPDATE:
        (GOLDEN_DIR / "view_abs.pml").write_text(text + "\n")
        return

    expected = _normalise((GOLDEN_DIR / "view_abs.pml").read_text())
    assert text == expected


def test_chimerax_golden():
    files = get_exporter("chimerax").build(_export())

    for name in ("view.cxc", "dw_ab.defattr"):
        text = _normalise(files[name].decode())
        if UPDATE:
            GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
            (GOLDEN_DIR / name).write_text(text + "\n")
            continue
        expected = _normalise((GOLDEN_DIR / name).read_text())
        assert text == expected, f"{name} differs from the golden"


def _export_with_camera() -> ResolvedExport:
    from app.services.structure.exporters.camera import CameraPose
    from app.services.structure.view_spec import CameraSpec, ViewSpec

    export = _export()
    export.spec = ViewSpec(
        scene={"camera": CameraSpec(
            position=[10.0, 20.0, 30.0],
            target=[1.0, 2.0, 3.0],
            up=[0.0, 1.0, 0.0],
            fov=45.0,
            radius=12.0,
        )},
    )
    export.camera = CameraPose(
        position=(10.0, 20.0, 30.0),
        target=(1.0, 2.0, 3.0),
        up=(0.0, 1.0, 0.0),
        fov=45.0,
        radius=12.0,
    )
    return export


def test_pymol_camera_golden():
    files = get_exporter("pymol").build(_export_with_camera())
    text = _normalise(files["view.pml"].decode())

    if UPDATE:
        (GOLDEN_DIR / "view_camera.pml").write_text(text + "\n")
        return

    expected = _normalise((GOLDEN_DIR / "view_camera.pml").read_text())
    assert text == expected


def test_chimerax_camera_golden():
    files = get_exporter("chimerax").build(_export_with_camera())
    text = _normalise(files["view.cxc"].decode())

    if UPDATE:
        (GOLDEN_DIR / "view_camera.cxc").write_text(text + "\n")
        return

    expected = _normalise((GOLDEN_DIR / "view_camera.cxc").read_text())
    assert text == expected


def test_csv_golden():
    files = get_exporter("csv").build(_export())
    text = files["dw_ab.csv"].decode()

    if UPDATE:
        (GOLDEN_DIR / "dw_ab.csv").write_text(text)
        return

    expected = (GOLDEN_DIR / "dw_ab.csv").read_text()
    assert text == expected


# --- Smoke runs against the real programs (skipped when not installed) --------

def _structure_file(tmp_path: Path) -> Path:
    """A tiny but valid mmCIF with the residues the fixture refers to."""
    cif = """data_test
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . CYS A 1 14 ? 0.0 0.0 0.0 1.0 0.0 14 A 1
ATOM 2 C CA . CYS A 1 14 ? 1.5 0.0 0.0 1.0 0.0 14 A 1
ATOM 3 N N . THR A 1 23 ? 3.0 0.0 0.0 1.0 0.0 23 A 1
ATOM 4 C CA . THR A 1 23 ? 4.5 0.0 0.0 1.0 0.0 23 A 1
ATOM 5 N N . ALA A 1 30 ? 6.0 0.0 0.0 1.0 0.0 30 A 1
ATOM 6 C CA . ALA A 1 30 ? 7.5 0.0 0.0 1.0 0.0 30 A 1
ATOM 7 N N . GLY A 1 31 ? 9.0 0.0 0.0 1.0 0.0 31 A 1
ATOM 8 C CA . GLY A 1 31 ? 10.5 0.0 0.0 1.0 0.0 31 A 1
ATOM 9 N N . VAL A 1 50 ? 12.0 0.0 0.0 1.0 0.0 150 A 1
ATOM 10 C CA . VAL A 1 50 ? 13.5 0.0 0.0 1.0 0.0 150 A 1
#
"""
    path = tmp_path / "9jmt.cif"
    path.write_text(cif)
    return path


def _write_bundle(tmp_path: Path):
    structure = _structure_file(tmp_path)
    export = _export()
    for name, content in get_exporter("pymol").build(export).items():
        (tmp_path / name).write_bytes(content)
    for name, content in get_exporter("chimerax").build(export).items():
        (tmp_path / name).write_bytes(content)
    return structure


def _pymol_argv() -> list[str] | None:
    """An interpreter that can actually import PyMOL.

    The `pymol` wrapper on PATH runs whatever `python3` comes first, which in a
    virtualenv cannot import PyMOL. Prefer a system interpreter that can.
    """
    candidates = [
        ["/usr/bin/python3", "-m", "pymol"],
        ["python3", "-m", "pymol"],
    ]
    for prefix in candidates:
        try:
            probe = subprocess.run(prefix + ["-cq", "-d", "pass"], capture_output=True, timeout=120)
        except (OSError, subprocess.SubprocessError):
            continue
        if probe.returncode == 0 and b"No module named" not in probe.stderr:
            return prefix + ["-cq", "view.pml"]
    if shutil.which("pymol"):
        return ["pymol", "-cq", "view.pml"]
    return None


@pytest.mark.skipif(_pymol_argv() is None, reason="PyMOL is not installed")
def test_pymol_script_runs_without_errors(tmp_path):
    _write_bundle(tmp_path)
    argv = _pymol_argv()
    assert argv is not None

    result = subprocess.run(
        argv,
        cwd=tmp_path,
        capture_output=True,
        text=True,
        timeout=300,
    )
    output = result.stdout + result.stderr
    # -cq still exits 0 on script errors, so the log is the real assertion.
    problems = [line for line in output.splitlines() if "Error" in line or "Traceback" in line]
    assert not problems, "\n".join(problems[:10])


@pytest.mark.skipif(shutil.which("chimerax") is None, reason="ChimeraX is not installed")
def test_chimerax_script_runs_without_errors(tmp_path):
    _write_bundle(tmp_path)

    result = subprocess.run(
        ["chimerax", "--nogui", "--exit", "--script", "view.cxc"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        timeout=600,
    )
    output = result.stdout + result.stderr
    assert "Traceback" not in output, output[-2000:]
    assert "UserError" not in output, output[-2000:]
