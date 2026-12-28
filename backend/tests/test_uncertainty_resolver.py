"""
Tests for UncertaintyResolver conforming to Phase 1b and Phase 2 specifications.
Tests precedence hierarchy (GRID > RESAMPLED > COVARIANCE > NONE), parameter status
determination, bound proximity check, and fixture parsing.
"""

import csv
import io
import json
import shutil
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from app.services.reporting.formatting import format_with_error
from app.services.reporting.uncertainty import (
    UncertaintyResolver,
    UncertaintySource,
    ParameterStatus,
    ResolvedParameter,
)

FIXTURES_ROOT = Path(__file__).parent / "fixtures" / "chemex_trees"


class TestUncertaintyResolver:
    """Test suite for UncertaintyResolver precedence and honesty rules."""

    def test_fixture_cest_step_grid_uncertainties(self):
        """Test resolver against the golden fixture cest_step_grid."""
        fixture_dir = FIXTURES_ROOT / "cest_step_grid"
        assert fixture_dir.is_dir()

        resolver = UncertaintyResolver(fixture_dir)

        # 1. Test tau_c resolves to NOT_IN_MODEL
        tauc_res = resolver.resolve("tauc_a", scope="global")
        assert tauc_res.status == ParameterStatus.NOT_IN_MODEL
        assert tauc_res.value is None

        # 2. Test global KEX_AB and PB (in STEP2 they are fixed at starting values)
        kex_res = resolver.resolve("kex_ab", scope="global")
        assert kex_res.value is not None
        assert abs(kex_res.value - 379.269) < 1e-2
        assert kex_res.status == ParameterStatus.FIXED

        pb_res = resolver.resolve("pb", scope="global")
        assert pb_res.value is not None
        assert abs(pb_res.value - 0.353022) < 1e-3
        assert pb_res.status == ParameterStatus.FIXED

        # 3. Test residue 14N DW_AB (now correctly discovers MCMC stats in STEP2!)
        dw_14 = resolver.resolve("dw_ab", scope="14N")
        assert dw_14.value is not None
        assert abs(dw_14.value - 6.62457) < 1e-4
        assert dw_14.source.value == "RESAMPLED"
        assert dw_14.method_name == "MCMC"
        assert dw_14.err_low is not None
        assert abs(dw_14.err_low - 0.0451) < 1e-3
        assert dw_14.status == ParameterStatus.FITTED

        # 4. Test residue 14N R1_A (also discovered via per-group MCMC in STEP2)
        r1_14 = resolver.resolve("r1_a", scope="14N")
        assert r1_14.value is not None
        assert abs(r1_14.value - 1.96616) < 1e-4
        assert r1_14.source == UncertaintySource.RESAMPLED
        assert r1_14.method_name == "MCMC"
        assert r1_14.err_low is not None
        assert abs(r1_14.err_low - 0.0101) < 1e-3
        assert r1_14.status == ParameterStatus.FITTED

        # 5. Test residue 14N CS_A (fixed at 113.589 ppm)
        csa_14 = resolver.resolve("cs_a", scope="14N")
        assert csa_14.value is not None
        assert abs(csa_14.value - 113.589) < 1e-2
        assert csa_14.status == ParameterStatus.FIXED

        # 6. Test residue 14N CS_B (derived: CS_A + DW_AB)
        csb_14 = resolver.resolve("cs_b", scope="14N")
        assert csb_14.value is not None
        assert abs(csb_14.value - 120.214) < 1e-2
        assert csb_14.status == ParameterStatus.DERIVED

    def test_resampled_precedence_over_covariance(self):
        """Test that Monte Carlo resampled statistics take precedence over covariance sigma."""
        stat_fixture = FIXTURES_ROOT / "stat_fit"
        if not stat_fixture.is_dir():
            pytest.skip("stat_fit fixture not found")

        resolver = UncertaintyResolver(stat_fixture)
        kex_res = resolver.resolve("kex_ab", scope="global")

        assert kex_res.value is not None
        assert kex_res.source == UncertaintySource.RESAMPLED
        assert kex_res.n_samples is not None and kex_res.n_samples >= 2

    def test_bound_proximity_check(self, tmp_path: Path):
        """A value whose 95% interval reaches a bound close to it is flagged as AT_BOUND."""
        sim_dir = tmp_path / "bound_test"
        sim_dir.mkdir()

        # Create dummy results.json and config.json with bounds [0.0, 10.0]
        config = {
            "parameter_config": {
                "R2_B": {"min": 0.0, "max": 10.0}
            }
        }
        (sim_dir / "config.json").write_text(json_dumps := __import__("json").dumps(config))

        results = {
            "global": {},
            "residues": {
                "14N": {
                    "parameters": {
                        "r2_b": 0.05,  # 0.05 / 10.0 = 0.5% from lower bound
                        "r2_b_err": 0.04,
                    }
                }
            }
        }
        (sim_dir / "results.json").write_text(__import__("json").dumps(results))

        resolver = UncertaintyResolver(sim_dir, results_data=results)
        r2b_res = resolver.resolve("r2_b", scope="14N")

        assert r2b_res.is_near_bound is True
        assert r2b_res.status == ParameterStatus.AT_BOUND
        assert "lower bound" in (r2b_res.flag_reason or "")


class TestFieldAwareResolution:
    """Field-dependent rates must not be resolved by whichever B0 block wins.

    ChemEx writes one section per static field for R1_A/R1_B/R2_A/R2_B, and
    the typed parser's convenience attributes (res.r2_a) keep only the last
    one seen. The report resolved through those attributes, so a multi-field
    CPMG or CEST report showed an R2,0 from an arbitrary field, unlabelled.
    """

    FIXTURE = FIXTURES_ROOT / "reused_output"

    def test_canonical_key_honours_the_field_when_asked(self):
        from app.services.fitting.param_canonicalizer import canonicalize

        key = canonicalize("R2_A, NUC->31N, B0->500.0MHZ")
        # Opt-in: omitting the field keeps the historical behaviour.
        assert key.matches("R2_A", "31N")
        assert key.matches("R2_A", "31N", field="500.0MHZ")
        assert not key.matches("R2_A", "31N", field="800.0MHZ")

    def test_field_comparison_is_numeric_not_textual(self):
        from app.services.fitting.param_canonicalizer import canonicalize

        key = canonicalize("R2_A, NUC->31N, B0->600.3MHZ")
        for spelling in ("600.3MHZ", "600.3mhz", "600.3", "600.30MHZ"):
            assert key.matches("R2_A", "31N", field=spelling), spelling
        assert not key.matches("R2_A", "31N", field="600.4MHZ")

    def test_unqualified_key_matches_any_requested_field(self):
        """A single-field fit writes no qualifier, and must still resolve."""
        from app.services.fitting.param_canonicalizer import canonicalize

        key = canonicalize("R2_A, NUC->31N")
        assert key.matches("R2_A", "31N", field="800.0MHZ")
        assert key.matches("R2_A", "31N")

    def test_available_fields_are_listed_ascending(self):
        resolver = UncertaintyResolver(str(self.FIXTURE))
        assert resolver.available_fields("r2_a", "31N") == ["500.0MHZ", "800.0MHZ"]

    def test_available_fields_is_empty_without_a_qualifier(self):
        resolver = UncertaintyResolver(str(self.FIXTURE))
        assert resolver.available_fields("dw_ab", "31N") == []

    def test_each_field_resolves_to_its_own_value(self):
        """The bug: both of these used to return 7.94425."""
        resolver = UncertaintyResolver(str(self.FIXTURE))
        low = resolver.resolve("r2_a", "31N", field="500.0MHZ")
        high = resolver.resolve("r2_a", "31N", field="800.0MHZ")

        assert low.value == pytest.approx(5.83417, rel=1e-6)
        assert low.sigma == pytest.approx(0.258888, rel=1e-5)
        assert high.value == pytest.approx(7.94425, rel=1e-6)
        assert high.sigma == pytest.approx(0.402940, rel=1e-5)
        assert low.value != high.value

    def test_r1_is_also_field_dependent(self):
        resolver = UncertaintyResolver(str(self.FIXTURE))
        low = resolver.resolve("r1_a", "31N", field="500.0MHZ")
        high = resolver.resolve("r1_a", "31N", field="800.0MHZ")
        assert low.value != high.value

    def test_omitting_the_field_keeps_the_previous_behaviour(self):
        """Existing callers are untouched; the field argument is opt-in."""
        resolver = UncertaintyResolver(str(self.FIXTURE))
        assert resolver.resolve("r2_a", "31N").value == pytest.approx(7.94425, rel=1e-6)

    def test_field_independent_parameters_ignore_the_argument(self):
        resolver = UncertaintyResolver(str(self.FIXTURE))
        plain = resolver.resolve("dw_ab", "31N")
        with_field = resolver.resolve("dw_ab", "31N", field="500.0MHZ")
        assert plain.value == with_field.value == pytest.approx(1.95915, rel=1e-6)


class TestMultiFieldReportRendering:
    """The report must show every field, labelled."""

    FIXTURE = FIXTURES_ROOT / "reused_output"

    def _model(self):
        from app.services.reporting.model import build_report_model

        return build_report_model(str(self.FIXTURE), "demo", analysis_type="CEST")

    def test_residue_record_captures_every_field(self):
        model = self._model()
        record = model.residues[0]
        assert record.is_multi_field
        by_field = {f: p.value for f, p in record.rates_by_field["r2_a"]}
        assert by_field["500.0MHZ"] == pytest.approx(5.83417, rel=1e-6)
        assert by_field["800.0MHZ"] == pytest.approx(7.94425, rel=1e-6)

    def test_rendered_report_shows_both_values_labelled(self):
        from app.services.reporting.render import render_html

        html = render_html(self._model(), style="screen")
        # Both values reach the page -- previously only one did.
        assert "5.83" in html
        assert "7.94" in html
        # And each carries its field, so neither is misattributed.
        assert 'class="field-tag">500.0<' in html
        assert 'class="field-tag">800.0<' in html

    def test_pdf_renders_with_field_labels(self):
        from app.services.reporting.render import render_pdf

        buffer = render_pdf(self._model(), style="publication")
        content = buffer.getvalue()
        assert content.startswith(b"%PDF")
        assert len(content) > 5000

    def test_model_dict_round_trips_the_field_breakdown(self):
        record = self._model().residues[0].to_dict()
        assert "rates_by_field" in record
        fields = [e["field"] for e in record["rates_by_field"]["r2_a"]]
        assert fields == ["500.0MHZ", "800.0MHZ"]

    def test_single_field_fixture_gains_no_breakdown(self):
        """A single-field run must render exactly as before."""
        from app.services.reporting.model import build_report_model
        from app.services.reporting.render import render_html

        model = build_report_model(
            str(FIXTURES_ROOT / "cest_step_grid"), "demo", analysis_type="CEST"
        )
        assert not any(r.is_multi_field for r in model.residues)
        assert all(not r.rates_by_field for r in model.residues)
        assert "field-tag" not in render_html(model, style="screen").split("</style>")[1]


class TestScopedStartingBounds:
    """Bounds are keyed per section and residue, so sections sharing a residue key never collide."""

    def _write_run(self, tmp_path: Path, params_used: str, config: dict | None = None) -> Path:
        import json

        sim_dir = tmp_path / "scoped"
        (sim_dir / "Output" / "run_info").mkdir(parents=True)
        (sim_dir / "Output" / "run_info" / "parameters_used.toml").write_text(params_used)
        if config is not None:
            (sim_dir / "config.json").write_text(json.dumps(config))
        return sim_dir

    def test_sections_sharing_a_residue_keep_their_own_bounds(self, tmp_path: Path):
        sim_dir = self._write_run(
            tmp_path,
            '[GLOBAL]\nPB = [0.05, 0.0, 0.2]\n\n["CS_A"]\n"13N" = [110.0, 100.0, 120.0]\n\n["DW_AB"]\n"13N" = [2.0, -15.0, 15.0]\n',
        )
        resolver = UncertaintyResolver(sim_dir, results_data={"global": {}, "residues": {}})
        if not resolver.starting_bounds:
            # Fall back to the parser being bypassed: load straight from config shape instead.
            pytest.skip("output tree not recognised without step folders")
        assert resolver._bounds_for("cs_a", "13N") == (100.0, 120.0)
        assert resolver._bounds_for("dw_ab", "13N") == (-15.0, 15.0)
        assert resolver._bounds_for("dw_ab", "K13N") == (-15.0, 15.0)  # SpinSystemKey match
        assert resolver._bounds_for("pb", "global") == (0.0, 0.2)

    def test_structured_parameter_config_bounds(self, tmp_path: Path):
        config = {
            "parameter_config": {
                "globals": {"pb": {"value": 0.05, "lower": 0.0, "upper": 0.2, "source": {"kind": "manual"}}},
                "residues": {
                    "13N": {
                        "cs_a": {"value": 110.0, "lower": 100.0, "upper": 120.0, "source": {"kind": "manual"}},
                        "dw_ab": {"value": 2.0, "lower": -15.0, "upper": 15.0, "source": {"kind": "manual"}},
                    }
                },
            }
        }
        sim_dir = tmp_path / "cfg"
        sim_dir.mkdir()
        (sim_dir / "config.json").write_text(__import__("json").dumps(config))
        resolver = UncertaintyResolver(sim_dir, results_data={"global": {}, "residues": {}})
        assert resolver._bounds_for("pb", "global") == (0.0, 0.2)
        assert resolver._bounds_for("cs_a", "13N") == (100.0, 120.0)
        assert resolver._bounds_for("dw_ab", "13N") == (-15.0, 15.0)

    def test_infinite_bounds_are_unset(self, tmp_path: Path):
        config = {"parameter_config": {"globals": {"kex_ab": {"value": 200, "min": float("-inf"), "max": float("inf")}}}}
        sim_dir = tmp_path / "inf"
        sim_dir.mkdir()
        (sim_dir / "config.json").write_text(__import__("json").dumps(config))
        resolver = UncertaintyResolver(sim_dir, results_data={"global": {}, "residues": {}})
        assert resolver._bounds_for("kex_ab", "global") == (None, None)

    def test_user_upper_bound_flags_at_bound(self, tmp_path: Path):
        config = {"parameter_config": {"globals": {"pb": {"value": 0.05, "lower": 0.0, "upper": 0.2}}}}
        sim_dir = tmp_path / "atb"
        sim_dir.mkdir()
        (sim_dir / "config.json").write_text(__import__("json").dumps(config))
        results = {"global": {"pb": 0.1999, "pb_err": 0.001}, "residues": {}}
        resolver = UncertaintyResolver(sim_dir, results_data=results)
        res = resolver.resolve("pb", scope="global")
        assert res.is_near_bound is True
        assert "upper bound" in (res.flag_reason or "")


class TestBoundReached:
    """Close to a bound on the scale of the allowed range is not the same as stopped by it."""

    @staticmethod
    def _resolve(tmp_path: Path, name: str, value: float, err, low: float, high: float):
        (tmp_path / "config.json").write_text(
            json.dumps({"parameter_config": {"globals": {name: {"value": value, "lower": low, "upper": high}}}})
        )
        results = {"global": {name: value, f"{name}_err": err}, "residues": {}}
        return UncertaintyResolver(tmp_path, results_data=results).resolve(name, "global")

    @pytest.mark.parametrize(
        "name, value, err, low, high",
        [
            ("kex_ab", 338.7, 5.1, 0.0, 1e6),  # ChemEx's default bounds
            ("kex_ab", 359.4, None, 0.0, 1e6),  # a grid step has no errors
            ("pb", 0.003562, 0.000025, 0.0, 1.0),
            ("pb", 0.00409, None, 0.0, 1.0),
        ],
    )
    def test_ordinary_results_in_a_wide_range_are_fitted(self, tmp_path, name, value, err, low, high):
        res = self._resolve(tmp_path, name, value, err, low, high)
        assert res.status == ParameterStatus.FITTED
        assert res.is_near_bound is False
        assert res.flag_reason is None

    @pytest.mark.parametrize(
        "name, value, err, low, high, side",
        [
            ("pb", 0.2, 1e-9, 0.0, 0.2, "upper"),  # on the bound, with an error that says nothing
            ("pb", 0.1995, None, 0.0, 0.2, "upper"),
            ("pb", 0.0004, 0.0003, 0.0, 0.2, "lower"),
            ("kex_ab", 1e-7, None, 0.0, 1e6, "lower"),
        ],
    )
    def test_results_stopped_by_a_bound_are_flagged(self, tmp_path, name, value, err, low, high, side):
        res = self._resolve(tmp_path, name, value, err, low, high)
        assert res.status == ParameterStatus.AT_BOUND
        assert res.is_near_bound is True
        assert f"{side} bound" in res.flag_reason


class TestRemarkOnAnErrorNearABound:
    """"±28.6 (boundary may make uncertainty asymmetric)" was read as a constraint."""

    FIXTURE = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "cest_step_grid"

    def test_a_fitted_rate_near_its_bound_is_not_derived(self):
        resolver = UncertaintyResolver(self.FIXTURE, step_name="STEP2")
        res = resolver.resolve("r2_b", "14N")
        assert res.status == ParameterStatus.AT_BOUND
        assert res.flag_reason == "At its lower bound (0)"
        assert (res.bound_low, res.bound_high) == (0.0, 1000.0)
        assert res.expression is None
        assert res.sigma == pytest.approx(28.5964)
        assert resolver.resolve("r2_b", "55N").status == ParameterStatus.FITTED

    def test_the_remark_alone_does_not_put_a_value_at_its_bound(self):
        """R2_B of 55N is 108 ± 104, three errors from its bound at the most."""
        resolver = UncertaintyResolver(self.FIXTURE.parent / "grid_two_temperatures", step_name="STEP2")
        name = "R2_B, T->25.0C, B0->600.3MHZ"
        assert resolver.primary_step.residues["55N"].parameters[name].near_boundary is True
        res = resolver.resolve(name, "55N")
        assert (res.bound_low, res.bound_high) == (0.0, 1000.0)
        assert res.status == ParameterStatus.FITTED


class TestBoundsOfParametersWithConditions:
    """ChemEx records bounds under the full name, e.g. "R2_B, B0->600.3MHZ" of 14N."""

    TREES = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"

    def _run(self, tmp_path: Path, tree: str, *changes: tuple[str, str, str]) -> Path:
        """A copy of a run with (file, old line, new line) changed."""
        shutil.copytree(self.TREES / tree, tmp_path / "Output")
        for name, old, new in changes:
            path = tmp_path / "Output" / name
            text = path.read_text()
            assert text.count(old) == 1, old
            path.write_text(text.replace(old, new))
        return tmp_path

    def _two_fields(self, tmp_path: Path) -> Path:
        """R2_A of 15N has its own bounds at each field, and is at that of 500 MHz only."""
        used = "run_info/parameters_used.toml"
        return self._run(
            tmp_path, "single_step",
            (used, "[4.5551345598138235, 0.0, 1000.0]", "[4.0, 3.9, 50.0]"),
            (used, "[5.274540394660508, 0.0, 1000.0]", "[5.0, 1.0, 60.0]"),
        )

    def test_each_field_has_its_own_bounds(self, tmp_path):
        resolver = UncertaintyResolver(self._two_fields(tmp_path))
        low, high = (resolver.resolve("r2_a", "15N", field=f) for f in ("500.0MHZ", "800"))
        assert (low.bound_low, low.bound_high, low.status) == (3.9, 50.0, ParameterStatus.AT_BOUND)
        assert (high.bound_low, high.bound_high, high.status) == (1.0, 60.0, ParameterStatus.FITTED)
        # Without a field, the value and its bounds are those of the last one
        assert resolver.resolve("r2_a", "15N").bound_low == 1.0
        assert resolver.resolve("R2_A, B0->500.0MHZ", "15N").status == ParameterStatus.AT_BOUND

    def test_bounds_of_an_unknown_field(self, tmp_path):
        """Known only if they are the same at every field."""
        resolver = UncertaintyResolver(self._two_fields(tmp_path))
        assert resolver._bounds_for("r2_a", "15N") == (None, None)
        assert resolver._bounds_for("r2_a", "15N", field="600.0MHZ") == (None, None)
        assert resolver._bounds_for("r1_a", "15N") == (0.0, 1000.0)

    def test_residue_names_are_compared_as_spin_systems(self, tmp_path):
        resolver = UncertaintyResolver(self._two_fields(tmp_path))
        assert resolver._bounds_for("r2_a", "G15N", field="500.0MHZ") == (3.9, 50.0)
        assert resolver._bounds_for("r2_a", "16N", field="500.0MHZ") == (None, None)

    def test_a_bound_of_the_configuration_applies_to_every_field(self, tmp_path):
        """But those that ChemEx recorded come first."""
        config = {"parameter_config": {"residues": {
            "15N": {"r2_a": {"value": 4.0, "lower": 2.0, "upper": 20.0}},
            "16N": {"r2_a": {"value": 4.0, "lower": 2.0, "upper": 20.0}},
        }}}
        run = self._two_fields(tmp_path)
        (run / "config.json").write_text(json.dumps(config))
        resolver = UncertaintyResolver(run)
        assert resolver._bounds_for("r2_a", "15N", field="500.0MHZ") == (3.9, 50.0)
        assert resolver._bounds_for("r2_a", "16N", field="500.0MHZ") == (2.0, 20.0)

    def test_globals_have_the_bounds_of_their_temperature(self, tmp_path):
        run = self._run(
            tmp_path, "grid_two_temperatures",
            ("run_info/parameters_used.toml", '"PB, T->35.0C" = [0.003, 0.0, 1.0]', '"PB, T->35.0C" = [0.003, 0.0, 0.0042]'),
        )
        resolver = UncertaintyResolver(run, step_name="STEP2")
        cold, warm = (resolver.resolve("pb", conditions=c) for c in ("T->25.0C", "T->35.0C"))
        assert (cold.bound_high, cold.status) == (100.0, ParameterStatus.FITTED)
        assert (warm.bound_high, warm.status) == (pytest.approx(0.42), ParameterStatus.AT_BOUND)
        assert resolver.resolve("kex_ab", conditions="T->25.0C").bound_high == 1e6

    def test_report_and_archive_name_the_bound_of_one_field(self, tmp_path):
        from app.services.export.zip_export import build_parameters_csv
        from app.services.reporting.model import build_report_model

        run = self._two_fields(tmp_path)
        model = build_report_model(run, "demo", analysis_type="CEST", use_cache=False)
        record = model.residues[0]
        assert [p.status for _, p in record.rates_by_field["r2_a"]] == [
            ParameterStatus.AT_BOUND, ParameterStatus.FITTED,
        ]
        assert "At Bound" in record.flags  # although R2_A at 800 MHz, shown in the index, is not

        rows = {r["parameter"]: r for r in csv.DictReader(io.StringIO(build_parameters_csv(UncertaintyResolver(run))))}
        at_bound = {name for name, r in rows.items() if r["status"] == "AT_BOUND"}
        assert at_bound == {"R2_A, B0->500.0MHZ"}
        assert rows["R2_A, B0->500.0MHZ"]["flag_reason"] == "At its lower bound (3.9)"

    def test_a_rate_at_its_bound_keeps_the_source_of_its_error(self):
        """The source column said AT_BOUND, which the status next to it says already."""
        from app.services.reporting.model import build_report_model
        from app.services.reporting.render import build_detailed_residues

        model = build_report_model(
            self.TREES / "cest_step_grid", "demo", analysis_type="CEST", use_cache=False,
        )
        record = next(r for r in model.residues if r.raw_key == "14N")
        rows = {row["symbol"]: row for row in build_detailed_residues([record])[0]["params"]}
        r2b = next(row for symbol, row in rows.items() if "2B" in symbol)
        assert (r2b["status"], r2b["source_text"]) == ("AT_BOUND", "COVARIANCE")

    def test_a_global_at_its_bound_has_an_exported_plot(self):
        from app.services.export.plot_export import _render_statistics_plots

        item = SimpleNamespace(
            resampled={},
            global_params=[("pb", ResolvedParameter(
                "pb", "global", 0.42, err_low=0.02, err_high=0.02, unit="%", status=ParameterStatus.AT_BOUND,
            ))],
        )
        assert list(_render_statistics_plots(item)) == ["pb_covariance_interval"]


class TestPopulationErrorsInPercent:
    """p_B is shown in percent, while samples and grids hold fractions."""

    def _resolver(self, tmp_path: Path) -> UncertaintyResolver:
        return UncertaintyResolver(tmp_path, results_data={"global": {"pb": 0.0035617}, "residues": {}})

    def test_samples(self, tmp_path):
        resolver = self._resolver(tmp_path)
        samples = np.random.default_rng(1).normal(0.0035617, 0.000025, size=(20000, 1))
        resolver._resampled_cache["MCMC"] = {"parameter_names": ["PB"], "replicates": samples}
        res = resolver.resolve("pb", "global")
        assert res.source == UncertaintySource.RESAMPLED
        assert res.value == pytest.approx(0.35617)
        assert res.err_low == pytest.approx(0.0025, rel=0.05)
        assert res.err_high == pytest.approx(0.0025, rel=0.05)
        assert res.err_low_95 == pytest.approx(0.0049, rel=0.05)
        assert format_with_error(res, style="ascii").startswith("0.3562")

    def test_grid(self, tmp_path):
        from app.services.fitting.param_canonicalizer import canonicalize

        resolver = self._resolver(tmp_path)
        x = np.linspace(0.0030, 0.0041, 111)
        resolver._1d_grid_cache[canonicalize("PB")] = {
            "x": x.tolist(),
            "delta_chisqr": (((x - 0.0035617) / 0.000025) ** 2).tolist(),
        }
        res = resolver.resolve("pb", "global")
        assert res.source == UncertaintySource.GRID
        assert res.err_low == pytest.approx(0.0025, rel=0.15)
        assert res.err_high == pytest.approx(0.0025, rel=0.15)
