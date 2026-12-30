"""
Uncertainty Resolution Engine for resoFlow reports.
Implements the strict Phase 1b precedence hierarchy:
  1. GRID       - Delta-chi2 confidence interval from 1D grid search (asymmetric, highest precedence)
  2. RESAMPLED  - Percentile interval from Monte Carlo / Bootstrap / MCMC samples (16/84% and 2.5/97.5%)
  3. COVARIANCE - Symmetric sigma from fit covariance matrix
  4. NONE       - Explicitly marked as unavailable

Also determines parameter status (Phase 2):
  - FITTED, FIXED, DERIVED, AT_BOUND, NOT_IN_MODEL
  - Checks bound proximity (flagging within 1% of boundary)
"""

from __future__ import annotations

import hashlib
import math
import os
import json
import logging
from dataclasses import dataclass, field, replace
from enum import StrEnum
from functools import cached_property
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union

import numpy as np

from ..fitting.chemex_output import parse_output_tree, RunResult, StepResult
from ..fitting.chemex_output.correlations import fitted_correlations
from ..fitting.chemex_output.grid_parser import (
    get_grid_data_for_group,
    compute_1d_profiles,
)
from ..fitting.param_canonicalizer import (
    CanonicalParamKey,
    canonicalize,
    condition_label,
    conditions_sort_key,
    normalize_scope,
    parse_field_mhz,
    varying_conditions,
)
from ..fitting.relaxation_uncertainty import correct_saved_covariance
from ..fitting.statistics_engine import load_replicates_or_fallback
from ..fitting.spin_system import SpinSystemKey

logger = logging.getLogger(__name__)


#: The lower and the upper bound of a parameter
Bounds = Tuple[Optional[float], Optional[float]]


class UncertaintySource(StrEnum):
    GRID = "GRID"
    RESAMPLED = "RESAMPLED"
    COVARIANCE = "COVARIANCE"
    NONE = "NONE"


class ParameterStatus(StrEnum):
    FITTED = "FITTED"
    FIXED = "FIXED"
    DERIVED = "DERIVED"
    AT_BOUND = "AT_BOUND"
    NOT_IN_MODEL = "NOT_IN_MODEL"


# A value stopped by a bound was still varied in the fit.
FITTED_STATUSES = (ParameterStatus.FITTED, ParameterStatus.AT_BOUND)

PARAMETER_UNITS: Dict[str, str] = {
    "kex_ab": "s⁻¹",
    "kex_ac": "s⁻¹",
    "kex_bc": "s⁻¹",
    "kex": "s⁻¹",
    "kab": "s⁻¹",
    "kba": "s⁻¹",
    "r1_a": "s⁻¹",
    "r1_b": "s⁻¹",
    "r2_a": "s⁻¹",
    "r2_b": "s⁻¹",
    "r2_c": "s⁻¹",
    "r1": "s⁻¹",
    "r2": "s⁻¹",
    "rate": "s⁻¹",
    "i0": "a.u.",
    "amplitude": "a.u.",
    "noe": "",
    "i_sat": "a.u.",
    "i_unsat": "a.u.",
    "pb": "%",
    "pa": "%",
    "pc": "%",
    "cs_a": "ppm",
    "cs_b": "ppm",
    "cs_c": "ppm",
    "dw_ab": "ppm",
    "dw_ac": "ppm",
    "dw": "ppm",
    "tau_b": "ms",
    "tau_a": "ms",
    "tauc_a": "ns",
}


@dataclass
class ResolvedParameter:
    """Standardized parameter result with uncertainty, provenance, and status."""
    name: str
    scope: str  # "global" or residue name like "14N"
    value: Optional[float]
    err_low: Optional[float] = None
    err_high: Optional[float] = None
    err_low_95: Optional[float] = None
    err_high_95: Optional[float] = None
    source: UncertaintySource = UncertaintySource.NONE
    status: ParameterStatus = ParameterStatus.FITTED
    unit: Optional[str] = None
    n_samples: Optional[int] = None
    expression: Optional[str] = None
    is_near_bound: bool = False
    bound_low: Optional[float] = None
    bound_high: Optional[float] = None
    flag_reason: Optional[str] = None
    is_asymmetric: bool = False
    method_name: Optional[str] = None
    #: Conditions of the value for people ("35.0 °C"), if the parameter has several sets of them.
    conditions: Optional[str] = None

    @property
    def sigma(self) -> Optional[float]:
        """Convenience accessor for symmetric or average 1-sigma uncertainty."""
        if self.err_low is None and self.err_high is None:
            return None
        if self.err_low is not None and self.err_high is None:
            return self.err_low
        if self.err_low is None and self.err_high is not None:
            return self.err_high
        return (self.err_low + self.err_high) / 2.0


def _bound_reached(p: ResolvedParameter) -> Optional[str]:
    """Why a value counts as stopped by one of its bounds, or None.

    Being close to a bound on the scale of the allowed range is not enough: ChemEx allows
    k_ex up to 10^6 s^-1 and p_B up to 1, so every ordinary result lies within 1% of the
    lower bound. The data must also fail to tell the value from the bound: its 95% interval
    reaches the bound or, for a value without an error, it sits on the bound.

    ChemEx's remark "boundary may make uncertainty asymmetric" (``near_boundary``) is no reason:
    ChemEx adds it to every value within three errors of a bound, such as an R2_B of
    112 ± 63 s^-1, which the data do tell from its lower bound of 0.
    """
    low, high, value = p.bound_low, p.bound_high, p.value
    if value is None or low is None or high is None:
        return None
    if not all(math.isfinite(x) for x in (low, high, value)) or high <= low:
        return None

    span = high - low
    for side, bound, distance, err, err_95 in (
        ("lower", low, value - low, p.err_low, p.err_low_95),
        ("upper", high, high - value, p.err_high, p.err_high_95),
    ):
        if distance > 0.01 * span:
            continue
        if err_95 is None and err is not None:
            err_95 = 1.96 * err
        reach = err_95 if err_95 is not None else 0.01 * abs(bound)
        if distance <= max(reach, 1e-6 * span):
            return f"At its {side} bound ({bound:g})"
    return None


class UncertaintyResolver:
    """
    Unified uncertainty resolver for an entire ChemEx analysis run directory.
    Queries GRID -> RESAMPLED -> COVARIANCE -> NONE and evaluates run-state honesty.
    """

    def __init__(
        self,
        analysis_dir: Union[str, Path],
        step_name: Optional[str] = None,
        results_data: Optional[Dict[str, Any]] = None,
    ):
        self.analysis_dir = Path(analysis_dir)
        self.output_dir = self.analysis_dir / "Output" if (self.analysis_dir / "Output").is_dir() else self.analysis_dir
        self.step_name = step_name

        # Parse output tree protocol model
        try:
            self.run_result: Optional[RunResult] = parse_output_tree(str(self.output_dir))
        except Exception as exc:
            logger.warning("Could not parse output tree in %s: %s", self.output_dir, exc)
            self.run_result = None

        # Determine primary step
        self.primary_step: Optional[StepResult] = None
        if self.run_result:
            if self.step_name and self.step_name in self.run_result.steps:
                self.primary_step = self.run_result.steps[self.step_name]
            else:
                self.primary_step = self.run_result.primary_step
                if self.primary_step is None and self.run_result.step_order:
                    self.primary_step = self.run_result.steps.get(self.run_result.step_order[-1])

        # Load results.json if available for legacy/fallback support
        self.results_json: Dict[str, Any] = results_data or {}
        if not self.results_json:
            res_file = self.analysis_dir / "results.json"
            if res_file.is_file():
                try:
                    self.results_json = correct_saved_covariance(json.loads(res_file.read_text(encoding="utf-8")))
                except Exception:
                    pass

        # Cache starting parameter bounds for boundary proximity checks
        self.starting_bounds: Dict[CanonicalParamKey, Bounds] = self._load_starting_bounds()
        self.starting_param_names: set[str] = {
            (k if sec.upper() == "GLOBAL" else sec).upper()
            for sec, p_dict in ((self.run_result.starting_parameters or {}) if self.run_result else {}).items()
            for k in p_dict
        } | {key.name for key in self.starting_bounds}

        # Cache loaded grid profiles and resampled samples
        self._1d_grid_cache: Dict[Any, Dict[str, Any]] = {}
        self._2d_grid_cache: Optional[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]] = None
        self._resampled_cache: Dict[str, Dict[str, Any]] = {}
        self.resolution_ledger: Dict[str, ResolvedParameter] = {}
        
        self._load_grid_and_resampling_data()

        #: The conditions that tell the parameters of this step apart, e.g. {"T"}.
        self.varying: set[str] = varying_conditions(
            name
            for scope in ("global", *(self.primary_step.residues if self.primary_step else ()))
            for name, _ in self._named_parameters(scope)
        )

    def _named_parameters(self, scope: str) -> List[Tuple[str, Any]]:
        """Full names and values of the globals or of a residue in this step.

        The parser also stores a global under other spellings, and without its conditions
        if it has one set of them; its ``key`` is the name that ChemEx gave.
        """
        step = self.primary_step
        if step is None:
            return []
        if scope.lower() == "global":
            return list({(p.key or name).upper(): p for name, p in step.globals.items()}.items())
        return list(step.residues[scope].parameters.items()) if scope in step.residues else []

    def _find(
        self,
        param_name: str,
        scope: str,
        field: Optional[str] = None,
        conditions: Optional[str] = None,
    ) -> List[Tuple[CanonicalParamKey, Any]]:
        """The values that this step has for a parameter."""
        found = []
        for name, param in self._named_parameters(scope):
            key = canonicalize(name)
            if (
                key.name == param_name.upper()
                and (field is None or key.matches_field(field))
                and (conditions is None or key.matches_conditions(conditions))
            ):
                found.append((key, param))
        return found

    def condition_sets(self, param_name: str, scope: str = "global") -> List[str]:
        """The sets of conditions, without the static field, at which a parameter has a value.

        E.g. ["T->25.0C", "T->35.0C"]; [""] if ChemEx was given none, [] if it has no value.
        """
        return sorted({key.conditions for key, _ in self._find(param_name, scope)}, key=conditions_sort_key)

    def label_of(self, conditions: str, field: Optional[str] = None) -> str:
        """A set of conditions for people, limited to what differs in this step."""
        text = f"{conditions}, B0->{field}" if field else conditions
        return condition_label(text, self.varying) or condition_label(text)

    @property
    def resampled_cache(self) -> Dict[str, Dict[str, Any]]:
        """Access loaded resampled samples cache."""
        return self._resampled_cache

    @property
    def grid_1d_cache(self) -> Dict[Any, Dict[str, Any]]:
        """Access loaded 1D grid profiles cache."""
        return self._1d_grid_cache

    @property
    def grid_2d_cache(self) -> Optional[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]]:
        """Access loaded 2D grid likelihood surface cache."""
        return self._2d_grid_cache

    @cached_property
    def recorded_correlations(self) -> Optional[Dict[str, Any]]:
        """The correlations that ChemEx recorded for this step, as {"names", "matrix"}, or None."""
        step = self.primary_step
        if step is None or step.parameters is None:
            return None
        return fitted_correlations(self.output_dir / step.name, step.parameters.fitted)

    def get_ledger_summary(self) -> Dict[str, int]:
        """Summarize how many parameters resolved to each UncertaintySource."""
        summary = {source.value: 0 for source in UncertaintySource}
        for res in self.resolution_ledger.values():
            if res.source:
                summary[res.source.value] += 1
        return summary

    @staticmethod
    def _finite_or_none(x: Any) -> Optional[float]:
        try:
            v = float(x)
        except (TypeError, ValueError):
            return None
        return v if math.isfinite(v) else None

    def _load_starting_bounds(self) -> Dict[CanonicalParamKey, Bounds]:
        """Effective starting bounds per parameter, those that ChemEx recorded first.

        Primary source is ChemEx's ``run_info/parameters_used.toml``, which records the
        effective ``[value, min, max]`` (user bounds from parameters.toml, else ChemEx's
        defaults). Non-finite bounds are treated as unset. ``config.json``'s structured
        ``parameter_config`` (``lower``/``upper``, legacy ``min``/``max``) fills gaps.
        """
        bounds: Dict[CanonicalParamKey, Bounds] = {}

        def put(name: str, lo: Any, hi: Any, residue: Optional[str] = None) -> None:
            lo_f, hi_f = self._finite_or_none(lo), self._finite_or_none(hi)
            if lo_f is None and hi_f is None:
                return
            key = canonicalize(name)
            if residue is not None:
                key = replace(key, scope=normalize_scope(residue))
            bounds.setdefault(key, (lo_f, hi_f))

        if self.run_result and self.run_result.starting_parameters:
            for sec, p_dict in self.run_result.starting_parameters.items():
                for k, p_obj in p_dict.items():
                    name, residue = (k, None) if sec.upper() == "GLOBAL" else (sec, k)
                    put(name, p_obj.min_val, p_obj.max_val, residue)

        cfg_path = self.analysis_dir / "config.json"
        if cfg_path.is_file():
            try:
                cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
                p_cfg = cfg.get("parameter_config") or cfg.get("parameterConfig") or {}

                def lo_hi(v: Any) -> Tuple[Any, Any]:
                    return (v.get("lower", v.get("min")), v.get("upper", v.get("max")))

                for k, v in (p_cfg.get("globals") or {}).items():
                    if isinstance(v, dict):
                        put(k, *lo_hi(v))
                # Legacy flat shape: {"R2_B": {"min": .., "max": ..}} applies to every residue.
                for k, v in p_cfg.items():
                    if k not in ("globals", "residues") and isinstance(v, dict) and ("min" in v or "max" in v):
                        put(k, *lo_hi(v))
                for res, params in (p_cfg.get("residues") or {}).items():
                    for k, v in (params or {}).items():
                        if isinstance(v, dict):
                            put(k, *lo_hi(v), residue=res)
            except Exception:
                pass

        return bounds

    def _bounds_for(
        self,
        name: str,
        scope: str,
        field: Optional[str] = None,
        conditions: Optional[str] = None,
    ) -> Bounds:
        """Bounds for a global (``scope == 'global'``) or per-residue parameter.

        Without its field or conditions, a parameter whose bounds differ between them has none.
        """
        wanted, spin = normalize_scope(scope), SpinSystemKey.parse(scope)
        keys = [key for key in self.starting_bounds if key.name == name.upper()]
        in_scope = (
            [key for key in keys if key.scope == wanted]
            or [
                key for key in keys
                if spin.res_num and not key.is_global and SpinSystemKey.parse(key.scope).matches(spin)
            ]
            # A [GLOBAL] entry for a per-residue parameter applies to every residue (ChemEx semantics).
            or [key for key in keys if key.is_global]
        )
        found = [key for key in in_scope if key.matches(name, key.scope, field, conditions)]
        differing = {self.starting_bounds[key] for key in found if key.field or key.conditions}
        return self.starting_bounds[found[0]] if found and len(differing) <= 1 else (None, None)

    def _discover_statistics_roots(self) -> List[Tuple[str, Path]]:
        """
        Discover all Statistics/ directories following the chemex-output-protocol §3.9.3.

        Returns a list of (scope_tag, statistics_dir_path) tuples where scope_tag is:
        - 'global' for root-level or step-level Statistics/
        - '<group_name>' for group-scoped Statistics/ (e.g. '1_32', '2_55')

        Handles all valid layouts:
        - Single-step: <output>/Statistics/
        - Multi-step: <output>/<STEP>/Statistics/
        - Group-scoped: <output>/Groups/<group>/Statistics/
        - Groups-within-steps: <output>/<STEP>/Groups/<group>/Statistics/
        """
        candidates: List[Tuple[str, Path]] = []
        seen_resolved: set = set()

        def _add_candidate(scope: str, path: Path) -> None:
            """Add a candidate if its resolved path hasn't been seen (deduplication)."""
            try:
                resolved = path.resolve()
            except (OSError, ValueError):
                resolved = path
            if resolved not in seen_resolved and path.is_dir():
                seen_resolved.add(resolved)
                candidates.append((scope, path))

        def _scan_groups_dir(groups_dir: Path) -> None:
            """Descend into Groups/<group_name>/ children and find Statistics/ in each."""
            if not groups_dir.is_dir():
                return
            for group_child in sorted(groups_dir.iterdir()):
                if group_child.is_dir() and group_child.name not in (".", ".."):
                    group_stat = group_child / "Statistics"
                    _add_candidate(group_child.name, group_stat)

        def _scan_container(container: Path) -> None:
            """Scan a container directory (output_dir or analysis_dir) for all statistics locations."""
            if not container.is_dir():
                return

            # Direct Statistics/ under container
            _add_candidate("global", container / "Statistics")

            for child in sorted(container.iterdir()):
                if not child.is_dir():
                    continue

                if child.name.upper().startswith("STEP"):
                    # Step directory: check Statistics/ directly and Groups/ inside
                    _add_candidate("global", child / "Statistics")
                    _scan_groups_dir(child / "Groups")

                elif child.name == "Groups":
                    # Top-level Groups/ (CPMG 2st_rs layout): descend into each group child
                    _scan_groups_dir(child)

        # 1. Primary step or step-scoped discovery
        if self.step_name:
            step_name = self.step_name
            _add_candidate("global", self.output_dir / step_name / "Statistics")
            _add_candidate("global", self.analysis_dir / step_name / "Statistics")
            _scan_groups_dir(self.output_dir / step_name / "Groups")
            _scan_groups_dir(self.analysis_dir / step_name / "Groups")
            return candidates

        if self.primary_step and self.primary_step.name:
            step_name = self.primary_step.name
            _add_candidate("global", self.output_dir / step_name / "Statistics")
            _add_candidate("global", self.analysis_dir / step_name / "Statistics")
            # Groups within primary step
            _scan_groups_dir(self.output_dir / step_name / "Groups")
            _scan_groups_dir(self.analysis_dir / step_name / "Groups")

        # 2. Scan output_dir and analysis_dir for all remaining locations
        _scan_container(self.output_dir)
        if self.output_dir != self.analysis_dir:
            _scan_container(self.analysis_dir)

        return candidates

    def _load_grid_and_resampling_data(self) -> None:
        """Discover and index grid search profiles and Monte Carlo / Bootstrap / MCMC replicate arrays."""
        from ..fitting.chemex_output import locate

        # 1. Grid search indexing via locate helper
        grid_candidates: List[Path] = []
        seen_grid: set = set()

        for container in [self.output_dir, self.analysis_dir]:
            for gd in locate.all_grid_dirs(container, self.step_name):
                try:
                    resolved = gd.resolve()
                except (OSError, ValueError):
                    resolved = gd
                if resolved not in seen_grid and gd.is_dir():
                    seen_grid.add(resolved)
                    grid_candidates.append(gd)

        from ..fitting.chemex_output.grid_parser import (
            get_grid_data_for_group,
            compute_1d_profiles,
            compute_2d_surface,
            compute_grid_minimum,
        )
        from ..fitting.chemex_output.grid_parser_v2 import is_v2_grid_dir, load_v2_1d_profiles

        for gd in grid_candidates:
            try:
                if is_v2_grid_dir(gd):
                    for prof in load_v2_1d_profiles(gd):
                        self._1d_grid_cache[canonicalize(prof["parameter"])] = prof
                    continue
                pnames, agg_data, _ = get_grid_data_for_group(gd, None)
                if pnames and agg_data is not None:
                    profs = compute_1d_profiles(pnames, agg_data)
                    for prof in profs:
                        c_key = canonicalize(prof["parameter"])
                        self._1d_grid_cache[c_key] = prof
                    if len(pnames) == 2 and self._2d_grid_cache is None:
                        surf = compute_2d_surface(pnames, agg_data, pnames[0], pnames[1])
                        min_pt = compute_grid_minimum(pnames, agg_data)
                        self._2d_grid_cache = (surf, min_pt)
            except Exception as exc:
                logger.debug("Grid discovery in %s: %s", gd, exc)

        # 2. Resampling indexing — protocol-driven discovery (§3.9.3)
        stat_methods = ["MonteCarlo", "Bootstrap", "BootstrapNS", "MCMC"]
        stat_roots = self._discover_statistics_roots()

        # Track seen sample content hashes for deduplication
        seen_hashes: Dict[str, str] = {}  # hash -> first cache key

        for scope_tag, s_root in stat_roots:
            for sm in stat_methods:
                # Match case-insensitively
                for m_dir in s_root.iterdir():
                    if m_dir.is_dir() and m_dir.name.lower() == sm.lower():
                        rep_dict = load_replicates_or_fallback(m_dir, sm)
                        if rep_dict and rep_dict.get("replicates") is not None:
                            # Content-hash deduplication: hash the sample array to detect
                            # identical data reached via multiple discovery paths
                            reps_array = rep_dict["replicates"]
                            content_hash = hashlib.sha256(reps_array.tobytes()).hexdigest()[:16]
                            method_key = sm.upper()
                            dedup_key = f"{method_key}_{content_hash}"

                            if dedup_key in seen_hashes:
                                # Identical data already loaded — skip duplicate
                                logger.debug(
                                    "Skipping duplicate %s in %s (same content as %s)",
                                    method_key, s_root, seen_hashes[dedup_key],
                                )
                                continue

                            # Build cache key with group scope tag
                            if scope_tag != "global":
                                cache_key = f"{method_key}_{scope_tag}"
                            else:
                                cache_key = method_key

                            # Avoid overwriting existing entries with different data
                            if cache_key in self._resampled_cache:
                                # Try with parent directory name as disambiguation
                                cache_key = f"{method_key}_{s_root.parent.name}"

                            rep_dict["samples_from"] = {
                                "dir": os.path.relpath(m_dir.resolve(), self.analysis_dir.resolve()),
                                "method": sm,
                            }
                            self._resampled_cache[cache_key] = rep_dict
                            seen_hashes[dedup_key] = cache_key

    def _resolve_grid_uncertainty(
        self,
        param_name: str,
        scope: str,
        best_val: float,
        field: Optional[str] = None,
        conditions: Optional[str] = None,
    ) -> Optional[Tuple[float, float, Optional[float], Optional[float]]]:
        """
        Calculate asymmetric 68% (Delta-chi2 = 1.00) and 95% (Delta-chi2 = 3.84) confidence intervals from 1D grid.
        Returns (err_low_68, err_high_68, err_low_95, err_high_95), or None if a grid of
        ChemEx 2026.9 does not enclose the 68% interval, e.g. because its minimum is on an edge.
        """
        prof = None
        for c_key, p in self._1d_grid_cache.items():
            if c_key.matches(param_name, scope, field, conditions):
                prof = p
                break
                
        if not prof or not prof.get("x") or not prof.get("delta_chisqr"):
            return None

        x_arr = np.array(prof["x"], dtype=np.float64)
        dchi_arr = np.array(prof["delta_chisqr"], dtype=np.float64)

        # ChemEx 2026.9 keeps the grid point it selected as the value of the step. A later step
        # that fits the parameter again has another value, to which the profile does not apply.
        # The value is read from a file with six digits, the grid point is exact.
        selected = prof.get("selected_val")
        if selected is not None:
            if not math.isclose(best_val, selected, rel_tol=1e-5):
                return None
            best_val = selected
            finite = np.isfinite(x_arr) & np.isfinite(dchi_arr)
            x_arr, dchi_arr = x_arr[finite], dchi_arr[finite]

        # The root is linear on both sides of a quadratic minimum. Between the points of a coarse
        # grid, a straight line through delta-chi2 itself gives errors that are far too small.
        # Errors from grids of ChemEx 2026.6 stay as they were reported.
        scale = np.sqrt if selected is not None else np.asarray
        y_arr = scale(dchi_arr)

        if len(x_arr) < 3:
            return None

        # Find crossings for delta_chi2 = 1.00 and 3.84
        def find_crossings(threshold: float) -> Tuple[Optional[float], Optional[float]]:
            # Left side (x < best_val)
            threshold = float(scale(threshold))
            left_mask = x_arr <= best_val
            right_mask = x_arr >= best_val

            x_left = None
            x_right = None

            if np.any(left_mask):
                x_sub = x_arr[left_mask]
                d_sub = y_arr[left_mask]
                # Find interpolation crossing where d_sub crosses threshold
                for i in range(len(x_sub) - 1):
                    if (d_sub[i] - threshold) * (d_sub[i + 1] - threshold) <= 0:
                        denom = (d_sub[i + 1] - d_sub[i])
                        if abs(denom) > 1e-12:
                            frac = (threshold - d_sub[i]) / denom
                            x_left = x_sub[i] + frac * (x_sub[i + 1] - x_sub[i])
                            break

            if np.any(right_mask):
                x_sub = x_arr[right_mask]
                d_sub = y_arr[right_mask]
                for i in range(len(x_sub) - 1):
                    if (d_sub[i] - threshold) * (d_sub[i + 1] - threshold) <= 0:
                        denom = (d_sub[i + 1] - d_sub[i])
                        if abs(denom) > 1e-12:
                            frac = (threshold - d_sub[i]) / denom
                            x_right = x_sub[i] + frac * (x_sub[i + 1] - x_sub[i])
                            break

            return x_left, x_right

        x_l_68, x_r_68 = find_crossings(1.00)
        x_l_95, x_r_95 = find_crossings(3.84)

        if x_l_68 is None and x_r_68 is None:
            return None
        if selected is not None and (x_l_68 is None or x_r_68 is None):
            return None
        width = float(x_arr[-1] - x_arr[0])
        return (
            float(best_val - x_l_68) if x_l_68 is not None else width,
            float(x_r_68 - best_val) if x_r_68 is not None else width,
            float(best_val - x_l_95) if x_l_95 is not None else None,
            float(x_r_95 - best_val) if x_r_95 is not None else None,
        )

    def _resolve_resampled_uncertainty(
        self,
        param_name: str,
        scope: str,
        det_val: float,
        field: Optional[str] = None,
        conditions: Optional[str] = None,
    ) -> Optional[Tuple[float, float, float, float, int, str]]:
        """
        Calculate 68% (16/84%) and 95% (2.5/97.5%) percentile intervals from replicate samples.
        Returns (err_low_68, err_high_68, err_low_95, err_high_95, n_samples, method_name).
        """
        def column_of(name: str, keys: List[CanonicalParamKey]) -> Optional[int]:
            return next((i for i, key in enumerate(keys) if key.matches(name, scope, field, conditions)), None)

        for method_name, rep_dict in self._resampled_cache.items():
            p_names = rep_dict.get("parameter_names", [])
            replicates = rep_dict.get("replicates")
            if replicates is None or replicates.shape[0] < 2:
                continue

            # Convert to canonical keys and find match
            c_keys = [canonicalize(pn) for pn in p_names]
            col_idx = column_of(param_name, c_keys)
            if col_idx is None:
                # Try common parameter aliases for relaxation and dispersion
                # A rate must not take the samples of another one: R1_A is often fixed beside a fitted R2_A
                p_up = param_name.upper()
                aliases = {
                    "R1": ["RATE", "R1_A"],
                    "R1_A": ["R1", "RATE"],
                    "R2": ["RATE", "R2_A"],
                    "R2_A": ["R2", "RATE"],
                    "NOE": ["RATE"],
                    "RATE": ["R1", "R2", "NOE", "R1_A", "R2_A"],
                    "I0": ["AMPLITUDE"],
                    "AMPLITUDE": ["I0"],
                    "I_UNSAT": ["I_SAT"],
                    "I_SAT": ["I_UNSAT"],
                }.get(p_up, [])
                for alias in aliases:
                    col_idx = column_of(alias, c_keys)
                    if col_idx is not None:
                        break

            if col_idx is not None:
                col = replicates[:, col_idx]
                valid = col[~np.isnan(col)]
                n_valid = len(valid)
                if n_valid >= 2:
                    p16 = float(np.percentile(valid, 15.8655))
                    p84 = float(np.percentile(valid, 84.1345))
                    p2_5 = float(np.percentile(valid, 2.5))
                    p97_5 = float(np.percentile(valid, 97.5))
                    median_val = float(np.median(valid))
                    ref_val = det_val if (det_val is not None and math.isfinite(det_val)) else median_val

                    err_low_68 = max(0.0, ref_val - p16)
                    err_high_68 = max(0.0, p84 - ref_val)
                    err_low_95 = max(0.0, ref_val - p2_5)
                    err_high_95 = max(0.0, p97_5 - ref_val)

                    if err_low_68 < 1e-12 and err_high_68 < 1e-12:
                        continue  # Parameter was likely held fixed in this resampling run

                    return err_low_68, err_high_68, err_low_95, err_high_95, n_valid, method_name

        return None

    def available_fields(self, param_name: str, scope: str, conditions: Optional[str] = None) -> List[str]:
        """Static fields for which this residue parameter was fitted.

        ChemEx writes one section per field for the field-dependent rates
        (R1_A, R1_B, R2_A, R2_B), and the typed parser keeps them under their
        full section names. Returns them ascending, or [] when the parameter
        carries no field qualifier -- which is the single-field case and
        needs no special handling.
        """
        found: Dict[float, str] = {}
        for key, _ in self._find(param_name, scope, conditions=conditions):
            mhz = parse_field_mhz(key.field)
            if mhz is not None:
                found[mhz] = key.field
        return [found[mhz] for mhz in sorted(found)]

    def resolve(
        self,
        param_name: str,
        scope: str = "global",
        field: Optional[str] = None,
        conditions: Optional[str] = None,
    ) -> ResolvedParameter:
        """
        Main query interface: resolve uncertainty and status for (param_name, scope).

        Parameters:
          param_name: Parameter key (e.g. "kex_ab", "pb", "r1_a", "r2_a", "dw_ab", "cs_a", "tauc_a"),
            or a full name with its field and conditions ("R2_A, T->25.0C, B0->600.3MHZ")
          scope: "global" or residue identifier (e.g. "14N", "55N")
          field: The static field of the value, of those in available_fields
          conditions: Its other conditions, of those in condition_sets. Without them, a
            parameter that has several sets has no value: none of them is that of the step.

        Returns:
          ResolvedParameter populated strictly by precedence rules.
        """
        asked = canonicalize(param_name)
        p_clean = asked.name.lower()
        field = field or asked.field
        if conditions is None and asked.conditions:
            conditions = asked.conditions
        elif conditions is not None:
            param_name = f"{param_name}, {conditions}" if conditions else param_name
        label = self.label_of(conditions) if conditions else None
        scope_clean = str(scope).strip()
        is_global = (scope_clean.lower() == "global")
        unit = PARAMETER_UNITS.get(p_clean)

        # 1. Fetch value, covariance stderr, fixed/derived attributes from primary step or results_json
        value: Optional[float] = None
        cov_stderr: Optional[float] = None
        is_fixed = False
        is_derived = False
        expression: Optional[str] = None
        status = ParameterStatus.FITTED

        found = self._find(p_clean, scope_clean, field, conditions)
        #: No value at all, rather than one of other conditions
        no_value = len({key.conditions for key, _ in found}) > 1 or bool(conditions and not found)
        param: Any = None
        if no_value:
            pass
        elif found:
            # Without a field, the last one, as in the attributes of the parser. The errors
            # are then those of the same field.
            key, param = found[-1] if field is None else found[0]
            field, conditions = key.field, key.conditions
        elif self.primary_step and is_global:
            param = self.primary_step.globals.get(p_clean) or self.primary_step.globals.get(p_clean.upper())
        elif self.primary_step and scope_clean in self.primary_step.residues:
            param = getattr(self.primary_step.residues[scope_clean], p_clean, None)

        if param is not None and hasattr(param, "value"):
            value = param.value
            cov_stderr = param.stderr if param.has_stderr else None
            is_fixed = param.is_fixed
            is_derived = param.is_derived or getattr(param, "is_constrained", False) or bool(param.expression)
            expression = param.expression

        # results.json has the last set under the bare name in runs of older versions
        if no_value:
            pass
        elif is_global:
            # Fallback to results_json["global"]
            if value is None and self.results_json.get("global"):
                g_dict = self.results_json["global"]
                if p_clean in g_dict:
                    val_entry = g_dict[p_clean]
                    if isinstance(val_entry, (int, float)):
                        value = float(val_entry)
                        cov_stderr = g_dict.get(f"{p_clean}_err")
                    elif isinstance(val_entry, dict):
                        value = val_entry.get("value")
                        cov_stderr = val_entry.get("err")
                        is_fixed = val_entry.get("is_fixed", False)
                        is_derived = val_entry.get("is_derived", False) or bool(val_entry.get("expression"))
        else:
            # Fallback to results_json["residues"]
            if value is None and self.results_json.get("residues"):
                res_dict = self.results_json["residues"].get(scope_clean, {})
                params_dict = res_dict.get("parameters", {})
                if p_clean in params_dict:
                    value = params_dict[p_clean]
                    cov_stderr = params_dict.get(f"{p_clean}_err")
                    if p_clean.startswith("cs_b") or p_clean.startswith("kab") or p_clean.startswith("kba") or p_clean.startswith("tau_b"):
                        is_derived = True

            # Fallback to results_json["peak_results"] (native relaxation runs)
            if value is None and self.results_json.get("peak_results"):
                for p_entry in self.results_json.get("peak_results", []):
                    assign = str(p_entry.get("assignment", "")).strip()
                    res_num = str(p_entry.get("res_num", "")).strip()
                    if assign == scope_clean or res_num == scope_clean or f"{res_num}N" == scope_clean.upper():
                        if p_clean in ("r2", "r1", "rate", "noe", "r2_a", "r1_a"):
                            value = p_entry.get("rate")
                            cov_stderr = p_entry.get("rate_err_cov", p_entry.get("rate_err"))
                        elif p_clean in ("i0", "amplitude"):
                            value = p_entry.get("amplitude")
                            cov_stderr = p_entry.get("amplitude_err_cov", p_entry.get("amplitude_err"))
                        elif p_clean in ("i_sat", "sat"):
                            ints = p_entry.get("intensities", [])
                            ints_err = p_entry.get("intensities_err", [])
                            if len(ints) > 1:
                                value = ints[1]
                                cov_stderr = ints_err[1] if len(ints_err) > 1 else None
                        elif p_clean in ("i_unsat", "unsat"):
                            ints = p_entry.get("intensities", [])
                            ints_err = p_entry.get("intensities_err", [])
                            if len(ints) > 0:
                                value = ints[0]
                                cov_stderr = ints_err[0] if len(ints_err) > 0 else None
                        break

        if is_global and p_clean in ("kex_ab", "pb", "kex"):
            if not is_fixed:
                is_derived = False

        # 2. Check NOT_IN_MODEL
        if p_clean in ("tauc_a", "tau_c"):
            # Check if tau_c was actually in the model / starting parameters
            has_tauc_in_starting = any("TAUC" in k for k in self.starting_param_names)
            if not has_tauc_in_starting and (value is None or value == 0.0):
                return ResolvedParameter(
                    name=param_name,
                    scope=scope,
                    value=None,
                    status=ParameterStatus.NOT_IN_MODEL,
                    unit=unit,
                )

        if value is None:
            return ResolvedParameter(
                name=param_name,
                scope=scope,
                value=None,
                status=ParameterStatus.NOT_IN_MODEL,
                unit=unit,
            )

        # 3. Bounds the fit was given
        bound_low, bound_high = self._bounds_for(p_clean, scope_clean, field, conditions)

        # Populations are shown in percent. The grid axes and the samples hold fractions, so
        # their errors are worked out on the fraction and scaled afterwards.
        search_value, scale = value, 1.0
        if p_clean in ("pb", "pa", "pc") and unit == "%" and abs(value) <= 1.0:
            scale = 100.0
            value = value * scale
            if cov_stderr is not None:
                cov_stderr = cov_stderr * scale
            if bound_low is not None and abs(bound_low) <= 1.0:
                bound_low = bound_low * scale
            if bound_high is not None and abs(bound_high) <= 1.0:
                bound_high = bound_high * scale

        def scaled(errors: tuple[Optional[float], ...]) -> list[Optional[float]]:
            return [e * scale if e is not None else None for e in errors]

        # 4. Parameter Status determination
        if is_fixed:
            status = ParameterStatus.FIXED
        elif is_derived:
            status = ParameterStatus.DERIVED

        # 5. Apply Uncertainty Precedence Hierarchy
        res = None

        # Priority 1: GRID
        grid_res = self._resolve_grid_uncertainty(p_clean, scope_clean, search_value, field, conditions)
        if grid_res is not None:
            err_l, err_h, err_l_95, err_h_95 = scaled(grid_res)
            res = ResolvedParameter(
                name=param_name,
                scope=scope,
                value=value,
                err_low=err_l,
                err_high=err_h,
                err_low_95=err_l_95,
                err_high_95=err_h_95,
                source=UncertaintySource.GRID,
                status=status,
                unit=unit,
                expression=expression,
                bound_low=bound_low,
                bound_high=bound_high,
                is_asymmetric=bool(abs(err_l - err_h) > 1e-6),
                method_name="Grid 1D",
            )

        # Priority 2: RESAMPLED (Monte Carlo / Bootstrap / MCMC)
        if res is None:
            resample_res = self._resolve_resampled_uncertainty(
                p_clean, scope_clean, search_value, field, conditions,
            )
            if resample_res is not None:
                err_l, err_h, err_l_95, err_h_95 = scaled(resample_res[:4])
                n_s, m_name = resample_res[4:]
                res = ResolvedParameter(
                    name=param_name,
                    scope=scope,
                    value=value,
                    err_low=err_l,
                    err_high=err_h,
                    err_low_95=err_l_95,
                    err_high_95=err_h_95,
                    source=UncertaintySource.RESAMPLED,
                    status=status,
                    unit=unit,
                    n_samples=n_s,
                    expression=expression,
                    bound_low=bound_low,
                    bound_high=bound_high,
                    is_asymmetric=bool(abs(err_l - err_h) > 1e-6),
                    method_name=m_name,
                )

        # Priority 3: COVARIANCE
        if res is None:
            if cov_stderr is not None and math.isfinite(cov_stderr) and cov_stderr > 0:
                res = ResolvedParameter(
                    name=param_name,
                    scope=scope,
                    value=value,
                    err_low=cov_stderr,
                    err_high=cov_stderr,
                    err_low_95=cov_stderr * 1.96,
                    err_high_95=cov_stderr * 1.96,
                    source=UncertaintySource.COVARIANCE,
                    status=status,
                    unit=unit,
                    expression=expression,
                    bound_low=bound_low,
                    bound_high=bound_high,
                    is_asymmetric=False,
                    method_name="Covariance",
                )

        # Priority 4: NONE
        if res is None:
            res = ResolvedParameter(
                name=param_name,
                scope=scope,
                value=value,
                err_low=None,
                err_high=None,
                source=UncertaintySource.NONE,
                status=status,
                unit=unit,
                expression=expression,
                bound_low=bound_low,
                bound_high=bound_high,
                is_asymmetric=False,
            )

        res.flag_reason = _bound_reached(res)
        res.is_near_bound = res.flag_reason is not None
        if res.is_near_bound and res.status == ParameterStatus.FITTED:
            res.status = ParameterStatus.AT_BOUND

        res.conditions = label
        self.resolution_ledger[f"{param_name}_{scope}" + (f"_{field}" if label else "")] = res
        return res
