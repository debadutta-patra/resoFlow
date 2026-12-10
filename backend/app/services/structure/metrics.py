"""
Metric catalogue for Structure Viewer.

Builds the list of available metrics for a given analysis type and step,
based on the actual data present in the results bundle.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from ..fitting.chemex_output.models import StepResult, StepResidueModel
from ..results_bundle import store, is_bundle_valid
from ...routers.analysis import _get_analysis_run_dir
from ...models import Analysis


# Metric definitions per analysis type
# scope: "per_residue" | "global_shared" | "fixed"
# signed: True for Δω (CEST), False for rates, populations, etc.
# sign_defined: True only for CEST Δω (CPMG Δω sign is undefined)
# step_specific: True for R2_A/R1_A per B0 field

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
        "section_prefix": "R1_A, B0->",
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
        "section_prefix": "R2_A, B0->",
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
        "section_prefix": "R2_B, B0->",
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
    """Expand step-specific metrics (e.g., R2_A per B0 field) based on actual data."""
    metrics = []
    
    for base in base_metrics:
        if not base.get("step_specific"):
            metrics.append(base)
            continue
        
        # Step-specific: find all matching sections in step data
        prefix = base.get("section_prefix", "")
        if not prefix:
            metrics.append(base)
            continue
        
        # Check both step.parameters and step.residues for matching sections
        sections_found = set()
        
        # From step.parameters (fitted/fixed/constrained)
        if step.parameters:
            for group in (step.parameters.fitted, step.parameters.fixed, step.parameters.constrained):
                for section in group.keys():
                    if section.startswith(prefix):
                        # Extract B0 value from section like "R2_A, B0->800.0MHZ"
                        import re
                        match = re.search(r'B0->([\d.]+)MHZ', section)
                        if match:
                            b0 = match.group(1)
                            sections_found.add(b0)
        
        # From step.residues (per-residue parameters)
        for res_model in step.residues.values():
            for section in res_model.parameters.keys():
                if section.startswith(prefix):
                    import re
                    match = re.search(r'B0->([\d.]+)MHZ', section)
                    if match:
                        b0 = match.group(1)
                        sections_found.add(b0)
        
        # Create a metric for each B0 field found
        for b0 in sorted(sections_found, key=float):
            m = base.copy()
            m["key"] = f"{base['key']}_{b0}"
            m["label"] = f"{base['label']} @ {b0} MHz"
            m["section"] = f"{prefix}{b0}.0MHZ"
            m["b0_field"] = float(b0)
            metrics.append(m)
        
        # If no B0 fields found, add base metric anyway (will be filtered later if no data)
        if not sections_found:
            metrics.append(base)
    
    return metrics


def determine_metric_scope(
    analysis: Analysis,
    step: StepResult,
    metric_def: Dict[str, Any],
    fit_mode: str
) -> str:
    """Determine the scope of a metric: per_residue, global_shared, or fixed."""
    key = metric_def["key"]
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
        if fit_mode == "global" and key in ("kex_ab", "pb", "tau_b", "kab", "kba"):
            return "global_shared"
    
    return "per_residue"


def build_metric_catalogue(
    analysis: Analysis,
    step_name: str
) -> List[Dict[str, Any]]:
    """Build the complete metric catalogue for an analysis and step."""
    # Get run directory and validate bundle
    run_dir = _get_analysis_run_dir(analysis)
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
        scope = determine_metric_scope(analysis, step, metric, fit_mode)
        metric["scope"] = scope
        
        # Check if this metric has any data in the step
        has_data = _metric_has_data(step, metric)
        if has_data or metric.get("is_default"):
            result.append(metric)
    
    return result


def _metric_has_data(step: StepResult, metric_def: Dict[str, Any]) -> bool:
    """Check if a metric has any data in the step."""
    key = metric_def["key"]
    section = metric_def.get("section")
    global_key = metric_def.get("global_key")
    special = metric_def.get("special")
    section_prefix = metric_def.get("section_prefix")
    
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
    
    if section_prefix:
        # Check for any B0-specific section
        for res_model in step.residues.values():
            for sec in res_model.parameters.keys():
                if sec.startswith(section_prefix):
                    if res_model.parameters[sec].value is not None:
                        return True
        return False
    
    return False


import os
from ...routers.analysis import _get_analysis_run_dir
from ...services.results_bundle import store, is_bundle_valid
from ...models import Analysis