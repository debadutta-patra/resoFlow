"""Errors of k_ex and p_B from the grids of ChemEx 2026.9.

``two_temperatures_grid`` is a real CEST fit (ChemEx 2026.9.2) of 14N and 55N with a grid over
KEX_AB and PB, the 28 Hz data at 25 C and the 67 Hz data at 35 C. The same data fitted without
a grid gave the covariance errors in ``CONTINUOUS``.
"""

import json
import re
import shutil
from pathlib import Path

import matplotlib.pyplot as plt
import pytest

from app.services.export.plot_export import _render_grid_1d_plots
from app.services.fitting.chemex_output.grid_parser_v2 import load_v2_1d_profiles
from app.services.reporting.figures import _draw_1d_grid_profile
from app.services.reporting.model import ReportModel, build_report_model
from app.services.reporting.render import build_grid_1d_data
from app.services.reporting.uncertainty import UncertaintyResolver, UncertaintySource

TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"
TWO = TREES / "two_temperatures_grid"
COLD, WARM = "T->25.0C", "T->35.0C"

#: value, error (p_B in percent)
CONTINUOUS = {
    ("kex_ab", COLD): (520.7, 36.0),
    ("kex_ab", WARM): (579.1, 29.4),
    ("pb", COLD): (0.4370, 0.0167),
    ("pb", WARM): (0.3850, 0.0071),
}


def _one_temperature(target: Path, named: bool) -> Path:
    """The fit as with the values and the grid at 25 C only, or as with no temperature given."""
    shutil.copytree(TWO, target)
    for path in (target / "Grid" / "Profiles").rglob("*35.0c*"):
        path.unlink()
    for path in [*(target / "Parameters").glob("*.toml"), target / "Grid" / "summary.toml"]:
        sections = re.split(r"(?m)^(?=\[)", path.read_text(encoding="utf-8"))
        path.write_text(
            "".join(
                "".join(line for line in s.splitlines(True) if WARM not in line)
                for s in sections if WARM not in s.partition("\n")[0] and "35_0C" not in s
            ),
            encoding="utf-8",
        )
    if not named:
        for path in [p for p in target.rglob("*") if p.is_file()]:
            text = path.read_text(encoding="utf-8")
            for part in (f", {COLD}", "__25.0c", "__25_0C"):
                text = text.replace(part, "")
            path.write_text(text, encoding="utf-8")
            path.rename(path.with_name(path.name.replace("__25.0c", "")))
    return target


def _model(run: Path) -> ReportModel:
    return build_report_model(run, analysis_name="fit", analysis_type="CEST", fixed_timestamp="2026-01-01T00:00:00+00:00")


def _bare(name: str) -> str:
    return name.partition(",")[0].strip().lower()


def _errors(res) -> tuple:
    return res.err_low, res.err_high, res.err_low_95, res.err_high_95


@pytest.mark.parametrize("name, conditions", CONTINUOUS)
def test_each_temperature_has_the_errors_of_its_own_profile(name, conditions):
    res = UncertaintyResolver(TWO).resolve(name, conditions=conditions)
    value, error = CONTINUOUS[name, conditions]
    assert res.source == UncertaintySource.GRID
    # The value is the best point of the grid, so that the interval is not centred on it
    low, high = res.value - res.err_low, res.value + res.err_high
    assert (low + high) / 2 == pytest.approx(value, abs=0.5 * error)
    assert (high - low) / 2 == pytest.approx(error, rel=0.35)
    assert res.err_low_95 > res.err_low and res.err_high_95 > res.err_high


@pytest.mark.parametrize("named", [True, False])
def test_one_temperature_or_none(tmp_path, named):
    one = UncertaintyResolver(_one_temperature(tmp_path / "Output", named))
    both = UncertaintyResolver(TWO)
    for name in ("kex_ab", "pb"):
        res = one.resolve(name)
        assert res.source == UncertaintySource.GRID
        assert _errors(res) == _errors(both.resolve(name, conditions=COLD))


def test_the_report_shows_and_keeps_every_profile(tmp_path):
    run = Path(shutil.copytree(TWO, tmp_path / "Output"))
    model = _model(run)
    shown = [(name, param.conditions, param.source.value) for name, param in model.global_params]
    for name in ("kex_ab", "pb"):
        assert [s[1:] for s in shown if _bare(s[0]) == name] == [("25.0 °C", "GRID"), ("35.0 °C", "GRID")]

    # The stored model names the profiles, so that one does not replace another
    stored = json.loads(json.dumps(model.to_dict()))["grid_1d"]
    assert sorted(stored) == [f"{n}, {c}" for n in ("KEX_AB", "PB") for c in (COLD, WARM)]
    for grid in (model.grid_1d, stored):
        plots = build_grid_1d_data(grid)
        assert len(plots) == 4 and len({p["svg"] for p in plots}) == 4
    assert len(_render_grid_1d_plots(model)) == 4


def test_populations_are_drawn_in_percent():
    fig, ax = plt.subplots()
    profile = next(p for p in load_v2_1d_profiles(TWO / "Grid") if p["parameter"].startswith("PB"))
    _draw_1d_grid_profile(ax, profile)
    assert ax.get_xlabel() == "p_b (%)"
    assert ax.lines[0].get_xdata()[[0, -1]] == pytest.approx([0.34, 0.52])
    plt.close(fig)


def test_a_later_step_that_fits_again_keeps_its_own_errors():
    """STEP1 is a coarse grid (k_ex 300), STEP2 fits k_ex to 379.9 and has samples."""
    last = UncertaintyResolver(TREES / "cest_step_grid")
    assert last.grid_1d_cache
    for name in ("kex_ab", "pb"):
        assert last.resolve(name).source == UncertaintySource.RESAMPLED
    first = UncertaintyResolver(TREES / "cest_step_grid", step_name="STEP1").resolve("kex_ab")
    assert first.source == UncertaintySource.GRID
    # chi2 rises by 567 and 198 over 200 s^-1: 200 / sqrt(567) and 200 / sqrt(198)
    assert (first.err_low, first.err_high) == pytest.approx((8.4, 14.2), abs=0.1)


def test_a_minimum_on_the_edge_has_no_grid_error():
    """The range of the grid says nothing about the error if chi2 may fall further outside it."""
    resolver = UncertaintyResolver(TREES / "cest_grid_edge", step_name="STEP1")
    assert resolver.grid_1d_cache
    for name in ("kex_ab", "pb"):
        res = resolver.resolve(name)
        assert (res.source, res.err_low, res.err_high) == (UncertaintySource.NONE, None, None)


def test_conditions_with_concentrations():
    """k_ex names the concentrations, too. Its minimum is on the edge of the grid, that of p_B is not."""
    resolver = UncertaintyResolver(TREES / "grid_one_condition", step_name="STEP1")
    assert len(resolver.grid_1d_cache) == 3
    assert resolver.resolve("kex_ab").source == UncertaintySource.NONE
    assert resolver.resolve("pb").source == UncertaintySource.GRID


def test_a_grid_without_conditions():
    assert UncertaintyResolver(TREES / "grid_fit").resolve("pb").source == UncertaintySource.GRID


@pytest.mark.parametrize("name, errors", [("kex_ab", (0.90245, 15.77795)), ("pb", (0.00067698, 0.00053322))])
def test_errors_from_grids_of_chemex_2026_6_are_unchanged(name, errors):
    resolver = UncertaintyResolver(TREES.parent / "chemex_trees" / "cest_step_grid", step_name="STEP1")
    res = resolver.resolve(name)
    assert res.source == UncertaintySource.GRID
    assert (res.err_low, res.err_high) == pytest.approx(errors, rel=1e-4)
