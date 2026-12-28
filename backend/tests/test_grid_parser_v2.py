"""
Unit tests for Grid Search Parser v2 (grid_parser_v2.py).
"""

import tempfile
from pathlib import Path
import pytest

from app.services.fitting.chemex_output.grid_parser_v2 import (
    is_v2_grid_dir,
    list_v2_2d_pairs,
    parse_v2_grid_summary,
    load_v2_1d_profiles,
    load_v2_2d_surface,
    parse_v2_grid_directory,
)


def _setup_synthetic_v2_grid(grid_dir: Path):
    summary_content = """status = "complete"
selected_chi_square = 120.5
factor_count = 1

[[selected_axes]]
parameter_id = "p_kex_ab"
name = "kex_ab"
value = 250.0

[[selected_axes]]
parameter_id = "p_pb"
name = "pb"
value = 0.05
"""
    (grid_dir / "summary.toml").write_text(summary_content, encoding="utf-8")

    prof_1d = grid_dir / "Profiles" / "1D"
    prof_1d.mkdir(parents=True)
    kex_tsv = "kex_ab\tchi_square\tselected\n100.0\t180.0\tfalse\n250.0\t120.5\ttrue\n500.0\t210.0\tfalse\n"
    (prof_1d / "kex_ab.tsv").write_text(kex_tsv, encoding="utf-8")

    pb_tsv = "pb\tchi_square\tselected\n0.01\t190.0\tfalse\n0.05\t120.5\ttrue\n0.10\t220.0\tfalse\n"
    (prof_1d / "pb.tsv").write_text(pb_tsv, encoding="utf-8")

    prof_2d = grid_dir / "Profiles" / "2D"
    prof_2d.mkdir(parents=True)
    surface_tsv = """kex_ab\tpb\tchi_square\tselected
100.0\t0.01\t250.0\tfalse
100.0\t0.05\t190.0\tfalse
250.0\t0.01\t180.0\tfalse
250.0\t0.05\t120.5\ttrue
500.0\t0.01\t290.0\tfalse
500.0\t0.05\t210.0\tfalse
"""
    (prof_2d / "kex_ab__pb.tsv").write_text(surface_tsv, encoding="utf-8")

    (grid_dir / "grid_1d.pdf").write_text("%PDF-1.4\n", encoding="utf-8")
    (grid_dir / "grid_2d.pdf").write_text("%PDF-1.4\n", encoding="utf-8")


def test_is_v2_grid_dir():
    with tempfile.TemporaryDirectory() as tmp_dir:
        p = Path(tmp_dir)
        assert not is_v2_grid_dir(p)
        _setup_synthetic_v2_grid(p)
        assert is_v2_grid_dir(p)


def test_parse_v2_grid_summary():
    with tempfile.TemporaryDirectory() as tmp_dir:
        p = Path(tmp_dir)
        _setup_synthetic_v2_grid(p)
        summary = parse_v2_grid_summary(p)
        assert summary["status"] == "complete"
        assert summary["selected_chi_square"] == 120.5
        assert summary["factor_count"] == 1
        assert len(summary["selected_axes"]) == 2
        assert summary["selected_axes"][0]["name"] == "kex_ab"
        assert summary["selected_axes"][0]["value"] == 250.0


def test_load_v2_1d_profiles():
    with tempfile.TemporaryDirectory() as tmp_dir:
        p = Path(tmp_dir)
        _setup_synthetic_v2_grid(p)
        profs = load_v2_1d_profiles(p)
        assert len(profs) == 2
        p_names = [p_item["parameter"] for p_item in profs]
        assert "kex_ab" in p_names or "KEX_AB" in p_names
        kex_prof = next(p_item for p_item in profs if "kex" in p_item["parameter"].lower())
        assert kex_prof["min_val"] == 250.0
        assert kex_prof["min_chisqr"] == 120.5
        assert kex_prof["selected_val"] == 250.0
        assert len(kex_prof["x"]) == 3
        assert len(kex_prof["delta_chisqr"]) == 3
        assert kex_prof["delta_chisqr"][1] == 0.0


def test_load_v2_2d_surface():
    with tempfile.TemporaryDirectory() as tmp_dir:
        p = Path(tmp_dir)
        _setup_synthetic_v2_grid(p)
        surf = load_v2_2d_surface(p, "kex_ab", "pb")
        assert surf["x_param"] == "KEX_AB"
        assert surf["y_param"] == "PB"
        assert len(surf["x"]) == 3
        assert len(surf["y"]) == 2
        assert surf["min_point"]["chisqr"] == 120.5
        assert surf["min_point"]["x"] == 250.0
        assert surf["min_point"]["y"] == 0.05
        assert len(surf["z_chisqr"]) == 2
        assert len(surf["z_chisqr"][0]) == 3


def test_parse_v2_grid_directory():
    with tempfile.TemporaryDirectory() as tmp_dir:
        p = Path(tmp_dir)
        _setup_synthetic_v2_grid(p)
        model = parse_v2_grid_directory(p)
        assert model is not None
        assert model.has_grid is True
        assert len(model.parameters) == 2
        assert model.best_point is not None
        assert model.best_point.chisqr == 120.5
        assert model.best_point.values.get("KEX_AB") == 250.0 or model.best_point.values.get("kex_ab") == 250.0
        assert model.grid_1d_pdf is not None
        assert model.grid_2d_pdf is not None


# Real ChemEx 2026.9.2 output. The file names hold the values of the conditions
# ("kex_ab__25.0c__pb__25.0c.tsv"); only summary.toml says what they are.
TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"
ONE_CONDITION = TREES / "grid_one_condition" / "STEP1" / "Grid"
TWO_TEMPERATURES = TREES / "grid_two_temperatures" / "STEP1" / "Grid"
SAMPLE = "T->25.0C, [P]->1.000E-03M, [L]->5.000E-04M"


def test_names_with_one_set_of_conditions():
    kex, pb, dw = f"KEX_AB, {SAMPLE}", f"PB, {SAMPLE}", "DW_AB, NUC->14N, T->25.0C"
    assert {p["parameter"]: p["selected_val"] for p in load_v2_1d_profiles(ONE_CONDITION)} == {
        kex: 600.0,
        pb: pytest.approx(0.0034641),
        dw: 8.0,
    }
    assert {(p1, p2) for p1, p2, _ in list_v2_2d_pairs(ONE_CONDITION)} == {(kex, pb), (kex, dw), (pb, dw)}
    model = parse_v2_grid_directory(ONE_CONDITION)
    assert set(model.parameters) == set(model.specs) == set(model.best_point.values) == {kex, pb, dw}


def test_each_temperature_has_its_own_axis():
    profiles = {p["parameter"]: p for p in load_v2_1d_profiles(TWO_TEMPERATURES)}
    assert set(profiles) == {"KEX_AB, T->25.0C", "KEX_AB, T->35.0C", "PB, T->25.0C", "PB, T->35.0C"}
    assert profiles["KEX_AB, T->25.0C"]["x"] == pytest.approx([100.0, 200.0, 400.0])
    assert profiles["KEX_AB, T->35.0C"]["x"] == pytest.approx([200.0, 400.0, 600.0])

    warm = load_v2_2d_surface(TWO_TEMPERATURES, "KEX_AB, T->35.0C", "PB, T->35.0C")
    assert (warm["x_param"], warm["y_param"]) == ("KEX_AB, T->35.0C", "PB, T->35.0C")
    assert warm["x"] == pytest.approx([200.0, 400.0, 600.0])
    assert warm["pairs"] == [["KEX_AB, T->25.0C", "PB, T->25.0C"], ["KEX_AB, T->35.0C", "PB, T->35.0C"]]


def test_no_other_surface_is_shown_for_a_pair_without_one():
    with pytest.raises(FileNotFoundError):
        load_v2_2d_surface(TWO_TEMPERATURES, "KEX_AB, T->25.0C", "PB, T->35.0C")


def test_negative_and_positive_temperatures_are_not_confused(tmp_path: Path):
    (tmp_path / "Profiles" / "1D").mkdir(parents=True)
    summary = 'status = "complete"\n'
    for sign, value in (("", 5.0), ("-", 7.0)):
        token = f"pb__{sign}5.0c"
        (tmp_path / "Profiles" / "1D" / f"{token}.tsv").write_text(
            f"{token}\tchi_square\tselected\n1.0\t3.0\tfalse\n{value}\t2.0\ttrue\n", encoding="utf-8"
        )
        param_id = f"__PB__{sign.replace('-', '_')}5_0C"
        summary += f"\n[[selected_axes]]\nparameter_id = '{param_id}'\nname = '[PB, T->{sign}5.0C]'\nvalue = {value}\n"
    (tmp_path / "summary.toml").write_text(summary, encoding="utf-8")
    assert {p["parameter"]: p["min_val"] for p in load_v2_1d_profiles(tmp_path)} == {"PB, T->5.0C": 5.0, "PB, T->-5.0C": 7.0}
