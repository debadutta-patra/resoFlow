"""Golden-file tests for the structure-view exporters.

The scripts are compared byte-for-byte against committed fixtures. Anything
that changes what PyMOL/ChimeraX is told must change the golden deliberately,
so a refactor cannot silently alter a published figure.

Regenerate with::

    RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py
"""

from __future__ import annotations

import json
import math
import os
import re
import shutil
import subprocess
from dataclasses import replace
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


@pytest.mark.parametrize(
    ("options", "goldens"),
    [
        (
            {},
            {
                "view.cxc": "view.cxc",
                "dw_ab.defattr": "dw_ab.defattr",
                "dw_ab_width.defattr": "dw_ab_width.defattr",
            },
        ),
        (
            {"palette": "viridis", "transform": "abs"},
            {
                "view.cxc": "view_abs.cxc",
                "dw_ab.defattr": "dw_ab.defattr",
                "dw_ab_color.defattr": "dw_ab_color.defattr",
                "dw_ab_width.defattr": "dw_ab_width.defattr",
            },
        ),
    ],
    ids=["signed", "abs"],
)
def test_chimerax_golden(options, goldens):
    files = get_exporter("chimerax").build(_export(**options))
    assert set(files) == set(goldens)

    for name, golden in goldens.items():
        text = _normalise(files[name].decode())
        if UPDATE:
            GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
            (GOLDEN_DIR / golden).write_text(text + "\n")
            continue
        expected = _normalise((GOLDEN_DIR / golden).read_text())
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


# --- PyMOL width --------------------------------------------------------------

def _export_of(
    values: dict[int, float | None],
    transform: str = "signed",
    palette: str = "blue_white_red",
    **spec,
) -> ResolvedExport:
    """Residues of chain A with these values."""
    from app.services.structure.view_spec import ViewSpec

    export = _export(palette=palette)
    export.spec = ViewSpec(**spec)
    export.residues = [
        ResolvedResidue(
            f"{number}N", number, "A", "ALA", "A", number, number, None, "", "ALA",
            value, None, "ok" if value is not None else "no_data", "N", "per_residue",
        )
        for number, value in values.items()
    ]
    export.color_range = resolve_color_range(
        [v for v in values.values() if v is not None], transform, export.spec.color.scale
    )
    return export


def _pml(values: dict[int, float | None], **options) -> str:
    return get_exporter("pymol").build(_export_of(values, **options))["view.pml"].decode()


def _cxc(values: dict[int, float | None], **options) -> dict[str, str]:
    files = get_exporter("chimerax").build(_export_of(values, **options))
    return {name: content.decode() for name, content in files.items()}


def _attribute(files: dict[str, str], name: str) -> dict[int, float]:
    """The numbers of one attribute file, by residue."""
    return {
        int(number): float(value)
        for number, value in re.findall(r"^\t/A:(-?\d+)\t(\S+)$", files[name], re.MULTILINE)
    }


def _widths(script: str) -> dict[int, float]:
    section = script.split("# ---- Tube width")[1]
    return {
        int(number.replace("\\", "")): float(width)
        for number, width in re.findall(r'resi (\S+)", "b=([\d.]+)"', section)
    }


def test_pymol_width_follows_the_magnitude():
    script = _pml({1: -6.0, 2: -3.0, 3: 0.0, 4: 3.0, 5: 6.0, 6: None})

    # A value and its negative are equally wide, from 0.2 to 1.5.
    assert _widths(script) == {1: 1.5, 2: 0.85, 3: 0.2, 4: 0.85, 5: 1.5}
    # The colour is set from the signed value, before B is given to the width.
    signed = script.index('resi 1", "b=-6.000000"')
    assert signed < script.index("cmd.spectrum(") < script.index('resi 1", "b=1.500"')
    # Residues without a value are thinner than any value.
    assert 'cmd.alter("structure", "b=0.125")' in script


def test_pymol_width_uses_the_log_scale_of_the_view():
    script = _pml({1: 1.0, 2: 10.0, 3: 100.0}, color={"scale": "log"})

    assert _widths(script) == {1: 0.2, 2: 0.85, 3: 1.5}


@pytest.mark.parametrize(
    "representation", [{"data_mode": "color_only"}, {"base": "surface"}]
)
def test_pymol_width_is_uniform_when_only_colour_shows_the_metric(representation):
    script = _pml({1: -6.0, 2: 3.0}, representation=representation)

    assert "putty" not in script
    assert "partial_charge" not in script
    assert "cmd.spectrum(" in script


# --- Colour scale -------------------------------------------------------------

#: A negative value between two positive ones, over two decades.
_FOLDED = {1: 1.0, 2: -10.0, 3: 100.0, 4: None}

_FOLDED_SCALES = pytest.mark.parametrize(
    ("options", "colours", "limits"),
    [
        ({"transform": "abs"}, {1: 1.0, 2: 10.0, 3: 100.0}, (1.0, 100.0)),
        # A log scale has no sign, whatever the transform.
        ({"color": {"scale": "log"}}, {1: 0.0, 2: 1.0, 3: 2.0}, (0.0, 2.0)),
    ],
    ids=["abs", "log"],
)


@_FOLDED_SCALES
def test_pymol_colours_by_the_scale_of_the_view(options, colours, limits):
    for data_mode in ("width_and_color", "color_only"):
        script = _pml(_FOLDED, representation={"data_mode": data_mode}, **options)
        before_colour, after_colour = script.split("cmd.spectrum(")

        written = re.findall(r'resi (\d+)", "b=(\S+)"', before_colour)
        assert {int(n): float(v) for n, v in written} == colours
        assert f"minimum={limits[0]:.6f}, maximum={limits[1]:.6f})" in after_colour
        # The metric keeps its sign, and nothing writes over it.
        assert 'resi 2", "partial_charge=-10.000000"' in before_colour
        assert '"partial_charge=' not in after_colour


@_FOLDED_SCALES
def test_chimerax_colours_by_the_scale_of_the_view(options, colours, limits):
    files = _cxc(_FOLDED, **options)

    assert _attribute(files, "dw_ab_color.defattr") == colours
    assert _attribute(files, "dw_ab.defattr") == {1: 1.0, 2: -10.0, 3: 100.0}
    assert "color byattribute r:resoFlow_color " in files["view.cxc"]
    assert f"range {limits[0]:.6f},{limits[1]:.6f} " in files["view.cxc"]


def test_chimerax_width_follows_the_magnitude():
    files = _cxc({1: -6.0, 2: -3.0, 3: 0.0, 4: 3.0, 5: 6.0, 6: None})

    assert _attribute(files, "dw_ab_width.defattr") == {1: 1.5, 2: 0.85, 3: 0.2, 4: 0.85, 5: 1.5}
    # Way points that keep the number: `min` and `max` would stretch it.
    assert "cartoon byattribute r:resoFlow_width 0.2:0.2 1.5:1.5" in files["view.cxc"]
    # A signed scale colours by the metric itself.
    assert "color byattribute r:resoFlow_metric " in files["view.cxc"]
    assert "dw_ab_color.defattr" not in files


def test_chimerax_width_uses_the_log_scale_of_the_view():
    files = _cxc({1: 1.0, 2: -10.0, 3: 100.0}, color={"scale": "log"})

    assert _attribute(files, "dw_ab_width.defattr") == {1: 0.2, 2: 0.85, 3: 1.5}


@pytest.mark.parametrize(
    "representation", [{"data_mode": "color_only"}, {"base": "surface"}]
)
def test_chimerax_width_is_uniform_when_only_colour_shows_the_metric(representation):
    files = _cxc({1: -6.0, 2: 3.0}, representation=representation)

    assert "resoFlow_width" not in files["view.cxc"]
    assert "dw_ab_width.defattr" not in files


def test_every_attribute_file_holds_one_attribute_and_is_loaded():
    files = _cxc(_FOLDED, transform="abs")
    attribute_files = [name for name in files if name.endswith(".defattr")]

    assert len(attribute_files) == 3
    for name in attribute_files:
        assert files[name].count("attribute: ") == 1
        assert f'defattr "{name}"' in files["view.cxc"]


def test_a_metric_without_negative_values_needs_no_second_number():
    values = {1: 0.002, 2: 0.0035, 3: 0.0061}
    script = _pml(values, transform="abs", representation={"data_mode": "color_only"})

    assert "partial_charge" not in script
    # Three decimals would move both ends of such a range.
    assert "minimum=0.002000, maximum=0.006100)" in script
    assert "dw_ab_color.defattr" not in _cxc(values, transform="abs")


def test_a_manual_log_range_takes_the_logarithm_once():
    def limits(low, high):
        found = resolve_color_range([1.0, 10.0, 100.0], "abs", "log", "manual", low, high)
        return (found.min, found.max)

    # The automatic bound already is a logarithm.
    assert limits(None, 1000) == pytest.approx((0, 3))
    assert limits(0.1, None) == pytest.approx((-1, 2))
    assert limits(0.1, 1000) == pytest.approx((-1, 3))
    # Zero has no logarithm.
    assert limits(0, 1000) == pytest.approx((0, 3))


def test_legend_labels_are_in_the_unit_of_the_metric():
    from app.services.structure.exporters.legend import legend_ticks

    def labels(values, *scale):
        return [text for _position, text in legend_ticks(resolve_color_range(values, *scale))]

    assert labels([0.0035, 1000.0], "abs", "log") == ["0.0035", "log scale", "1000"]
    assert labels([1.0, -4.232], "signed") == ["-4.23", "0.00", "4.23"]
    assert labels([1.0, -4.232], "abs") == ["1.00", "4.23"]


def test_pymol_selector_escapes_negative_numbers_and_blank_chains():
    from app.services.structure.exporters.pymol import _selector

    residue = replace(_residues()[0], auth_res_num=-5, chain=" ")
    assert _selector(residue) == r"structure and chain '' and resi \\-5"


# --- Minimum thickness --------------------------------------------------------

def test_minimum_thickness_reaches_residues_with_and_without_a_value():
    values = {1: -6.0, 2: 3.0, 3: 0.0, 4: None}
    options = {"representation": {"min_width": 0.5}}

    script = _pml(values, **options)
    assert _widths(script) == {1: 1.5, 2: 1.125, 3: 0.75}
    assert 'cmd.alter("structure", "b=0.750")' in script
    files = _cxc(values, **options)
    assert _attribute(files, "dw_ab_width.defattr") == {1: 1.5, 2: 1.125, 3: 0.75}
    assert "0.2:0.2 1.5:1.5 noValueRadius 0.75" in files["view.cxc"]


def test_minimum_thickness_leaves_hidden_residues_alone():
    options = {"representation": {"min_width": 0.5}, "color": {"no_data_style": "hidden"}}

    assert 'cmd.hide("cartoon", "polymer and q=0")' in _pml({1: 1.0, 2: None}, **options)
    assert "noValueRadius" not in _cxc({1: 1.0, 2: None}, **options)["view.cxc"]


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


def _helix_pdb(count: int) -> str:
    """An ideal alpha helix of alanines, which PyMOL draws as one cartoon."""
    # Radius, angle and height of each backbone atom within a residue.
    backbone = {
        "N": (1.55, -27.7, -0.87),
        "CA": (2.29, 0.0, 0.0),
        "C": (1.68, 26.0, 1.07),
        "O": (2.04, 22.0, 2.28),
    }
    lines = []
    for index in range(count):
        for name, (radius, angle, height) in backbone.items():
            phi = math.radians(100.0 * index + angle)
            lines.append(
                f"ATOM  {len(lines) + 1:5d}  {name:<3} ALA A{index + 1:4d}    "
                f"{radius * math.cos(phi):8.3f}{radius * math.sin(phi):8.3f}"
                f"{1.5 * index + height:8.3f}  1.00  0.00           {name[0]}"
            )
    return "\n".join([*lines, "END", ""])


def _draw_in_pymol(tmp_path: Path, script: str) -> tuple[dict, list]:
    """Run a script on the helix. Returns the CA atoms and the drawn vertices.

    Per residue: x, y, z, colour, partial_charge.
    """
    (tmp_path / "9jmt.pdb").write_text(_helix_pdb(29))
    script = script.replace("9jmt.cif", "9jmt.pdb")
    # One statement per line. An identity view keeps the mesh in model space.
    script += (
        "rows = []\n"
        "cmd.iterate_state(1, 'name CA', "
        "'rows.append((int(resi), x, y, z, color, partial_charge))', "
        "space={'rows': rows, 'int': int})\n"
        "rows = [(*row[:4], cmd.get_color_tuple(row[4]), row[5]) for row in rows]\n"
        "import json\n"
        "open('atoms.json', 'w').write(json.dumps(rows))\n"
        "cmd.set_view([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -200, 0, 0, 0, 100, 300, 0])\n"
        "cmd.save('mesh.obj')\n"
    )
    (tmp_path / "view.pml").write_text(script)

    run = subprocess.run(_pymol_argv(), cwd=tmp_path, capture_output=True, text=True, timeout=300)
    assert (tmp_path / "mesh.obj").exists(), (run.stdout + run.stderr)[-2000:]

    vertices = [
        tuple(float(number) for number in line.split()[1:4])
        for line in (tmp_path / "mesh.obj").read_text().splitlines()
        if line.startswith("v ")
    ]
    atoms = {row[0]: row[1:] for row in json.loads((tmp_path / "atoms.json").read_text())}
    return atoms, vertices


@pytest.mark.skipif(_pymol_argv() is None, reason="PyMOL is not installed")
def test_width_and_colour_drawn_in_pymol(tmp_path):
    """Measure the tube PyMOL draws: a script can run cleanly and do nothing."""
    values = {n: (n - 15) * 0.5 for n in range(3, 28)} | {1: None, 2: None, 28: None, 29: None}
    atoms, vertices = _draw_in_pymol(tmp_path, _pml(values))
    # The tube runs through the CA atoms, so the nearest vertex is one radius away.
    radius = {
        number: min(math.dist(atom[:3], vertex) for vertex in vertices)
        for number, atom in atoms.items()
    }

    for number in range(3, 28):
        expected = 0.4 * (0.2 + 1.3 * abs(values[number]) / 6.0)
        assert radius[number] == pytest.approx(expected, abs=0.02), number
        assert atoms[number][4] == pytest.approx(values[number], abs=1e-3)
    assert radius[2] == pytest.approx(0.05, abs=0.01)

    # The colour keeps the sign: blue below zero, red above, grey without a value.
    red, _green, blue = atoms[3][3]
    assert blue > red
    red, _green, blue = atoms[27][3]
    assert red > blue
    assert len(set(atoms[2][3])) == 1


@pytest.mark.skipif(_pymol_argv() is None, reason="PyMOL is not installed")
@pytest.mark.parametrize("data_mode", ["width_and_color", "color_only"])
@pytest.mark.parametrize(
    ("options", "values"),
    [
        ({"transform": "abs"}, {n: (n - 15) * 0.5 for n in range(3, 28)}),
        (
            {"color": {"scale": "log"}},
            {n: (-1) ** n * 10 ** ((n - 3) / 8) for n in range(3, 28)},
        ),
        # Every residue has the same |value|: the middle colour, as on screen.
        ({"transform": "abs"}, {n: (-1) ** n * 4.2 for n in range(3, 28)}),
    ],
    ids=["abs", "log", "one-magnitude"],
)
def test_folded_colours_drawn_in_pymol(tmp_path, options, values, data_mode):
    """|value| and log scales: every residue gets the colour it has on screen."""
    from app.services.structure.exporters.colors import normalize_value
    from app.services.structure.exporters.palettes import sample_hex

    export = _export_of(
        values, palette="viridis", representation={"data_mode": data_mode}, **options
    )
    script = get_exporter("pymol").build(export)["view.pml"].decode()
    atoms, _vertices = _draw_in_pymol(tmp_path, script)

    for number, value in values.items():
        expected = sample_hex(export.palette, normalize_value(value, export.color_range))
        rgb = [int(expected[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        assert atoms[number][3] == pytest.approx(rgb, abs=0.02), (number, value)
        assert atoms[number][4] == pytest.approx(value, abs=1e-3)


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
