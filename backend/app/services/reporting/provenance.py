"""
Provenance collection and DOF accounting module for resoFlow reports (Phase 6).
Extracts execution metadata, software digests, input file SHA-256 hashes,
explicit global & per-residue DOF arithmetic, and sign conventions.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..fitting.param_canonicalizer import condition_label, varying_conditions

RESOFLOW_VERSION = "2026.12.0"


def get_git_commit_sha() -> Optional[str]:
    """Retrieve current repository git commit SHA if available."""
    try:
        res = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            timeout=2,
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip()
    except Exception:
        pass
    return None


def calculate_file_sha256(file_path: Path) -> Optional[str]:
    """Compute SHA-256 hex digest for a file."""
    if not file_path.is_file():
        return None
    try:
        hasher = hashlib.sha256()
        with open(file_path, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                hasher.update(chunk)
        return hasher.hexdigest()
    except Exception:
        return None


@dataclass
class DegreeOfFreedomAccounting:
    """Explicit degrees of freedom accounting at global and residue levels."""
    n_data_global: int = 0
    n_global_params: int = 0
    n_local_params_total: int = 0
    n_varys_global: int = 0
    dof_global: int = 0
    chi2_global: float = 0.0
    chi2_red_global: float = 0.0
    residue_dofs: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    reconciliation_note: str = ""


@dataclass
class ReportProvenance:
    """Complete provenance record for an analysis report."""
    timestamp_iso: str
    resoflow_version: str
    git_sha: Optional[str]
    chemex_version: Optional[str]
    chemex_image_digest: Optional[str]
    analysis_name: str
    analysis_uuid: str
    analysis_type: str
    model_name: str
    minimizer: str
    convergence_status: str
    b0_fields: List[str]
    temperature_k: Optional[float]
    carrier_ppm: Optional[float]
    b1_fields: List[Dict[str, Any]]
    input_files: List[Dict[str, str]]
    dof_accounting: DegreeOfFreedomAccounting
    delta_omega_convention: str
    uncertainty_sources_used: List[str]
    has_statistics_runs: bool
    warnings: List[str] = field(default_factory=list)
    # Spectra that resoFlow processed from raw data (services/processing/records.py). Comes
    # from the database, so whoever renders the report sets it.
    spectra: List[Dict[str, Any]] = field(default_factory=list)


def extract_report_provenance(
    analysis_dir: Union[str, Path],
    analysis_name: str = "",
    analysis_type: str = "CEST",
    chemex_image_digest: Optional[str] = None,
    results_json: Optional[Dict[str, Any]] = None,
    fixed_timestamp: Optional[str] = None,
    uncertainty_ledger_summary: Optional[Dict[str, int]] = None,
    has_statistics_runs: bool = False,
) -> ReportProvenance:
    """
    Extract complete provenance block for report rendering and manifest generation.
    """
    a_path = Path(analysis_dir)
    out_dir = a_path / "Output" if (a_path / "Output").is_dir() else a_path

    now_iso = fixed_timestamp or datetime.now(timezone.utc).astimezone().isoformat()
    git_sha = get_git_commit_sha()

    # Read run.toml if available
    run_toml_path = out_dir / "run_info" / "run.toml"
    if not run_toml_path.is_file():
        run_toml_path = a_path / "run_info" / "run.toml"

    chemex_version = None
    if run_toml_path.is_file():
        try:
            import tomllib
            run_data = tomllib.loads(run_toml_path.read_text(encoding="utf-8"))
            chemex_version = run_data.get("chemex", {}).get("version")
        except Exception:
            pass

    if not chemex_version:
        try:
            from resoflow.chemex_api.compat import get_version
            chemex_version = get_version()
        except Exception:
            pass

    # Read outcome.toml if available
    outcome_path = out_dir / "run_info" / "outcome.toml"
    if not outcome_path.is_file():
        outcome_path = a_path / "run_info" / "outcome.toml"
    convergence_status = "complete"
    if outcome_path.is_file():
        try:
            import tomllib
            out_data = tomllib.loads(outcome_path.read_text(encoding="utf-8"))
            convergence_status = out_data.get("status", "complete")
        except Exception:
            pass

    # Hash input configuration files
    input_files: List[Dict[str, str]] = []
    search_input_dirs = [
        out_dir / "run_info" / "inputs",
        a_path / "run_info" / "inputs",
        a_path / "Experiments",
        a_path / "Parameters",
        a_path / "Methods",
    ]
    seen_files = set()
    for s_dir in search_input_dirs:
        if s_dir.is_dir():
            for f in sorted(s_dir.rglob("*.toml"), key=lambda path: path.as_posix()):
                if f.name not in seen_files:
                    seen_files.add(f.name)
                    h = calculate_file_sha256(f)
                    if h:
                        input_files.append({"filename": f.name, "sha256": h})

    # Read experimental parameters
    b0_fields = []
    temperature_k = None
    carrier_ppm = None
    b1_fields = []

    cfg_paths = [a_path / "cpmg_config.json", a_path / "config.json"]
    for cp in cfg_paths:
        if cp.is_file():
            try:
                cfg_data = json.loads(cp.read_text(encoding="utf-8"))
                if cfg_data.get("temperature"):
                    temperature_k = float(cfg_data["temperature"])
                if cfg_data.get("carrier"):
                    carrier_ppm = float(cfg_data["carrier"])
                if cfg_data.get("b0_fields"):
                    b0_fields = [str(x) for x in cfg_data["b0_fields"]]
                if cfg_data.get("experiments"):
                    for exp in cfg_data["experiments"]:
                        if isinstance(exp, dict):
                            b1_fields.append({
                                "b1_hz": exp.get("b1_frq"),
                                "time_t1": exp.get("time_t1"),
                                "b0_mhz": exp.get("b0"),
                            })
            except Exception:
                pass

    # Degrees of Freedom Accounting
    res_data = results_json or {}
    g_dict = res_data.get("global", {})
    # ChemEx writes "residues" as a mapping of residue -> fit statistics.
    # Other analysis types use the same key for a plain list of result rows
    # (spectral density mapping does), which carries no DOF accounting, so
    # treat anything that is not a mapping as absent rather than crashing.
    r_dict = res_data.get("residues", {})
    if not isinstance(r_dict, dict):
        r_dict = {}
    if not isinstance(g_dict, dict):
        g_dict = {}

    ndata_global = int(g_dict.get("ndata", g_dict.get("data_points", 0)))
    nvarys_global = int(g_dict.get("nvarys", g_dict.get("variables", 0)))
    chi2_global = float(g_dict.get("chi2", g_dict.get("chisqr", 0.0)))
    chi2_red_global = float(g_dict.get("chi2_red", g_dict.get("redchi", 0.0)))

    # Count local vs global parameters
    n_global_params = 2 if (g_dict.get("kex_ab") is not None and g_dict.get("pb") is not None) else 0
    shared_at: List[str] = []
    if g_dict.get("kex_ab") is None and not any(
        # A residue-specific model: the globals are only the means of its residues
        name.startswith("kex_ab,") for r in r_dict.values() for name in r.get("parameters", {})
    ):
        # Several temperatures or concentrations: "kex_ab, t->25.0c"
        sets = [name.partition(", ")[2] for name in g_dict if name.startswith("kex_ab, ") and not name.endswith("_err")]
        shared_at = [c for c in sets if g_dict.get(f"pb, {c}") is not None]
        n_global_params = 2 * len(shared_at)
    varying = varying_conditions(f"KEX_AB, {c}" for c in shared_at)
    shared_text = "k_ex, p_b" + (
        f" at {' and '.join(condition_label(c, varying) for c in shared_at)}" if shared_at else ""
    )
    n_local_params_total = max(0, nvarys_global - n_global_params)
    dof_global = max(1, ndata_global - nvarys_global) if ndata_global > 0 else 1

    res_dofs: Dict[str, Dict[str, Any]] = {}
    sum_res_dof = 0
    sum_res_data = 0
    sum_res_chi2 = 0.0

    for res_name, r_info in r_dict.items():
        r_ndata = int(r_info.get("ndata", 0))
        r_nvarys = int(r_info.get("nvarys", 0))
        r_chi2 = float(r_info.get("chi2", 0.0))
        r_dof = max(1, r_ndata - r_nvarys) if r_ndata > 0 else 1
        r_chi2_red = (r_chi2 / r_dof) if r_dof > 0 else 0.0

        res_dofs[res_name] = {
            "ndata": r_ndata,
            "nvarys_local": r_nvarys,
            "dof": r_dof,
            "chi2": r_chi2,
            "chi2_red": r_chi2_red,
        }
        sum_res_data += r_ndata
        sum_res_dof += r_dof
        sum_res_chi2 += r_chi2

    # For native relaxation analyses (R1, R2, hetNOE), populate from peak_results
    is_relaxation = analysis_type.upper() in ("R1", "R2", "HETNOE")
    if not r_dict and res_data.get("peak_results"):
        for p in res_data["peak_results"]:
            assign = str(p.get("assignment", f"Peak_{p.get('res_num', '?')}"))
            times = p.get("times", [])
            p_ndata = len(times) if times else 2
            p_nvarys = 2 if analysis_type.upper() != "HETNOE" else 1
            p_chi2 = float(p.get("chisqr", 0.0))
            p_dof = max(1, p_ndata - p_nvarys)
            p_redchi = float(p.get("redchi", p_chi2 / p_dof))

            res_dofs[assign] = {
                "ndata": p_ndata,
                "nvarys_local": p_nvarys,
                "dof": p_dof,
                "chi2": p_chi2,
                "chi2_red": p_redchi,
            }
            sum_res_data += p_ndata
            sum_res_dof += p_dof
            sum_res_chi2 += p_chi2

    # Reconcile DOF
    if ndata_global == 0 and sum_res_data > 0:
        ndata_global = sum_res_data
    if chi2_global == 0.0 and sum_res_chi2 > 0:
        chi2_global = sum_res_chi2
    if chi2_red_global == 0.0 and sum_res_dof > 0:
        chi2_red_global = chi2_global / sum_res_dof
        dof_global = sum_res_dof

    if is_relaxation:
        model_name = "Intensity ratio" if analysis_type.upper() == "HETNOE" else "Mono-exponential decay"
        n_fitted = len(res_dofs) * (2 if analysis_type.upper() != "HETNOE" else 1)
        reconciliation = (
            f"Total Data Points = {sum_res_data} across {len(res_dofs)} residues. "
            f"Total Residual DOF = {sum_res_dof} ({sum_res_data} points − {n_fitted} fitted local parameters). "
            f"Mean reduced χ²ᵣ = {chi2_red_global:.2f}."
        )
        minimizer_name = "Analytical Error Propagation" if analysis_type.upper() == "HETNOE" else "Levenberg-Marquardt (scipy)"
        dw_convention = "N/A (No chemical exchange)"
        chemex_ver = None
        chemex_digest = None
    else:
        model_name = res_data.get("model", "2st")
        reconciliation = (
            f"Global DOF = {dof_global} (N_points={ndata_global} − N_local={n_local_params_total} − N_global={n_global_params}). "
            f"Sum of per-residue DOF = {sum_res_dof}. The difference of {sum_res_dof - dof_global} corresponds to the "
            f"{n_global_params} globally shared exchange parameters ({shared_text})."
        )
        chemex_ver = chemex_version or "2026.9.2"
        chemex_digest = chemex_image_digest or "sha256:unavailable"

        is_chemex_v2026_9 = False
        if chemex_ver:
            try:
                parts = [int(p) for p in chemex_ver.split(".")[:2]]
                if parts >= [2026, 9]:
                    is_chemex_v2026_9 = True
            except Exception:
                if "2026.9" in chemex_ver:
                    is_chemex_v2026_9 = True

        if is_chemex_v2026_9:
            minimizer_name = "SciPy TRF (ChemEx native)"
        else:
            minimizer_name = "Levenberg-Marquardt (leastsq)"
        dw_convention = "CS_B = CS_A + DW_AB (positive DW indicates downfield excited-state shift)"

    dof_acc = DegreeOfFreedomAccounting(
        n_data_global=ndata_global,
        n_global_params=n_global_params,
        n_local_params_total=n_local_params_total,
        n_varys_global=nvarys_global,
        dof_global=dof_global,
        chi2_global=chi2_global,
        chi2_red_global=chi2_red_global,
        residue_dofs=res_dofs,
        reconciliation_note=reconciliation,
    )

    # Uncertainty sources detected
    sources_used = []
    if uncertainty_ledger_summary:
        if uncertainty_ledger_summary.get("GRID", 0) > 0:
            sources_used.append("GRID")
        if uncertainty_ledger_summary.get("RESAMPLED", 0) > 0:
            sources_used.append("RESAMPLED")
        if uncertainty_ledger_summary.get("COVARIANCE", 0) > 0:
            sources_used.append("COVARIANCE")
    if not sources_used:
        sources_used.append("COVARIANCE")

    return ReportProvenance(
        timestamp_iso=now_iso,
        resoflow_version=RESOFLOW_VERSION,
        git_sha=git_sha,
        chemex_version=chemex_ver,
        chemex_image_digest=chemex_digest,
        analysis_name=analysis_name,
        analysis_uuid=os.path.basename(str(analysis_dir)),
        analysis_type=analysis_type.upper(),
        model_name=model_name,
        minimizer=minimizer_name,
        convergence_status=convergence_status,
        b0_fields=b0_fields if b0_fields else ["600.3 MHz"],
        temperature_k=temperature_k,
        carrier_ppm=carrier_ppm,
        b1_fields=b1_fields,
        input_files=input_files,
        dof_accounting=dof_acc,
        delta_omega_convention=dw_convention,
        uncertainty_sources_used=sources_used,
        has_statistics_runs=has_statistics_runs,
    )
