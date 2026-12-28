"""
Metric catalogue for Structure Viewer.

Builds the list of available metrics for a given analysis type and step,
based on the actual data present in the results bundle.
"""

from __future__ import annotations

import os
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

from ..fitting.chemex_output.models import StepResult
from ..results_bundle import store, is_bundle_valid
from ..analysis_paths import get_analysis_run_dir
from ...models import Analysis


# Metric definitions per analysis type
# scope: "per_residue" | "global_shared" | "fixed"
# signed: True for Δω (CEST), False for rates, populations, etc.
# sign_defined: True only for CEST Δω (CPMG Δω sign is undefined)
# step_specific: True for R2_A/R1_A per B0 field
# section: the name of the parameter in the ChemEx results, without its conditions

EXCHANGE_METRICS = [
    {
        "key": "dw_ab",
        "label": "Δω_AB",
        "unit": "ppm",
        "scope": "per_residue",
        "signed": True,
        "sign_defined": True,  # CEST determines sign
        "is_default": True,
        "step_specific": False,
        "section": "DW_AB",
    },
    {
        "key": "dw_ac",
        "label": "Δω_AC",
        "unit": "ppm",
        "scope": "per_residue",
        "signed": True,
        "sign_defined": True,
        "is_default": False,
        "step_specific": False,
        "section": "DW_AC",
    },
    {
        "key": "kex_ab",
        "label": "kex_AB",
        "unit": "s⁻¹",
        "scope": "per_residue",  # may be global_shared
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "GLOBAL",
        "global_key": "kex_ab",
    },
    {
        "key": "pb",
        "label": "pB",
        "unit": "%",
        "scope": "per_residue",  # may be global_shared
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "GLOBAL",
        "global_key": "pb",
    },
    {
        "key": "kab",
        "label": "k_AB",
        "unit": "s⁻¹",
        "scope": "per_residue",  # may be global_shared
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "GLOBAL",
        "global_key": "kab",
        "derived": True,
    },
    {
        "key": "kba",
        "label": "k_BA",
        "unit": "s⁻¹",
        "scope": "per_residue",  # may be global_shared
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "GLOBAL",
        "global_key": "kba",
        "derived": True,
    },
    {
        "key": "tau_b",
        "label": "τ_B",
        "unit": "ms",
        "scope": "per_residue",  # may be global_shared
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "GLOBAL",
        "global_key": "tau_b",
        "derived": True,
    },
    {
        "key": "cs_a",
        "label": "CS_A",
        "unit": "ppm",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "CS_A",
    },
    {
        "key": "cs_b",
        "label": "CS_B",
        "unit": "ppm",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "section": "CS_B",
    },
    {
        "key": "r1_a",
        "label": "R₁ᴬ",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": True,  # per B0 field
        "section": "R1_A",
    },
    {
        "key": "r2_a",
        "label": "R₂ᴬ",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": True,  # per B0 field
        "section": "R2_A",
    },
    {
        "key": "r2_b",
        "label": "R₂ᴮ",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": True,
        "section": "R2_B",
    },
    {
        "key": "redchi",
        "label": "red-χ²",
        "unit": "",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "special": "redchi",
    },
]

RELAXATION_METRICS = [
    {
        "key": "rate",
        "label": "Rate",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": True,
        "step_specific": False,
    },
]

HETNOE_METRICS = [
    {
        "key": "rate",
        "label": "hetNOE",
        "unit": "ratio",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": True,
        "step_specific": False,
    },
]

SDM_METRICS = [
    {
        "key": "j0",
        "label": "J(0)",
        "unit": "ns·rad⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": True,
        "step_specific": False,
    },
    {
        "key": "j_wn",
        "label": "J(ω_N)",
        "unit": "ns·rad⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "j_h",
        "label": "J(0.87ω_H)",
        "unit": "ns·rad⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "tau_c",
        "label": "τ_c",
        "unit": "ns",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "r1",
        "label": "R₁",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "r2",
        "label": "R₂",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "noe",
        "label": "hetNOE",
        "unit": "ratio",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "sigma",
        "label": "σ_NH",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
    },
    {
        "key": "rex",
        "label": "R_ex",
        "unit": "s⁻¹",
        "scope": "per_residue",
        "signed": False,
        "sign_defined": False,
        "is_default": False,
        "step_specific": False,
        "experimental": True,
    },
]


#: One condition in a section name such as "R2_A, T->25.0C, B0->600.3MHZ". ChemEx
#: writes T, B0, [P], [L] and D2O, in this order, and only those that were given.
_CONDITION = re.compile(r"(T|B0|\[P\]|\[L\]|D2O)->([-+]?\d+(?:\.\d+)?(?:E[-+]?\d+)?)(?:C|MHZ|M)?")

#: Condition -> its mark in a metric key and its text in a label, in label order.
_CONDITION_TEXT = {
    "B0": ("", "{} MHz"),
    "T": ("t", "{} °C"),
    "[P]": ("p", "[P] {} M"),
    "[L]": ("l", "[L] {} M"),
    "D2O": ("d2o", "D₂O {}"),
}


def _parse_section(section: str) -> Optional[Tuple[str, Dict[str, str]]]:
    """Name and conditions of a section, or None if it has another qualifier."""
    name, *qualifiers = [part.strip() for part in section.upper().split(",")]
    conditions = {}
    for qualifier in qualifiers:
        match = _CONDITION.fullmatch(qualifier)
        if not match:
            return None
        conditions[match.group(1)] = match.group(2)
    return name, conditions


def expand_exchange_metrics(
    base_metrics: List[Dict[str, Any]],
    sections: Iterable[str],
    global_names: Iterable[str],
) -> List[Dict[str, Any]]:
    """The metrics of one step: every base metric at every set of conditions found.

    This is the only link between a metric key and the results. The catalogue
    lists what it returns and ``find_exchange_metric`` looks a key up in it, so a
    metric that is offered always leads to its values. ``section`` (or
    ``global_key``) of a returned metric is the name as found, never one rebuilt
    from the key.

    The kinetics (metrics with a ``global_key``) are taken from the residues if they
    have their own, as in the residue-specific models, and from the globals otherwise:
    the globals of such a model are only the mean of its residues.

    The field of a rate is always in its key ("r2_a_600.3"). Any other condition
    is added only when it tells two sets of the step apart ("dw_ab_t25.0" and
    "dw_ab_t35.0"): saved views store the keys without it.
    """
    def by_name(names: Iterable[str]) -> Dict[str, List[Tuple[Dict[str, str], str]]]:
        found: Dict[str, List[Tuple[Dict[str, str], str]]] = {}
        # The bundle has each global in capitals and in small letters: take one.
        for raw in {name.upper(): name for name in sorted(names, reverse=True)}.values():
            parsed = _parse_section(raw)
            if parsed:
                found.setdefault(parsed[0], []).append((parsed[1], raw))
        return found

    per_residue, shared = by_name(sections), by_name(global_names)

    def is_shared(base: Dict[str, Any]) -> bool:
        return bool(base.get("global_key")) and base["global_key"].upper() not in per_residue

    def sets_of(base: Dict[str, Any]) -> List[Tuple[Dict[str, str], str]]:
        names = shared if is_shared(base) else per_residue
        return names.get((base.get("global_key") or base.get("section", "")).upper(), [])

    # Decided for the whole step, so that the temperature is either in all the
    # keys and labels or in none.
    varying = {
        condition
        for base in base_metrics
        for condition in _CONDITION_TEXT
        if len({conditions.get(condition) for conditions, _ in sets_of(base)}) > 1
    }

    metrics = []
    for base in base_metrics:
        found = sets_of(base)
        if not found:
            metrics.append(base)  # filtered later: it has no data
            continue

        shown = [
            c for c in _CONDITION_TEXT
            if c in varying or (c == "B0" and base.get("step_specific"))
        ]
        found = sorted(found, key=lambda item: [float(item[0].get(c, "-inf")) for c in shown])
        for index, (conditions, name) in enumerate(found):
            metric = base.copy()
            if is_shared(base):
                metric["global_key"] = name
            else:
                metric.pop("global_key", None)
                metric["section"] = name
            metric["is_default"] = base["is_default"] and index == 0
            texts = []
            for condition in shown:
                value = conditions.get(condition)
                if value is None:
                    continue
                mark, text = _CONDITION_TEXT[condition]
                # The key is also a file name and part of a link: no "+".
                metric["key"] += f"_{mark}{value.lower().replace('+', '')}"
                texts.append(text.format(f"{float(value):g}" if "E" in value else value))
            if texts:
                metric["label"] = f"{base['label']} @ {', '.join(texts)}"
            metrics.append(metric)

    return metrics


def _names_as_found(step_globals: Dict[str, Any]) -> List[str]:
    """Names of the globals, without the second names of those that have conditions.

    The parser also stores "KEX_AB, T->25.0C" as "KEX_AB" if it is the only one.
    """
    def key_of(param: Any) -> str:
        return (param.get("key") if isinstance(param, dict) else param.key) or ""

    return [name for name, param in step_globals.items() if "," in name or "," not in key_of(param)]


def find_exchange_metric(step_data: Dict[str, Any], metric_key: str) -> Optional[Dict[str, Any]]:
    """The metric with this key in a step as stored in the results bundle."""
    metrics = expand_exchange_metrics(
        EXCHANGE_METRICS,
        {s for res in step_data.get("residues", {}).values() for s in res.get("parameters", {})},
        _names_as_found(step_data.get("globals", {})),
    )
    return next((m for m in metrics if m["key"] == metric_key), None)


def get_base_metrics_for_analysis_type(analysis_type: str) -> List[Dict[str, Any]]:
    """Get base metric definitions for an analysis type."""
    atype = (analysis_type or "").upper()
    if atype in ("15N-CEST", "CEST", "CPMG", "EXCHANGE"):
        return EXCHANGE_METRICS
    elif atype in ("R1", "R2"):
        return RELAXATION_METRICS
    elif atype == "HETNOE":
        return HETNOE_METRICS
    elif atype == "SDM":
        return SDM_METRICS
    return []


def get_step_specific_metrics(step: StepResult, base_metrics: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Expand the metrics per field, temperature, ... based on actual data."""
    return expand_exchange_metrics(
        base_metrics,
        {section for res_model in step.residues.values() for section in res_model.parameters},
        _names_as_found(step.globals),
    )


def determine_metric_scope(
    analysis: Analysis,
    step: StepResult,
    metric_def: Dict[str, Any],
    fit_mode: str
) -> str:
    """Determine the scope of a metric: per_residue, global_shared, or fixed."""
    section = metric_def.get("section")
    global_key = metric_def.get("global_key")
    
    # Check if it's a fixed parameter in this step
    is_fixed = False
    if step.parameters and section:
        if section in step.parameters.fixed:
            # Check if any residue has this as fixed
            for res_params in step.parameters.fixed[section].values():
                if res_params.is_fixed:
                    is_fixed = True
                    break
        # Also check per-residue fixed
        for res_model in step.residues.values():
            if section in res_model.parameters:
                if res_model.parameters[section].is_fixed:
                    is_fixed = True
                    break
    
    if is_fixed:
        return "fixed"
    
    # Check if it's a global parameter shared across residues
    if global_key and global_key in step.globals:
        # In global fit mode, kex/pB/tau_b are global
        if fit_mode == "global":
            return "global_shared"
    
    return "per_residue"


def build_metric_catalogue(
    analysis: Analysis,
    step_name: str
) -> List[Dict[str, Any]]:
    """Build the complete metric catalogue for an analysis and step."""
    # Get run directory and validate bundle
    run_dir = get_analysis_run_dir(analysis)
    if not run_dir or not os.path.exists(run_dir):
        return []
    
    if not is_bundle_valid(run_dir):
        return []
    
    # Get step data from bundle
    summary = store.get_summary(run_dir)
    step_data = summary.get("steps", {}).get(step_name)
    if not step_data:
        return []
    
    # Parse step result
    from ..fitting.chemex_output.models import StepResult
    step = StepResult.model_validate(step_data)
    
    fit_mode = summary.get("fit_mode", "global")
    base_metrics = get_base_metrics_for_analysis_type(analysis.analysis_type)
    step_metrics = get_step_specific_metrics(step, base_metrics)
    
    # Determine scope for each metric and filter to those with data
    result = []
    for metric in step_metrics:
        # A new dict: ``metric`` may be one of the module-level definitions, which
        # every analysis shares.
        metric = {**metric, "scope": determine_metric_scope(analysis, step, metric, fit_mode)}
        
        # Check if this metric has any data in the step
        has_data = _metric_has_data(step, metric)
        if has_data or metric.get("is_default"):
            result.append(metric)
    
    return result


def _metric_has_data(step: StepResult, metric_def: Dict[str, Any]) -> bool:
    """Check if a metric has any data in the step."""
    section = metric_def.get("section")
    global_key = metric_def.get("global_key")
    special = metric_def.get("special")
    
    if special == "redchi":
        # Check if any residue has redchi
        for res_model in step.residues.values():
            if res_model.chi2_red is not None:
                return True
        return False
    
    if global_key and global_key in step.globals:
        return step.globals[global_key].value is not None
    
    if section:
        # Check per-residue parameters
        for res_model in step.residues.values():
            if section in res_model.parameters:
                if res_model.parameters[section].value is not None:
                    return True
        return False
    
    return False
