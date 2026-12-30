# backend/app/services/reporting/model.py
"""
Data model and model-builder for resoFlow report generation.
Extracts data assembly, uncertainty resolution, and flag evaluation out of
the rendering layer per WeasyPrint design spec §3.
"""

from __future__ import annotations

import json
import logging
import math
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union

import numpy as np

from .residue_review import load_residue_review
from .uncertainty import (
    UncertaintyResolver,
    UncertaintySource,
    ParameterStatus,
    ResolvedParameter,
)
from .kinetics import propagate_derived_kinetics, DerivedKineticResult
from .provenance import (
    extract_report_provenance,
    ReportProvenance,
    DegreeOfFreedomAccounting,
)
from ..fitting.chemex_output import RunResult
from ..fitting.relaxation_uncertainty import correct_saved_covariance
from ..fitting.sdm_runner import NOE_THRESHOLD_UNSET
from ..fitting.statistics_engine import shared_replicates
from ..fitting.param_canonicalizer import (
    canonicalize,
    conditions_sort_key,
    parse_condition,
    unique_names,
)

logger = logging.getLogger(__name__)

#: Bump when the serialized shape of ReportModel, or how its values are worked out,
#: changes in a way a cached ``results/report_model.json`` must not satisfy. The cache is a derived
#: artifact: a stale one silently renders a report from yesterday's fields
#: (for example per-residue experiments written before they were serialized),
#: and because ingest built the new bundle while the old model was still in
#: place, the staleness could reproduce itself indefinitely.
REPORT_MODEL_SCHEMA_VERSION = 7


def natural_sort_key(s: str) -> list:
    """Sort residues numerically (e.g. 2N, 14N, 55N, 100N)."""
    return [int(text) if text.isdigit() else text.lower() for text in re.split(r"([0-9]+)", s)]


def is_residue_excluded(
    residue: Any,
    excluded: Optional[Sequence[str]],
    res_num: Optional[int] = None,
) -> bool:
    """
    Check if a residue (string like '10PHE', '15N', or int 10) matches
    any residue in the excluded list.
    """
    if not excluded or residue is None:
        return False

    r_str = str(residue).strip().upper()
    if not r_str:
        return False

    r_digits = "".join(c for c in r_str if c.isdigit())
    r_letters = "".join(c for c in r_str if c.isalpha())

    for ex in excluded:
        if not ex:
            continue
        ex_str = str(ex).strip().upper()
        if not ex_str:
            continue
        if r_str == ex_str:
            return True

        ex_digits = "".join(c for c in ex_str if c.isdigit())
        ex_letters = "".join(c for c in ex_str if c.isalpha())

        if res_num is not None and ex_digits and str(res_num) == ex_digits:
            if not ex_letters or not r_letters or ex_letters == r_letters:
                return True

        if r_digits and ex_digits and r_digits == ex_digits:
            if not r_letters or not ex_letters or r_letters == ex_letters:
                return True

    return False


def is_param_excluded(param_name: str, excluded: Optional[Sequence[str]]) -> bool:
    """
    Check if a parameter name (e.g. '[R2, NUC->10PHE]', 'R2, NUC->10PHE', 'I0, NUC->10PHE')
    is associated with an excluded residue.
    """
    if not excluded or not param_name:
        return False

    p_clean = param_name.strip().strip("[]")
    parts = [x.strip() for x in p_clean.split(",")]
    if not parts:
        return False

    base = parts[0].upper()
    if base in ("KEX_AB", "KEX", "PB", "PA", "KAB", "KBA", "TAUC_A", "TAUC"):
        return False

    # Find NUC-> part or residue part
    res = None
    for part in parts[1:]:
        if part.upper().startswith("NUC->"):
            res = part[5:].strip()
            break
        elif not parse_condition(part):
            res = part.strip()
            break

    if res:
        return is_residue_excluded(res, excluded)

    # Fallback substring check
    upper_param = param_name.upper()
    for ex in excluded:
        if not ex:
            continue
        ex_upper = str(ex).strip().upper()
        if not ex_upper:
            continue
        if f"NUC->{ex_upper}" in upper_param or f", {ex_upper}" in upper_param or f",{ex_upper}" in upper_param:
            return True
        ex_digits = "".join(c for c in ex_upper if c.isdigit())
        if ex_digits and (f"NUC->{ex_digits}" in upper_param or f", {ex_digits}" in upper_param or f",{ex_digits}" in upper_param):
            return True

    return False


def resolved_param_to_dict(p: ResolvedParameter) -> dict[str, Any]:
    """Serialize a ResolvedParameter instance to a JSON-compatible dict."""
    return {
        "name": p.name,
        "scope": p.scope,
        "value": p.value,
        "sigma": p.sigma,
        "err_low": p.err_low,
        "err_high": p.err_high,
        "err_low_95": p.err_low_95,
        "err_high_95": p.err_high_95,
        "source": p.source.value if hasattr(p.source, "value") else str(p.source),
        "status": p.status.value if hasattr(p.status, "value") else str(p.status),
        "unit": p.unit,
        "n_samples": p.n_samples,
        "expression": p.expression,
        "is_near_bound": p.is_near_bound,
        "bound_low": p.bound_low,
        "bound_high": p.bound_high,
        "flag_reason": p.flag_reason,
        "is_asymmetric": p.is_asymmetric,
        "method_name": p.method_name,
        **({"conditions": p.conditions} if p.conditions else {}),
    }


def derived_kinetic_to_dict(k: DerivedKineticResult) -> dict[str, Any]:
    """Serialize a DerivedKineticResult instance to a JSON-compatible dict."""
    return {
        "name": k.name,
        "symbol": k.symbol,
        "value": k.value,
        "sigma": k.sigma,
        "err_low": k.err_low,
        "err_high": k.err_high,
        "err_low_95": k.err_low_95,
        "err_high_95": k.err_high_95,
        "unit": k.unit,
        "propagation_method": k.propagation_method,
        "source": k.source.value if hasattr(k.source, "value") else str(k.source),
        "status": k.status.value if hasattr(k.status, "value") else str(k.status),
        "n_samples": k.n_samples,
        "correlation_r": k.correlation_r,
        "expression": k.expression,
        **({"conditions": k.conditions} if k.conditions else {}),
    }


def dof_accounting_to_dict(d: DegreeOfFreedomAccounting) -> dict[str, Any]:
    """Serialize a DegreeOfFreedomAccounting instance to a JSON-compatible dict."""
    return {
        "n_data_global": d.n_data_global,
        "n_global_params": d.n_global_params,
        "n_local_params_total": d.n_local_params_total,
        "n_varys_global": d.n_varys_global,
        "dof_global": d.dof_global,
        "chi2_global": d.chi2_global,
        "chi2_red_global": d.chi2_red_global,
        "residue_dofs": to_json_serializable(d.residue_dofs),
        "reconciliation_note": d.reconciliation_note,
    }


def provenance_to_dict(p: ReportProvenance) -> dict[str, Any]:
    """Serialize a ReportProvenance instance to a JSON-compatible dict."""
    # The values and scripts themselves are in the archive's spectra_processing.json.
    spectra = [
        {k: v for k, v in record.items() if k not in ("values", "scripts")} for record in p.spectra
    ]
    return {
        "timestamp_iso": p.timestamp_iso,
        "resoflow_version": p.resoflow_version,
        "git_sha": p.git_sha,
        "chemex_version": p.chemex_version,
        "chemex_image_digest": p.chemex_image_digest,
        "analysis_name": p.analysis_name,
        "analysis_uuid": p.analysis_uuid,
        "analysis_type": p.analysis_type,
        "model_name": p.model_name,
        "minimizer": p.minimizer,
        "convergence_status": p.convergence_status,
        "b0_fields": list(p.b0_fields),
        "temperature_k": p.temperature_k,
        "carrier_ppm": p.carrier_ppm,
        "b1_fields": to_json_serializable(p.b1_fields),
        "input_files": to_json_serializable(p.input_files),
        "dof_accounting": dof_accounting_to_dict(p.dof_accounting),
        "delta_omega_convention": p.delta_omega_convention,
        "uncertainty_sources_used": list(p.uncertainty_sources_used),
        "has_statistics_runs": p.has_statistics_runs,
        "warnings": list(p.warnings),
        **({"spectra": spectra} if spectra else {}),
    }


def resolved_param_from_dict(d: Optional[dict[str, Any]]) -> Optional[ResolvedParameter]:
    """Deserialize a ResolvedParameter from a dict."""
    if not d or not isinstance(d, dict):
        return None
    source_val = d.get("source", "NONE")
    try:
        source = UncertaintySource(source_val)
    except Exception:
        source = UncertaintySource.NONE
    status_val = d.get("status", "FITTED")
    try:
        status = ParameterStatus(status_val)
    except Exception:
        status = ParameterStatus.FITTED
    return ResolvedParameter(
        name=d.get("name", ""),
        scope=d.get("scope", "global"),
        value=d.get("value"),
        err_low=d.get("err_low"),
        err_high=d.get("err_high"),
        err_low_95=d.get("err_low_95"),
        err_high_95=d.get("err_high_95"),
        source=source,
        status=status,
        unit=d.get("unit"),
        n_samples=d.get("n_samples"),
        expression=d.get("expression"),
        is_near_bound=bool(d.get("is_near_bound", False)),
        bound_low=d.get("bound_low"),
        bound_high=d.get("bound_high"),
        flag_reason=d.get("flag_reason"),
        is_asymmetric=bool(d.get("is_asymmetric", False)),
        method_name=d.get("method_name"),
        conditions=d.get("conditions"),
    )


def derived_kinetic_from_dict(d: Optional[dict[str, Any]]) -> Optional[DerivedKineticResult]:
    """Deserialize a DerivedKineticResult from a dict."""
    if not d or not isinstance(d, dict):
        return None
    source_val = d.get("source", "COVARIANCE")
    try:
        source = UncertaintySource(source_val)
    except Exception:
        source = UncertaintySource.COVARIANCE
    status_val = d.get("status", "DERIVED")
    try:
        status = ParameterStatus(status_val)
    except Exception:
        status = ParameterStatus.DERIVED
    return DerivedKineticResult(
        name=d.get("name", ""),
        symbol=d.get("symbol", ""),
        value=d.get("value"),
        err_low=d.get("err_low"),
        err_high=d.get("err_high"),
        err_low_95=d.get("err_low_95"),
        err_high_95=d.get("err_high_95"),
        unit=d.get("unit", "s⁻¹"),
        propagation_method=d.get("propagation_method", "COVARIANCE"),
        source=source,
        status=status,
        n_samples=d.get("n_samples"),
        correlation_r=d.get("correlation_r"),
        expression=d.get("expression", ""),
        conditions=d.get("conditions"),
    )


def dof_accounting_from_dict(d: Optional[dict[str, Any]]) -> Optional[DegreeOfFreedomAccounting]:
    """Deserialize a DegreeOfFreedomAccounting from a dict."""
    if not d or not isinstance(d, dict):
        return None
    return DegreeOfFreedomAccounting(
        n_data_global=int(d.get("n_data_global", 0)),
        n_global_params=int(d.get("n_global_params", 0)),
        n_local_params_total=int(d.get("n_local_params_total", 0)),
        n_varys_global=int(d.get("n_varys_global", 0)),
        dof_global=int(d.get("dof_global", 0)),
        chi2_global=float(d.get("chi2_global", 0.0)),
        chi2_red_global=float(d.get("chi2_red_global", 0.0)),
        residue_dofs=d.get("residue_dofs", {}),
        reconciliation_note=d.get("reconciliation_note", ""),
    )


_RESAMPLED_ARRAY_KEYS = ("replicates", "chains", "chisqr")


def resampled_to_dict(resampled: dict[str, dict], include_samples: bool = True) -> dict[str, Any]:
    """Serialize resampling statistics.

    Without samples, an entry names the folder they are in instead: as JSON, the samples of
    one MCMC run take gigabytes, and they are on disk as an array already.
    """
    out: dict[str, Any] = {}
    for method, entry in resampled.items():
        by_reference = not include_samples and "samples_from" in entry
        skipped = _RESAMPLED_ARRAY_KEYS if by_reference else ("samples_from",)
        out[method] = {k: v for k, v in entry.items() if k not in skipped}
    return to_json_serializable(out)


def _load_referenced_samples(source: dict[str, Any], analysis_dir: Path) -> dict[str, Any]:
    """The arrays that ``resampled_to_dict`` left out. Raises if they are not in the run any more."""
    from ..fitting.statistics_engine import load_replicates_or_fallback

    root = analysis_dir.resolve()
    folder = (root / str(source.get("dir", ""))).resolve()
    if not folder.is_relative_to(root):
        raise ValueError("The samples of a cached report model are outside its run folder")
    loaded = load_replicates_or_fallback(folder, str(source.get("method", "")))
    if not loaded or loaded.get("replicates") is None:
        raise ValueError(f"The samples of a cached report model are missing: {source.get('dir')}")
    return {key: loaded.get(key) for key in _RESAMPLED_ARRAY_KEYS if key in loaded}


def resampled_from_dict(
    d: Optional[dict[str, Any]],
    analysis_dir: Optional[Path] = None,
    loaded: Optional[dict[str, dict[str, Any]]] = None,
) -> dict[str, dict]:
    """Deserialize resampling statistics, with their arrays as numpy arrays.

    Report code slices replicates column-wise (``reps[:, i]``), so a cached model must
    hand back arrays exactly like a freshly built one. ``loaded`` keeps samples read from
    the run folder, for the steps of a report that share them.
    """
    loaded = {} if loaded is None else loaded
    out: dict[str, dict] = {}
    for method, entry in (d or {}).items():
        if not isinstance(entry, dict):
            continue
        restored = dict(entry)
        source = restored.get("samples_from")
        if isinstance(source, dict) and "replicates" not in restored:
            if analysis_dir is None:
                raise ValueError("A cached report model without samples needs its run folder")
            key = f"{source.get('method')}|{source.get('dir')}"
            if key not in loaded:
                loaded[key] = _load_referenced_samples(source, analysis_dir)
            restored.update(loaded[key])
        for key in _RESAMPLED_ARRAY_KEYS:
            value = restored.get(key)
            if isinstance(value, (list, tuple)):
                try:
                    restored[key] = np.asarray(value, dtype=np.float64)
                except (TypeError, ValueError):
                    pass
        out[method] = restored
    return out


def _bundle_is_outdated(a_dir: Path) -> bool:
    """True when the results bundle was written by another parser version.

    Asked before its report model is read: older ones can hold gigabytes of samples.
    """
    from ..results_bundle.schema import PARSER_VERSION

    try:
        manifest = json.loads((a_dir / "results" / "manifest.json").read_text(encoding="utf-8"))
        return manifest.get("parser_version") != PARSER_VERSION
    except (OSError, ValueError, AttributeError):
        return False


def provenance_from_dict(d: Optional[dict[str, Any]]) -> ReportProvenance:
    """Deserialize a ReportProvenance from a dict."""
    d = d or {}
    dof_data = d.get("dof_accounting")
    dof_acc = dof_accounting_from_dict(dof_data) if dof_data else DegreeOfFreedomAccounting()
    return ReportProvenance(
        timestamp_iso=d.get("timestamp_iso", ""),
        resoflow_version=d.get("resoflow_version", ""),
        git_sha=d.get("git_sha"),
        chemex_version=d.get("chemex_version"),
        chemex_image_digest=d.get("chemex_image_digest"),
        analysis_name=d.get("analysis_name", ""),
        analysis_uuid=d.get("analysis_uuid", ""),
        analysis_type=d.get("analysis_type", ""),
        model_name=d.get("model_name"),
        minimizer=d.get("minimizer", "trf"),
        convergence_status=d.get("convergence_status", "SUCCESS"),
        b0_fields=tuple(d.get("b0_fields", ())),
        temperature_k=d.get("temperature_k"),
        carrier_ppm=d.get("carrier_ppm"),
        b1_fields=d.get("b1_fields", {}),
        input_files=d.get("input_files", {}),
        dof_accounting=dof_acc,
        delta_omega_convention=d.get("delta_omega_convention", "B - A"),
        uncertainty_sources_used=tuple(d.get("uncertainty_sources_used", ())),
        has_statistics_runs=bool(d.get("has_statistics_runs", False)),
        warnings=tuple(d.get("warnings", ())),
        spectra=list(d.get("spectra", ())),
    )


def to_json_serializable(obj: Any) -> Any:
    """Recursively convert data structures to plain JSON-serializable types."""
    if obj is None:
        return None
    if isinstance(obj, (str, int, bool)):
        return obj
    if isinstance(obj, (float, np.floating)):
        return None if (math.isnan(obj) or math.isinf(obj)) else float(obj)
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.ndarray):
        return [to_json_serializable(x) for x in obj.tolist()]
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, Path):
        return obj.name
    if isinstance(obj, ResidueRecord):
        return obj.to_dict()
    if isinstance(obj, ResolvedParameter):
        return resolved_param_to_dict(obj)
    if isinstance(obj, DerivedKineticResult):
        return derived_kinetic_to_dict(obj)
    if isinstance(obj, ReportProvenance):
        return provenance_to_dict(obj)
    if isinstance(obj, DegreeOfFreedomAccounting):
        return dof_accounting_to_dict(obj)
    if hasattr(obj, "to_dict") and callable(obj.to_dict):
        return obj.to_dict()
    if isinstance(obj, dict):
        return {str(k): to_json_serializable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [to_json_serializable(x) for x in obj]
    return str(obj)


def grid_1d_to_dict(grid_1d: dict) -> dict[str, Any]:
    """Grid profiles by the name of their parameter, with the conditions that tell them apart."""
    names = unique_names([str(prof.get("parameter") or key) for key, prof in grid_1d.items()])
    return dict(zip(names, to_json_serializable(list(grid_1d.values()))))


#: Attribute of a ResidueRecord -> its parameter in the ChemEx results.
_RESIDUE_PARAMETERS = {
    "dw": "dw_ab", "r1a": "r1_a", "r2a": "r2_a", "r2b": "r2_b", "csa": "cs_a", "csb": "cs_b",
}


@dataclass
class ResidueRecord:
    """Residue-level resolved parameters, quality flags, and metadata."""
    raw_key: str
    display_name: str
    chi2_red: float | None
    dw: ResolvedParameter
    r1a: ResolvedParameter
    r2a: ResolvedParameter
    r2b: ResolvedParameter
    csa: ResolvedParameter
    csb: ResolvedParameter
    flags: list[str]
    experiments: list[dict]
    step_name: Optional[str] = None
    rate: Optional[ResolvedParameter] = None
    amplitude: Optional[ResolvedParameter] = None
    decay_curve_data: Optional[dict] = None
    res_num: Optional[int] = None
    res_name: Optional[str] = None
    rmse: Optional[float] = None
    # Field-dependent rates, when the fit spanned more than one static field.
    # {"r2_a": [("500.0MHZ", ResolvedParameter), ("800.0MHZ", ...)], ...}
    # The scalar r2a/r2b/r1a attributes hold a single field's value, so for a
    # multi-field fit they cannot be shown unlabelled.
    rates_by_field: dict[str, list[tuple[str, ResolvedParameter]]] = field(
        default_factory=dict
    )
    # Parameters fitted at several temperatures or concentrations, each value with its
    # conditions: {"dw_ab": [("25.0 °C", ResolvedParameter), ("35.0 °C", ...)], ...}
    # The scalar attribute of such a parameter has no value.
    by_conditions: dict[str, list[tuple[str, ResolvedParameter]]] = field(
        default_factory=dict
    )

    def values_of(self, attr: str) -> list[tuple[str, ResolvedParameter]]:
        """All values of "dw", "r2a", ..., with their conditions if the fit has several sets.

        With one set it is the summary value, also if there are several static fields.
        """
        name = _RESIDUE_PARAMETERS[attr]
        by_field = self.rates_by_field.get(name) if self.by_conditions else None
        return self.by_conditions.get(name) or by_field or [("", getattr(self, attr))]

    @property
    def status_text(self) -> str:
        """Status of Δω, at every set of conditions if they differ."""
        return ", ".join(dict.fromkeys(str(getattr(p.status, "value", p.status)) for _, p in self.values_of("dw")))

    @property
    def is_multi_field(self) -> bool:
        return any(len(v) > 1 for v in self.rates_by_field.values())

    @property
    def has_flags(self) -> bool:
        return bool(self.flags)

    @property
    def anchor(self) -> str:
        prefix = f"res-{self.step_name}-" if self.step_name else "res-"
        return prefix + re.sub(r"[^A-Za-z0-9]", "-", self.raw_key)

    def __getitem__(self, key: str) -> Any:
        """Allow backward-compatible dictionary-style access."""
        if hasattr(self, key):
            return getattr(self, key)
        raise KeyError(key)

    def __contains__(self, key: str) -> bool:
        return hasattr(self, key)

    def get(self, key: str, default: Any = None) -> Any:
        return getattr(self, key, default)

    def to_dict(self) -> dict[str, Any]:
        d = {
            "raw_key": self.raw_key,
            "display_name": self.display_name,
            "chi2_red": self.chi2_red,
            "dw": resolved_param_to_dict(self.dw),
            "r1a": resolved_param_to_dict(self.r1a),
            "r2a": resolved_param_to_dict(self.r2a),
            "r2b": resolved_param_to_dict(self.r2b),
            "csa": resolved_param_to_dict(self.csa),
            "csb": resolved_param_to_dict(self.csb),
            "flags": list(self.flags),
            "has_flags": self.has_flags,
            "anchor": self.anchor,
            "experiments": to_json_serializable(self.experiments),
        }
        if self.step_name is not None:
            d["step_name"] = self.step_name
        if self.rate is not None:
            d["rate"] = resolved_param_to_dict(self.rate)
        if self.amplitude is not None:
            d["amplitude"] = resolved_param_to_dict(self.amplitude)
        if self.res_num is not None:
            d["res_num"] = self.res_num
        if self.res_name is not None:
            d["res_name"] = self.res_name
        if self.rmse is not None:
            d["rmse"] = self.rmse
        if self.rates_by_field:
            d["rates_by_field"] = {
                name: [
                    {"field": f, **resolved_param_to_dict(p)} for f, p in entries
                ]
                for name, entries in self.rates_by_field.items()
            }
        if self.by_conditions:
            d["by_conditions"] = {
                name: [
                    {"label": label, **resolved_param_to_dict(p)} for label, p in entries
                ]
                for name, entries in self.by_conditions.items()
            }
        if self.decay_curve_data is not None:
            d["decay_curve_data"] = to_json_serializable(self.decay_curve_data)
        return d

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> ResidueRecord:
        rates_by_field: dict[str, list[tuple[str, ResolvedParameter]]] = {}
        for name, entries in d.get("rates_by_field", {}).items():
            field_list = []
            for e in entries:
                f_name = e.get("field", "")
                p = resolved_param_from_dict(e)
                if p is not None:
                    field_list.append((f_name, p))
            rates_by_field[name] = field_list
        by_conditions = {
            name: [(e.get("label", ""), p) for e in entries if (p := resolved_param_from_dict(e)) is not None]
            for name, entries in d.get("by_conditions", {}).items()
        }

        dw = resolved_param_from_dict(d.get("dw")) or ResolvedParameter("DW_AB", d.get("raw_key", ""), None)
        r1a = resolved_param_from_dict(d.get("r1a")) or ResolvedParameter("R1_A", d.get("raw_key", ""), None)
        r2a = resolved_param_from_dict(d.get("r2a")) or ResolvedParameter("R2_A", d.get("raw_key", ""), None)
        r2b = resolved_param_from_dict(d.get("r2b")) or ResolvedParameter("R2_B", d.get("raw_key", ""), None)
        csa = resolved_param_from_dict(d.get("csa")) or ResolvedParameter("CS_A", d.get("raw_key", ""), None)
        csb = resolved_param_from_dict(d.get("csb")) or ResolvedParameter("CS_B", d.get("raw_key", ""), None)

        return cls(
            raw_key=d.get("raw_key", ""),
            display_name=d.get("display_name", ""),
            chi2_red=d.get("chi2_red"),
            dw=dw,
            r1a=r1a,
            r2a=r2a,
            r2b=r2b,
            csa=csa,
            csb=csb,
            flags=list(d.get("flags", [])),
            experiments=list(d.get("experiments", [])),
            step_name=d.get("step_name"),
            rate=resolved_param_from_dict(d.get("rate")),
            amplitude=resolved_param_from_dict(d.get("amplitude")),
            decay_curve_data=d.get("decay_curve_data"),
            res_num=d.get("res_num"),
            res_name=d.get("res_name"),
            rmse=d.get("rmse"),
            rates_by_field=rates_by_field,
            by_conditions=by_conditions,
        )


@dataclass
class KineticSet:
    """The exchange parameters of a fit at one set of conditions."""
    #: "35.0 °C", or None if the fit has one set only
    conditions: Optional[str]
    params: dict[str, ResolvedParameter]  # "kex_ab", "pb"
    derived: dict[str, DerivedKineticResult]  # "kab", "kba", "tau_b", "tau_a"
    #: Conditions as ChemEx writes them, "T->35.0C"
    raw_conditions: str = ""


def kinetic_sets(item: Any) -> list[KineticSet]:
    """The exchange parameters of a report or of one of its steps, by their conditions.

    A fit with one set has the names "kex_ab" and "kab", others "kex_ab, T->35.0C".
    """
    sets: dict[str, KineticSet] = {}
    for kind, named in (("params", item.global_params), ("derived", (item.derived_kinetics or {}).items())):
        for full_name, value in named:
            name, _, conditions = full_name.partition(", ")
            if kind == "derived" or name in ("kex_ab", "pb"):
                found = sets.setdefault(conditions, KineticSet(None, {}, {}, conditions))
                found.conditions = found.conditions or value.conditions
                getattr(found, kind)[name] = value
    return list(sets.values())


def kinetic_samples(resampled: dict[str, dict], conditions: str = "") -> Optional[tuple[np.ndarray, np.ndarray]]:
    """Samples of k_ex and p_B (as a fraction) at one set of conditions, from the first method that has both."""
    for entry in resampled.values():
        reps = entry.get("replicates")
        if reps is None:
            continue
        keys = [canonicalize(name) for name in entry.get("parameter_names", [])]
        columns = [
            next((i for i, key in enumerate(keys) if key.is_global and key.name == name and key.matches_conditions(conditions)), None)
            for name in ("KEX_AB", "PB")
        ]
        if None not in columns:
            return reps[:, columns[0]], reps[:, columns[1]]
    return None


def kinetic_correlations(item: Any) -> list[dict[str, Any]]:
    """What a plot of k_ex against p_B shows, one per set of conditions that has samples."""
    plots = []
    # Samples are shown even where the parameters themselves are not known
    for found in kinetic_sets(item) or [KineticSet("", {}, {}, "")]:
        samples = kinetic_samples(item.resampled or {}, found.raw_conditions)
        if samples:
            kex, pb = found.params.get("kex_ab"), found.params.get("pb")
            plots.append({
                "samples_2d": (samples[1], samples[0]),
                "best_fit": (pb.value, kex.value) if kex and pb and kex.value and pb.value else None,
                "conditions": found.conditions,
            })
    return plots


def _kinetic_covariance_r(
    resolver: UncertaintyResolver, kex: ResolvedParameter, pb: ResolvedParameter, conditions: str
) -> Optional[float]:
    """The recorded correlation of k_ex and p_B at one set of conditions, or None.

    It belongs to the errors from the covariance, not to those from a grid or from samples.
    """
    if not kex.source == pb.source == UncertaintySource.COVARIANCE:
        return None
    recorded = resolver.recorded_correlations
    if recorded is None:
        return None
    keys = [canonicalize(name) for name in recorded["names"]]
    kex_at, pb_at = (
        [i for i, key in enumerate(keys) if key.matches(name, conditions=conditions)] for name in ("KEX_AB", "PB")
    )
    return recorded["matrix"][kex_at[0]][pb_at[0]] if len(kex_at) == len(pb_at) == 1 else None


def resolve_kinetics(
    resolver: UncertaintyResolver,
) -> tuple[list[tuple[str, ResolvedParameter]], dict[str, DerivedKineticResult]]:
    """The exchange parameters of a step and what follows from them, at each of its sets of conditions."""
    params: list[tuple[str, ResolvedParameter]] = []
    derived: dict[str, DerivedKineticResult] = {}
    sets = dict.fromkeys(c for name in ("kex_ab", "pb") for c in resolver.condition_sets(name))
    several = len(sets) > 1
    for conditions in sorted(sets, key=conditions_sort_key) if several else [""]:
        suffix = f", {conditions}" if several and conditions else ""
        found = {}
        for name in ("kex_ab", "pb"):
            if several and conditions not in resolver.condition_sets(name):
                continue  # it does not depend on all that the other one does
            found[name] = resolver.resolve(name, "global", conditions=conditions if several else None)
            params.append((name + suffix, found[name]))
        if len(found) < 2:
            continue

        kex, pb = found["kex_ab"], found["pb"]
        samples = kinetic_samples(resolver.resampled_cache, conditions)
        in_percent = pb.unit == "%"
        for name, result in propagate_derived_kinetics(
            kex_val=kex.value,
            pb_val=pb.value / 100.0 if (pb.value and in_percent) else pb.value,
            kex_sigma=kex.sigma,
            pb_sigma=(pb.sigma / 100.0 if pb.sigma else None) if in_percent else pb.sigma,
            correlation_r=_kinetic_covariance_r(resolver, kex, pb, conditions),
            samples={"kex": samples[0], "pb": samples[1]} if samples else None,
        ).items():
            result.conditions = kex.conditions
            derived[name + suffix] = result

    tauc_sets = resolver.condition_sets("tauc_a")
    for conditions in tauc_sets if len(tauc_sets) > 1 else [None]:
        tauc = resolver.resolve("tauc_a", "global", conditions=conditions)
        if tauc.status != ParameterStatus.NOT_IN_MODEL:
            params.append((f"tauc_a, {conditions}" if conditions else "tauc_a", tauc))
    return params, derived


def _build_residue_record(
    resolver: UncertaintyResolver,
    raw_key: str,
    r_data: dict[str, Any],
    residue_mapping: dict[str, str],
    step_name: Optional[str] = None,
) -> ResidueRecord:
    """The parameters of a residue in one step, with their errors and quality flags."""
    rates_by_field: dict[str, list[tuple[str, ResolvedParameter]]] = {}
    by_conditions: dict[str, list[tuple[str, ResolvedParameter]]] = {}
    for name in _RESIDUE_PARAMETERS.values():
        sets = resolver.condition_sets(name, raw_key)
        fields = resolver.available_fields(name, raw_key)
        if len(sets) > 1:
            by_conditions[name] = []
            for conditions in sets:
                for f in resolver.available_fields(name, raw_key, conditions) or [None]:
                    value = resolver.resolve(name, raw_key, field=f, conditions=conditions)
                    if len(fields) > 1:
                        value.conditions = resolver.label_of(conditions, f)
                    by_conditions[name].append((value.conditions or "", value))
        elif len(fields) > 1:
            rates_by_field[name] = [(f, resolver.resolve(name, raw_key, field=f)) for f in fields]
    if step_name and not by_conditions:
        rates_by_field = {}  # the tables of the steps show one value for each rate

    record = ResidueRecord(
        raw_key=raw_key,
        display_name=residue_mapping.get(raw_key, raw_key),
        chi2_red=r_data.get("parameters", {}).get("chi2_red"),
        **{attr: resolver.resolve(name, raw_key) for attr, name in _RESIDUE_PARAMETERS.items()},
        flags=[],
        experiments=r_data.get("experiments", []),
        step_name=step_name,
        rates_by_field=rates_by_field,
        by_conditions=by_conditions,
    )
    if record.chi2_red is None:
        record.chi2_red = r_data.get("chi2_red")

    def values(attr: str) -> list[ResolvedParameter]:
        name = _RESIDUE_PARAMETERS[attr]
        found = by_conditions.get(name) or rates_by_field.get(name)
        return [p for _, p in found] if found else [getattr(record, attr)]

    if record.chi2_red is not None and (record.chi2_red < 0.5 or record.chi2_red > 2.0):
        record.flags.append(f"χ²ᵣ={record.chi2_red:.2f}")
    if any(p.is_near_bound for attr in ("dw", "r2a", "r2b") for p in values(attr)):
        record.flags.append("At Bound")
    if any(p.source == UncertaintySource.NONE and p.status == ParameterStatus.FITTED for p in values("dw")):
        record.flags.append("No Δω err")
    if any(
        p.value and p.sigma and abs(p.value) > 1e-4 and p.sigma / abs(p.value) > 0.5
        for p in values("dw")
    ):
        record.flags.append("High Δω err")
    return record


@dataclass
class StepReportModel:
    """Step-level report model representing an individual fitting step in a multi-step pipeline."""
    step_name: str
    step_index: int
    status: str
    has_grid: bool
    has_statistics: bool
    global_params: list[tuple[str, ResolvedParameter]]
    derived_kinetics: dict[str, DerivedKineticResult]
    residues: list[ResidueRecord]
    dof_info: Optional[DegreeOfFreedomAccounting]
    resampled: dict[str, dict]
    grid_1d: dict
    grid_2d: Optional[Any] = None
    ledger: dict[str, int] = field(default_factory=dict)
    excluded_residues: Optional[list[str]] = None
    #: As ReportModel.correlations
    correlations: Optional[dict[str, Any]] = None

    def to_dict(self, include_samples: bool = True) -> dict[str, Any]:
        return {
            "step_name": self.step_name,
            "step_index": self.step_index,
            "status": self.status,
            "has_grid": self.has_grid,
            "has_statistics": self.has_statistics,
            "global_params": [
                [name, resolved_param_to_dict(param)]
                for name, param in self.global_params
            ],
            "derived_kinetics": {k: derived_kinetic_to_dict(v) for k, v in self.derived_kinetics.items()},
            "residues": [r.to_dict() for r in self.residues],
            "dof_info": dof_accounting_to_dict(self.dof_info) if self.dof_info else None,
            "resampled": resampled_to_dict(self.resampled, include_samples),
            "grid_1d": grid_1d_to_dict(self.grid_1d),
            "ledger": dict(self.ledger),
            "correlations": self.correlations,
            **({"excluded_residues": list(self.excluded_residues)}
               if self.excluded_residues is not None else {}),
        }

    @classmethod
    def from_dict(
        cls,
        d: dict[str, Any],
        analysis_dir: Optional[Path] = None,
        loaded_samples: Optional[dict[str, dict[str, Any]]] = None,
    ) -> StepReportModel:
        global_params = []
        for item in d.get("global_params", []):
            if isinstance(item, (list, tuple)) and len(item) == 2:
                p = resolved_param_from_dict(item[1])
                if p is not None:
                    global_params.append((str(item[0]), p))
        derived_kinetics = {
            k: derived_kinetic_from_dict(v)
            for k, v in d.get("derived_kinetics", {}).items()
            if v is not None and derived_kinetic_from_dict(v) is not None
        }
        residues = [ResidueRecord.from_dict(r) for r in d.get("residues", [])]
        dof_info = dof_accounting_from_dict(d.get("dof_info"))
        return cls(
            step_name=d.get("step_name", ""),
            step_index=int(d.get("step_index", 0)),
            status=d.get("status", "complete"),
            has_grid=bool(d.get("has_grid", False)),
            has_statistics=bool(d.get("has_statistics", False)),
            global_params=global_params,
            derived_kinetics=derived_kinetics,
            residues=residues,
            dof_info=dof_info,
            resampled=resampled_from_dict(d.get("resampled"), analysis_dir, loaded_samples),
            grid_1d=d.get("grid_1d", {}),
            grid_2d=d.get("grid_2d"),
            ledger=d.get("ledger", {}),
            excluded_residues=d.get("excluded_residues"),
            correlations=d.get("correlations"),
        )


@dataclass
class ReportModel:
    """Unified report data model separating data assembly from rendering."""
    analysis_name: str
    analysis_type: str
    analysis_dir: Path
    results: dict
    provenance: ReportProvenance
    derived_kinetics: dict[str, DerivedKineticResult]
    residues: list[ResidueRecord]
    global_params: list[tuple[str, ResolvedParameter]]
    resampled: dict[str, dict]
    grid_1d: dict
    ledger: dict[str, int]
    is_multi_step: bool = False
    step_order: list[str] = field(default_factory=list)
    steps: list[StepReportModel] = field(default_factory=list)
    grid_2d: Optional[Any] = None
    sequence_summary: Optional[Dict[str, Any]] = None
    excluded_residues: Optional[list[str]] = None
    spectral_density: Optional[Dict[str, Any]] = None
    residue_review: Optional[list[dict[str, Any]]] = None
    #: {"names": [...], "matrix": [[...]]} as ChemEx recorded them from the covariance of the fit,
    #: or None. Those of a fit with several steps are in its steps.
    correlations: Optional[dict[str, Any]] = None

    def to_dict(self, include_samples: bool = True) -> dict[str, Any]:
        """Convert model to plain JSON-serializable types for API and golden tests.

        Without samples, resampling statistics refer to the files the samples are in.
        """
        d = {
            "analysis_name": self.analysis_name,
            "analysis_type": self.analysis_type,
            "model_schema": REPORT_MODEL_SCHEMA_VERSION,
            "analysis_dir": self.analysis_dir.name,
            "results": to_json_serializable(self.results),
            "provenance": provenance_to_dict(self.provenance),
            "derived_kinetics": {k: derived_kinetic_to_dict(v) for k, v in self.derived_kinetics.items()},
            "residues": [r.to_dict() for r in self.residues],
            "global_params": [
                [name, resolved_param_to_dict(param)]
                for name, param in self.global_params
            ],
            "resampled": resampled_to_dict(self.resampled, include_samples),
            "grid_1d": grid_1d_to_dict(self.grid_1d),
            "ledger": dict(self.ledger),
            "correlations": self.correlations,
        }
        if self.excluded_residues is not None:
            d["excluded_residues"] = list(self.excluded_residues)
        if self.sequence_summary is not None:
            d["sequence_summary"] = to_json_serializable(self.sequence_summary)
        if self.spectral_density is not None:
            d["spectral_density"] = to_json_serializable(self.spectral_density)
        if self.residue_review:
            d["residue_review"] = list(self.residue_review)
        if self.is_multi_step:
            d["is_multi_step"] = True
            d["step_order"] = list(self.step_order)
            d["steps"] = [s.to_dict(include_samples) for s in self.steps]
        return d

    @classmethod
    def from_dict(cls, d: dict[str, Any], analysis_dir: Optional[Union[str, Path]] = None) -> ReportModel:
        a_dir = Path(analysis_dir) if analysis_dir else Path(d.get("analysis_dir", "."))
        provenance = provenance_from_dict(d.get("provenance"))
        derived_kinetics = {
            k: derived_kinetic_from_dict(v)
            for k, v in d.get("derived_kinetics", {}).items()
            if v is not None and derived_kinetic_from_dict(v) is not None
        }
        residues = [ResidueRecord.from_dict(r) for r in d.get("residues", [])]
        global_params = []
        for item in d.get("global_params", []):
            if isinstance(item, (list, tuple)) and len(item) == 2:
                p = resolved_param_from_dict(item[1])
                if p is not None:
                    global_params.append((str(item[0]), p))
        loaded_samples: dict[str, dict[str, Any]] = {}
        steps = [StepReportModel.from_dict(s, a_dir, loaded_samples) for s in d.get("steps", [])]
        return cls(
            analysis_name=d.get("analysis_name", ""),
            analysis_type=d.get("analysis_type", "CEST"),
            analysis_dir=a_dir,
            results=d.get("results", {}),
            provenance=provenance,
            derived_kinetics=derived_kinetics,
            residues=residues,
            global_params=global_params,
            resampled=resampled_from_dict(d.get("resampled"), a_dir, loaded_samples),
            grid_1d=d.get("grid_1d", {}),
            ledger=d.get("ledger", {}),
            is_multi_step=bool(d.get("is_multi_step", False)),
            step_order=list(d.get("step_order", [])),
            steps=steps,
            grid_2d=d.get("grid_2d"),
            sequence_summary=d.get("sequence_summary"),
            excluded_residues=d.get("excluded_residues"),
            spectral_density=d.get("spectral_density"),
            residue_review=d.get("residue_review"),
            correlations=d.get("correlations"),
        )


@shared_replicates()
def build_report_model(
    analysis_dir: Union[str, Path],
    analysis_name: str,
    analysis_type: str = "CEST",
    chemex_image_digest: Optional[str] = None,
    fixed_timestamp: Optional[str] = None,
    excluded_residues: Optional[Sequence[str]] = None,
    noe_threshold: Any = NOE_THRESHOLD_UNSET,
    use_cache: bool = True,
    results_data: Optional[Dict[str, Any]] = None,
    run_result: Optional[RunResult] = None,
) -> ReportModel:
    """
    Build the canonical ReportModel from an analysis output directory.
    
    Performs data assembly, uncertainty resolution, derived kinetics propagation,
    residue flag indexing, and pre-render validation. Raises RuntimeError early if
    resampling statistics artifacts exist but 0 parameters resolve to them.

    ``results_data`` is the content of results.json and ``run_result`` the parsed output
    tree, for a caller that has them already.
    """
    a_dir = Path(analysis_dir)
    a_type = analysis_type.upper()

    # Check for prebuilt report_model.json in results bundle
    cached_model_file = a_dir / "results" / "report_model.json"
    if (
        use_cache
        and cached_model_file.is_file()
        and not _bundle_is_outdated(a_dir)
        and (noe_threshold is NOE_THRESHOLD_UNSET or noe_threshold is None)
    ):
        try:
            cached_data = json.loads(cached_model_file.read_text(encoding="utf-8"))
            cached_schema = cached_data.get("model_schema")
            if cached_schema != REPORT_MODEL_SCHEMA_VERSION:
                # Expected after an upgrade: the bundle is rebuilt from results.json,
                # and ingest replaces this file with the current schema.
                logger.info(
                    "Rebuilding report model for %s: cached schema %s, current %s",
                    a_dir.name,
                    cached_schema,
                    REPORT_MODEL_SCHEMA_VERSION,
                )
            else:
                cached_model = ReportModel.from_dict(cached_data, analysis_dir=a_dir)
                if excluded_residues is not None and set(excluded_residues) != set(cached_model.excluded_residues or []):
                    cached_model.excluded_residues = list(excluded_residues)
                    for r in cached_model.residues:
                        is_ex = is_residue_excluded(r.raw_key, excluded_residues, r.res_num)
                        if is_ex and "EXCLUDED" not in r.flags:
                            r.flags.append("EXCLUDED")
                        elif not is_ex and "EXCLUDED" in r.flags:
                            r.flags.remove("EXCLUDED")
                return cached_model
        except Exception as exc:
            logger.warning("Could not deserialize cached report_model.json: %s", exc)

    # 1. Load results.json
    res_file = a_dir / "results.json"
    if results_data is None and res_file.is_file():
        try:
            results_data = correct_saved_covariance(json.loads(res_file.read_text(encoding="utf-8")))
        except Exception as exc:
            logger.warning("Could not read results.json: %s", exc)
    results_data = results_data or {}

    # 2. Load residue mapping from configuration (cpmg_config.json then config.json)
    residue_mapping: Dict[str, str] = {}
    for cfg_name in ["cpmg_config.json", "config.json"]:
        cfg_p = a_dir / cfg_name
        if cfg_p.is_file():
            try:
                c_data = json.loads(cfg_p.read_text(encoding="utf-8"))
                residue_mapping = c_data.get("residue_mapping", {})
                break
            except Exception:
                pass

    # 2b. Load excluded residues if not explicitly passed
    if excluded_residues is None:
        for cfg_name in ["cpmg_config.json", "config.json", "relaxation_config.json"]:
            cfg_p = a_dir / cfg_name
            if cfg_p.is_file():
                try:
                    c_data = json.loads(cfg_p.read_text(encoding="utf-8"))
                    ex_cfg = c_data.get("excluded_residues") or c_data.get("excludedResidues")
                    if ex_cfg:
                        excluded_residues = ex_cfg
                        break
                except Exception:
                    pass
        if excluded_residues is None and results_data:
            excluded_residues = results_data.get("excluded_residues") or results_data.get("excludedResidues")

    # 3. Initialize UncertaintyResolver
    resolver = UncertaintyResolver(a_dir, results_data=results_data, run_result=run_result)

    is_relaxation = a_type in ("R1", "R2", "HETNOE")
    is_sdm = a_type == "SDM"
    sequence_summary: Optional[Dict[str, Any]] = None
    spectral_density: Optional[Dict[str, Any]] = None

    if is_sdm:
        # Spectral density results are already reduced per residue, so there
        # is nothing to resolve out of a ChemEx statistics tree; the payload
        # written by the mapper is carried through intact and the residue
        # records exist so the shared index/summary machinery still works.
        global_params: list[tuple[str, ResolvedParameter]] = []
        derived_kinetics: dict[str, DerivedKineticResult] = {}
        residue_records: list[ResidueRecord] = []

        # Reuse the same exclusion pass the API and CSV use, so a residue the
        # user turned off is greyed out of every output rather than only some.
        # The caller passes the analysis's own hetNOE cutoff, an explicit None
        # to disable it, or nothing at all for the default -- three distinct
        # statements, which resolve_noe_threshold keeps distinct. Filtering a
        # different set here than the results endpoint refits the correlation
        # line and changes tau_m.
        from ..fitting.sdm_runner import apply_exclusions, resolve_noe_threshold

        spectral_density = apply_exclusions(
            results_data, excluded_residues, resolve_noe_threshold(noe_threshold),
        )

        not_in_mod_tpl = dict(value=None, status=ParameterStatus.NOT_IN_MODEL)
        for row in spectral_density.get("residues", []):
            raw_key = str(row.get("assignment", ""))
            if is_residue_excluded(raw_key, excluded_residues, res_num=row.get("res_num")):
                continue
            # J(0) stands in as "the rate" so the shared sequence plot and
            # index table render without special-casing.
            j0 = ResolvedParameter(
                name="J0",
                scope=raw_key,
                value=row.get("j0"),
                err_low=row.get("j0_err", 0.0),
                err_high=row.get("j0_err", 0.0),
                source=UncertaintySource.COVARIANCE,
                status=ParameterStatus.FITTED,
                unit="ns rad⁻¹",
            )
            nim = ResolvedParameter(name="none", scope=raw_key, **not_in_mod_tpl)
            residue_records.append(ResidueRecord(
                raw_key=raw_key,
                display_name=residue_mapping.get(raw_key, raw_key),
                chi2_red=None,
                dw=nim, r1a=nim, r2a=nim, r2b=nim, csa=nim, csb=nim,
                flags=list(row.get("flags") or []),
                experiments=[],
                rate=j0,
                amplitude=nim,
                res_num=row.get("res_num"),
                res_name=row.get("res_name"),
            ))
        residue_records.sort(key=lambda r: natural_sort_key(r.raw_key))

        summary = results_data.get("summary", {})
        sequence_summary = {
            "n_residues": len(residue_records),
            "mean_rate": summary.get("j0_trimmed_mean"),
            "sd_rate": 0.0,
            "median_rate": summary.get("j0_trimmed_mean"),
            "mean_sigma": None,
            "min_rate": None,
            "max_rate": None,
            "mean_chi2_red": None,
            "mean_rmse": None,
            "noise_model": "propagated",
            "uncertainty_method": results_data.get("error_method", "analytic"),
        }
    elif is_relaxation:
        global_params: list[tuple[str, ResolvedParameter]] = []
        derived_kinetics: dict[str, DerivedKineticResult] = {}
        peak_results = results_data.get("peak_results", [])
        residue_records: list[ResidueRecord] = []
        rate_param = "noe" if a_type == "HETNOE" else ("r1" if a_type == "R1" else "r2")

        for p in peak_results:
            raw_key = str(p.get("assignment", f"Peak_{p.get('res_num', '?')}"))
            if is_residue_excluded(raw_key, excluded_residues, res_num=p.get("res_num")):
                continue
            display_name = residue_mapping.get(raw_key, raw_key)
            chi2_red = p.get("redchi")

            rate_res = resolver.resolve(rate_param, raw_key)
            amp_res = resolver.resolve("i0", raw_key)

            if rate_res.value is None and p.get("rate") is not None:
                rate_val = float(p["rate"])
                rate_err = float(p.get("rate_err", 0.0))
                rate_res = ResolvedParameter(
                    name=rate_param.upper(),
                    scope=raw_key,
                    value=rate_val,
                    err_low=rate_err,
                    err_high=rate_err,
                    source=UncertaintySource.COVARIANCE,
                    status=ParameterStatus.FITTED,
                    unit="s⁻¹" if a_type != "HETNOE" else "",
                )
            if amp_res.value is None and p.get("amplitude") is not None:
                amp_val = float(p["amplitude"])
                amp_err = float(p.get("amplitude_err", 0.0))
                amp_res = ResolvedParameter(
                    name="I0",
                    scope=raw_key,
                    value=amp_val,
                    err_low=amp_err,
                    err_high=amp_err,
                    source=UncertaintySource.COVARIANCE,
                    status=ParameterStatus.FITTED,
                    unit="a.u.",
                )

            flags = []
            if chi2_red is not None and (chi2_red < 0.5 or chi2_red > 2.0):
                flags.append(f"χ²ᵣ={chi2_red:.2f}")
            if rate_res.sigma and rate_res.value and abs(rate_res.value) > 1e-4:
                if (rate_res.sigma / abs(rate_res.value)) > 0.4:
                    flags.append("High Rate err")

            decay_data = {
                "times": p.get("times", []),
                "intensities": p.get("intensities", []),
                "intensities_err": p.get("intensities_err", []),
                "fit_times_dense": p.get("fit_times_dense", []),
                "fit_intensities_dense": p.get("fit_intensities_dense", []),
                "fit_intensities_lower_68": p.get("fit_intensities_lower_68", []),
                "fit_intensities_upper_68": p.get("fit_intensities_upper_68", []),
                "fit_intensities_lower_95": p.get("fit_intensities_lower_95", []),
                "fit_intensities_upper_95": p.get("fit_intensities_upper_95", []),
                "residuals": p.get("residuals", []),
            }

            not_in_mod = ResolvedParameter(name="none", scope=raw_key, value=None, status=ParameterStatus.NOT_IN_MODEL)
            record = ResidueRecord(
                raw_key=raw_key,
                display_name=display_name,
                chi2_red=chi2_red,
                dw=not_in_mod,
                r1a=rate_res if a_type == "R1" else not_in_mod,
                r2a=rate_res if a_type == "R2" else not_in_mod,
                r2b=not_in_mod,
                csa=not_in_mod,
                csb=not_in_mod,
                flags=flags,
                experiments=[],
                rate=rate_res,
                amplitude=amp_res,
                decay_curve_data=decay_data,
                res_num=p.get("res_num"),
                res_name=p.get("res_name"),
                rmse=p.get("rmse"),
            )
            residue_records.append(record)

        residue_records.sort(key=lambda r: natural_sort_key(r.raw_key))

        rates = [r.rate.value for r in residue_records if r.rate and r.rate.value is not None]
        errors = [r.rate.sigma for r in residue_records if r.rate and r.rate.sigma is not None]
        chi2s = [r.chi2_red for r in residue_records if r.chi2_red is not None]
        rmses = [r.rmse for r in residue_records if r.rmse is not None]

        sequence_summary = {
            "n_residues": len(residue_records),
            "mean_rate": float(np.mean(rates)) if rates else None,
            "sd_rate": float(np.std(rates, ddof=1)) if len(rates) > 1 else 0.0,
            "median_rate": float(np.median(rates)) if rates else None,
            "mean_sigma": float(np.mean(errors)) if errors else None,
            "min_rate": float(np.min(rates)) if rates else None,
            "max_rate": float(np.max(rates)) if rates else None,
            "mean_chi2_red": float(np.mean(chi2s)) if chi2s else None,
            "mean_rmse": float(np.mean(rmses)) if rmses else None,
            "noise_model": results_data.get("noise_model", "lineshape"),
            "uncertainty_method": results_data.get("uncertainty_method", "covariance"),
        }
    else:
        # 4., 5. Global parameters and derived kinetics (Phase 7)
        global_params, derived_kinetics = resolve_kinetics(resolver)

        # 6. Index and classify all residues and flags (Phase 5c)
        raw_residues = results_data.get("residues", {})
        if not raw_residues and resolver.primary_step and resolver.primary_step.residues:
            raw_residues = {r_k: {"parameters": {}} for r_k in resolver.primary_step.residues.keys()}

        residue_records = [
            _build_residue_record(resolver, raw_key, raw_residues[raw_key], residue_mapping)
            for raw_key in sorted(raw_residues, key=natural_sort_key)
            if not is_residue_excluded(raw_key, excluded_residues)
        ]

    # 7. Finalize ledger and enforce loud failure guard
    ledger_summary = resolver.get_ledger_summary()
    has_stats_runs = len(resolver.resampled_cache) > 0

    if has_stats_runs and len(residue_records) > 0 and ledger_summary.get(UncertaintySource.RESAMPLED.value, 0) == 0:
        raise RuntimeError(
            "Resampling statistics artifacts were found on disk, but zero parameters "
            "resolved to them. Failing loud to prevent silent degradation."
        )

    # 8. Extract provenance record with finalized ledger
    provenance: ReportProvenance = extract_report_provenance(
        a_dir,
        analysis_name=analysis_name,
        analysis_type=a_type,
        chemex_image_digest=chemex_image_digest,
        results_json=results_data,
        fixed_timestamp=fixed_timestamp,
        uncertainty_ledger_summary=ledger_summary,
        has_statistics_runs=has_stats_runs,
    )

    # Update provenance uncertainty_sources_used explicitly
    uncertainty_sources_used: list[str] = []
    if ledger_summary.get("GRID", 0) > 0:
        uncertainty_sources_used.append("GRID")
    if ledger_summary.get("RESAMPLED", 0) > 0:
        uncertainty_sources_used.append("RESAMPLED")
    if ledger_summary.get("COVARIANCE", 0) > 0:
        uncertainty_sources_used.append("COVARIANCE")
    if not uncertainty_sources_used:
        uncertainty_sources_used.append("COVARIANCE")
    provenance.uncertainty_sources_used = uncertainty_sources_used

    # 9. Multi-step pipeline processing (§3 WeasyPrint design spec)
    is_multi_step = bool(resolver.run_result and resolver.run_result.is_multi_step)
    step_order = list(resolver.run_result.step_order) if (resolver.run_result and is_multi_step) else []
    step_models: list[StepReportModel] = []

    if is_multi_step and step_order:
        for s_idx, sname in enumerate(step_order):
            s_res = resolver.run_result.steps.get(sname)
            s_resolver = UncertaintyResolver(
                a_dir, step_name=sname, results_data=results_data, run_result=resolver.run_result
            )

            s_globals, s_derived = resolve_kinetics(s_resolver)

            # Step residues
            s_raw_residues: dict[str, Any] = {}
            if s_res and s_res.residues:
                for r_k, s_rmodel in s_res.residues.items():
                    s_raw_residues[r_k] = {
                        "parameters": {
                            "chi2_red": s_rmodel.chi2_red,
                        },
                        "chi2_red": s_rmodel.chi2_red,
                        "experiments": s_rmodel.experiments,
                    }
            elif results_data.get("residues"):
                s_raw_residues = results_data["residues"]

            s_residue_records = [
                _build_residue_record(s_resolver, raw_key, s_raw_residues[raw_key], residue_mapping, sname)
                for raw_key in sorted(s_raw_residues, key=natural_sort_key)
                if not is_residue_excluded(raw_key, excluded_residues)
            ]

            # Degree of freedom accounting for step
            s_dof = None
            if s_res and getattr(s_res, "dof_info", None):
                s_dof = s_res.dof_info
            elif s_res and getattr(s_res, "statistics", None):
                st = s_res.statistics
                nd = st.ndata or 0
                nv = st.nvarys or 0
                s_dof = DegreeOfFreedomAccounting(
                    n_data_global=nd,
                    n_global_params=0,
                    n_local_params_total=0,
                    n_varys_global=nv,
                    dof_global=max(0, nd - nv),
                    chi2_global=st.chisqr or 0.0,
                    chi2_red_global=st.redchi or 0.0,
                    residue_dofs={},
                    reconciliation_note=f"Step {sname} goodness of fit",
                )

            s_ledger = s_resolver.get_ledger_summary()

            step_models.append(
                StepReportModel(
                    step_name=sname,
                    step_index=s_idx + 1,
                    status=s_res.status if s_res else "complete",
                    has_grid=s_res.has_grid if s_res else False,
                    has_statistics=s_res.has_statistics if s_res else False,
                    global_params=s_globals,
                    derived_kinetics=s_derived,
                    residues=s_residue_records,
                    dof_info=s_dof,
                    resampled=s_resolver.resampled_cache,
                    grid_1d=s_resolver.grid_1d_cache,
                    grid_2d=s_resolver.grid_2d_cache,
                    ledger=s_ledger,
                    excluded_residues=list(excluded_residues) if excluded_residues else None,
                    correlations=s_resolver.recorded_correlations,
                )
            )

    return ReportModel(
        analysis_name=analysis_name,
        analysis_type=a_type,
        analysis_dir=a_dir,
        results=results_data,
        provenance=provenance,
        derived_kinetics=derived_kinetics,
        residues=residue_records,
        global_params=global_params,
        resampled=resolver.resampled_cache,
        grid_1d=resolver.grid_1d_cache,
        ledger=ledger_summary,
        is_multi_step=is_multi_step,
        step_order=step_order,
        steps=step_models,
        grid_2d=resolver.grid_2d_cache,
        sequence_summary=sequence_summary,
        excluded_residues=list(excluded_residues) if excluded_residues else None,
        spectral_density=spectral_density,
        residue_review=load_residue_review(a_dir),
        correlations=None if is_multi_step else resolver.recorded_correlations,
    )
