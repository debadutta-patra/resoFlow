# backend/app/services/reporting/figures.py
"""
Matplotlib figure generation for resoFlow reports per WeasyPrint design spec §4.
Each plotting routine provides:
1. An atomic _draw_*(ax, ...) helper shared with page builders.
2. A standalone figure wrapper returning an SVG string (or base64 PNG URI for dense artists).
"""

from __future__ import annotations

import base64
import io
import re
from typing import Any, Dict, List, Optional, Tuple, Union

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.gridspec import GridSpec
import numpy as np

from .plot_styles import OKABE_ITO, get_current_palette, apply_report_style
from ..fitting.param_canonicalizer import condition_label, varying_conditions
from ..fitting.statistics_engine import clean_param_name

# Configure matplotlib to convert text glyphs to vector path outlines in SVG
plt.rcParams["svg.fonttype"] = "path"


def format_param_label(p_raw: Any) -> str:
    """Format ChemEx parameter key into clean publication-ready label."""
    s = str(p_raw).strip().strip("[]\"'")
    parts = [x.strip() for x in s.split(",")]
    base = parts[0].upper()
    nuc = ""
    b0 = ""
    for part in parts[1:]:
        if "NUC->" in part:
            nuc = part.replace("NUC->", "").strip()
        elif "B0->" in part:
            b0 = part.replace("B0->", "").strip()

    if base in ("KEX_AB", "KEX"):
        return "k_ex (s⁻¹)"
    elif base in ("PB", "P_B"):
        return "p_b (%)"
    elif base in ("PA", "P_A"):
        return "p_a (%)"
    elif base in ("DW_AB", "DW"):
        return f"Δω ({nuc})" if nuc else "Δω (ppm)"
    elif base in ("CS_A", "CSA"):
        return f"CS_A ({nuc})" if nuc else "CS_A (ppm)"
    elif base in ("CS_B", "CSB"):
        return f"CS_B ({nuc})" if nuc else "CS_B (ppm)"
    elif base in ("R1_A", "R1A"):
        return f"R₁A ({nuc})" if nuc else "R₁A (s⁻¹)"
    elif base in ("R2_A", "R2A"):
        return f"R₂A ({nuc})" if nuc else "R₂A (s⁻¹)"
    elif base in ("R2_B", "R2B"):
        return f"R₂B ({nuc})" if nuc else "R₂B (s⁻¹)"
    elif base in ("R2", "RATE") and ("R2" in s.upper() or base == "R2"):
        return f"R₂ ({nuc})" if nuc else "R₂ (s⁻¹)"
    elif base in ("R1", "RATE") and ("R1" in s.upper() or base == "R1"):
        return f"R₁ ({nuc})" if nuc else "R₁ (s⁻¹)"
    elif base in ("NOE", "RATE") and ("NOE" in s.upper() or base == "NOE"):
        return f"hetNOE ({nuc})" if nuc else "hetNOE"
    elif base in ("I0", "AMPLITUDE"):
        return f"I₀ ({nuc})" if nuc else "I₀ (amplitude)"
    elif base.lower() == "lnprob":
        return "ln(Posterior)"
    return s


def format_param_labels(names: List[Any]) -> List[str]:
    """Labels of the parameters of one fit, with the conditions in which they differ."""
    names = [str(name) for name in names]
    varying = varying_conditions(names)
    return [
        ", ".join(filter(None, (format_param_label(name), condition_label(name, varying)))) for name in names
    ]


def _values_of(rec: Any, attr: str) -> List[Tuple[str, Any]]:
    """The values of a residue record or of a plain dict, each with its conditions."""
    if hasattr(rec, "values_of"):
        return rec.values_of(attr)
    value = rec.get(attr) if isinstance(rec, dict) else getattr(rec, attr, None)
    return [("", value)] if value is not None else []


def dw_status_text(rec: Any) -> str:
    """Status of Δω for a figure title, e.g. "FITTED"; several if it differs between conditions."""
    statuses = [getattr(p, "status", None) for _, p in _values_of(rec, "dw")]
    return ", ".join(dict.fromkeys(str(getattr(st, "value", st)) for st in statuses if st is not None))


def _state_shifts(rec: Any, attr: str) -> List[Tuple[str, float]]:
    """The shift of a state, or one per set of conditions if they differ."""
    shifts = []
    for label, param in _values_of(rec, attr):
        try:
            shifts.append((label, float(param.value)))
        except (AttributeError, TypeError, ValueError):
            continue
    return shifts if len({value for _, value in shifts}) > 1 else [("", value) for _, value in shifts[:1]]


def _svg(fig: plt.Figure) -> str:
    """Render a figure to an SVG string, stripping XML header/DOCTYPE and closing the figure."""
    buf = io.StringIO()
    fig.savefig(buf, format="svg", bbox_inches="tight")
    plt.close(fig)
    s = buf.getvalue()
    idx = s.find("<svg")
    return s[idx:] if idx != -1 else s


def _png_base64(fig: plt.Figure, dpi: int = 300) -> str:
    """Render a figure to a base64-encoded PNG data URI and close the figure."""
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, bbox_inches="tight")
    plt.close(fig)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


# ==============================================================================
# Atomic Drawing Helpers (_draw_*)
# Shared between existing page builders and standalone SVG/PNG figure functions
# ==============================================================================

def _draw_relaxation_decay_curve(
    ax: plt.Axes,
    rec: Any,
    analysis_type: str = "R2",
    compact: bool = False,
    palette: Optional[List[str]] = None,
):
    """Render exponential decay curve (times vs intensities) with fit line and uncertainty band."""
    active_palette = palette or get_current_palette()
    color = active_palette[0]
    decay_data = getattr(rec, "decay_curve_data", None) or (rec.get("decay_curve_data", {}) if isinstance(rec, dict) else {})

    times = np.array(decay_data.get("times", []), dtype=float)
    intensities = np.array(decay_data.get("intensities", []), dtype=float)
    y_errs = np.array(decay_data.get("intensities_err", []), dtype=float) if decay_data.get("intensities_err") else None

    # Observed data points
    if len(times) > 0 and len(intensities) > 0:
        ax.errorbar(
            times, intensities, yerr=y_errs,
            fmt="o", color=color, markersize=3.5 if compact else 4.5,
            alpha=0.85, capsize=2.0, label="Observed", zorder=3
        )

    # Dense model fit curve
    fit_t = np.array(decay_data.get("fit_times_dense", []), dtype=float)
    fit_i = np.array(decay_data.get("fit_intensities_dense", []), dtype=float)
    if len(fit_t) > 0 and len(fit_i) > 0:
        ax.plot(fit_t, fit_i, "-", color="#1F2937", linewidth=1.4 if compact else 1.8, label="Fit Curve", zorder=2)

    # 95% Confidence envelope
    fit_low_95 = decay_data.get("fit_intensities_lower_95")
    fit_high_95 = decay_data.get("fit_intensities_upper_95")
    if fit_low_95 and fit_high_95 and len(fit_low_95) == len(fit_t):
        ax.fill_between(fit_t, fit_low_95, fit_high_95, color=color, alpha=0.15, label="95% CI", zorder=1)

    display_name = getattr(rec, "display_name", None) or (rec.get("display_name", "") if isinstance(rec, dict) else "")
    rate_obj = getattr(rec, "rate", None) or (rec.get("rate") if isinstance(rec, dict) else None)
    badge = ""
    if rate_obj and getattr(rate_obj, "value", None) is not None:
        val = rate_obj.value
        sig = getattr(rate_obj, "sigma", None)
        err_str = f" ± {sig:.2f}" if sig is not None else ""
        unit_str = f" {rate_obj.unit}" if getattr(rate_obj, "unit", None) else ""
        sym = "R₂" if analysis_type == "R2" else ("R₁" if analysis_type == "R1" else "NOE")
        badge = f" ({sym} = {val:.2f}{err_str}{unit_str})"

    ax.set_title(f"Residue: {display_name}{badge}", fontsize=9.0 if compact else 11.0, fontweight="bold")
    ax.set_xlabel("Delay Time (s)" if analysis_type != "HETNOE" else "Plane", fontsize=8.0 if compact else 9.0)
    ax.set_ylabel("Intensity", fontsize=8.0 if compact else 9.0)
    ax.grid(True, linestyle=":", alpha=0.5)


def _get_experiments(rec: Any) -> list:
    if isinstance(rec, dict):
        return rec.get("experiments", [])
    return getattr(rec, "experiments", []) or []


def _is_cpmg_experiment(exp: Any) -> bool:
    if not isinstance(exp, dict):
        return False
    if exp.get("experiment_type"):
        return str(exp["experiment_type"]).lower() == "cpmg"
    lbl = str(exp.get("exp_name") or exp.get("b1_label") or "").lower()
    if "cpmg" in lbl:
        return True
    if "cest" in lbl:
        return False
    y = exp.get("exp_points", {}).get("y") or []
    if y and any(float(v) > 1.5 for v in y if v is not None):
        return True
    x = exp.get("exp_points", {}).get("x") or []
    if x and any(float(v) >= 200 for v in x if v is not None):
        return True
    return False


def _with_experiments(rec: Any, exps: list) -> Any:
    if isinstance(rec, dict):
        return {**rec, "experiments": exps}
    if hasattr(rec, "model_copy"):
        return rec.model_copy(update={"experiments": exps})
    import copy
    obj = copy.copy(rec)
    obj.experiments = exps
    return obj


def _draw_dispersion_curve(
    ax: plt.Axes,
    rec: Any,
    analysis_type: str = "CEST",
    show_anchors: bool = True,
    compact: bool = False,
    palette: Optional[List[str]] = None,
):
    """Render CEST or CPMG profile curves with deduplicated legends and non-colliding A/B markers."""
    if (analysis_type or "").upper() in ("R1", "R2", "HETNOE"):
        _draw_relaxation_decay_curve(ax, rec, analysis_type=(analysis_type or "R2").upper(), compact=compact, palette=palette)
        return

    experiments = _get_experiments(rec)
    active_palette = palette or get_current_palette()
    handles = []
    labels = []
    is_cpmg = (analysis_type or "").upper() == "CPMG"

    for i, exp in enumerate(experiments):
        color = active_palette[i % len(active_palette)]
        b1_lbl = exp.get("b1_label", f"Field {i + 1}")
        ep = exp.get("exp_points", {})
        fc = exp.get("fit_curve", {})

        # Data points
        if ep.get("x") and ep.get("y"):
            x_pts = np.array(ep["x"], dtype=float)
            y_pts = np.array(ep["y"], dtype=float)
            y_err = np.array(ep.get("y_err"), dtype=float) if ep.get("y_err") else None

            if is_cpmg:
                s_idx = np.argsort(x_pts)
                x_pts = x_pts[s_idx]
                y_pts = y_pts[s_idx]
                if y_err is not None:
                    y_err = y_err[s_idx]

            h_data = ax.errorbar(
                x_pts, y_pts, yerr=y_err,
                fmt="o", color=color, markersize=3.5 if compact else 4.5,
                alpha=0.8, capsize=1.5, label=f"{b1_lbl} (Data)", zorder=3
            )
            handles.append(h_data)
            labels.append(f"{b1_lbl}")

        # Fit curve
        if fc.get("x") and fc.get("y"):
            fc_x = np.array(fc["x"], dtype=float)
            fc_y = np.array(fc["y"], dtype=float)
            if is_cpmg:
                s_idx = np.argsort(fc_x)
                fc_x = fc_x[s_idx]
                fc_y = fc_y[s_idx]
            h_fit, = ax.plot(fc_x, fc_y, "-", color=color, linewidth=1.5, label=f"{b1_lbl} (Fit)", zorder=2)

    # De-duplicate legend entries (Phase 3b)
    unique_handles_labels = {}
    for h, l in zip(handles, labels):
        if l not in unique_handles_labels:
            unique_handles_labels[l] = h

    if unique_handles_labels:
        ax.legend(
            list(unique_handles_labels.values()), list(unique_handles_labels.keys()),
            loc="lower left" if not is_cpmg else "upper right",
            fontsize=7.5 if compact else 8.5, frameon=True, facecolor="white", edgecolor="#E5E7EB"
        )

    # Axis labeling and limits
    dw_status = dw_status_text(rec)
    disp_name = rec.get("display_name") if isinstance(rec, dict) else getattr(rec, "display_name", "")

    title_str = f"Residue: {disp_name}"
    if dw_status:
        title_str += f" ({dw_status})"
    ax.set_title(title_str, fontsize=9.5 if compact else 11.5, fontweight="bold")

    if not is_cpmg:
        ax.set_xlabel("Offset (ppm)", fontsize=8.5 if compact else 9.5)
        ax.set_ylabel("I / I₀", fontsize=8.5 if compact else 9.5)
        ax.xaxis.set_inverted(True)
    else:
        ax.set_xlabel(r"$\nu_{\mathrm{CPMG}}$ (Hz)", fontsize=8.5 if compact else 9.5)
        ax.set_ylabel(r"$R_{2,\mathrm{eff}}$ ($\mathrm{s}^{-1}$)", fontsize=8.5 if compact else 9.5)
        ax.xaxis.set_inverted(False)

    # Non-colliding A and B State Markers in Blended Coordinates (Phase 3a)
    if show_anchors and not is_cpmg:
        for state, attr, other, line_color, text_color in (
            ("A", "csa", "csb", "#6B7280", "#4B5563"),
            ("B", "csb", "csa", "#DC2626", "#DC2626"),
        ):
            others = [shift for _, shift in _state_shifts(rec, other)]
            for row, (label, shift) in enumerate(_state_shifts(rec, attr)):
                # A long name stands on the side away from the other state; ppm grow to the left
                outside = bool(label and others and shift > others[0])
                ax.axvline(shift, color=line_color, linestyle="--", linewidth=0.8, alpha=0.6, zorder=1)
                # Names of close shifts stand below each other
                ax.text(
                    shift, 0.96 - 0.08 * row, f"{state} {label} " if outside else f" {state} {label}".rstrip(),
                    transform=ax.get_xaxis_transform(),
                    color=text_color, fontsize=8.5 if not label else 7.0, fontweight="bold",
                    va="top", ha="right" if outside else "left", clip_on=True,
                    bbox={"facecolor": "white", "edgecolor": "none", "alpha": 0.85, "pad": 0.8} if label else None,
                    zorder=6 if label else 3,
                )


def _draw_relaxation_residuals_strip(
    ax: plt.Axes,
    rec: Any,
    palette: Optional[List[str]] = None,
):
    """Render relaxation normalized or absolute residuals strip."""
    active_palette = palette or get_current_palette()
    color = active_palette[0]
    decay_data = getattr(rec, "decay_curve_data", None) or (rec.get("decay_curve_data", {}) if isinstance(rec, dict) else {})

    times = np.array(decay_data.get("times", []), dtype=float)
    residuals = np.array(decay_data.get("residuals", []), dtype=float)
    y_errs = np.array(decay_data.get("intensities_err", []), dtype=float) if decay_data.get("intensities_err") else None

    if len(times) > 0 and len(residuals) > 0:
        if y_errs is not None and len(y_errs) == len(residuals) and np.all(y_errs > 0):
            norm_res = residuals / y_errs
            y_label = "Res. (σ)"
            has_norm = True
        else:
            norm_res = residuals
            y_label = "Residual"
            has_norm = False

        ax.axhline(0, color="#9CA3AF", linestyle="--", linewidth=1.0, zorder=1)
        ax.errorbar(
            times, norm_res, yerr=1.0 if has_norm else None,
            fmt="o", color=color, markersize=3.5, capsize=2.0, alpha=0.9, zorder=3
        )
        max_val = max(3.0, float(np.max(np.abs(norm_res))) * 1.25) if len(norm_res) > 0 else 3.0
        ax.set_ylim(-max_val, max_val)
        ax.set_ylabel(y_label, fontsize=8.0)
        ax.set_xlabel("Delay Time (s)", fontsize=8.0)
        ax.grid(True, linestyle=":", alpha=0.5)


def _draw_residuals_strip(
    ax: plt.Axes,
    rec: Any,
    analysis_type: str = "CEST",
    palette: Optional[List[str]] = None,
):
    """Render normalized residuals (y - fit) / sigma strip."""
    if (analysis_type or "").upper() in ("R1", "R2", "HETNOE"):
        _draw_relaxation_residuals_strip(ax, rec, palette=palette)
        return

    experiments = _get_experiments(rec)
    active_palette = palette or get_current_palette()
    has_residuals = False
    y_limit = 3.5  # sigma; grows so that no outlier is cut off
    is_cpmg = (analysis_type or "").upper() == "CPMG"

    for exp_i, exp in enumerate(experiments):
        color = active_palette[exp_i % len(active_palette)]
        ep = exp.get("exp_points", {})
        fc = exp.get("fit_curve", {})

        if ep.get("x") and ep.get("y"):
            x_pts = np.array(ep["x"])
            y_pts = np.array(ep["y"])
            y_errs = np.array(ep.get("y_err") or [1.0] * len(y_pts))
            y_errs = np.where(y_errs > 0, y_errs, 1.0)

            if fc.get("x") and fc.get("y"):
                fc_x = np.array(fc["x"])
                fc_y = np.array(fc["y"])
                sort_idx = np.argsort(fc_x)
                calc_interp = np.interp(x_pts, fc_x[sort_idx], fc_y[sort_idx])
                norm_residuals = (y_pts - calc_interp) / y_errs

                ax.scatter(x_pts, norm_residuals, color=color, s=20, alpha=0.8, edgecolors="none")
                has_residuals = True
                finite = np.abs(norm_residuals[np.isfinite(norm_residuals)])
                if finite.size:
                    y_limit = max(y_limit, float(finite.max()) * 1.1)

    if has_residuals:
        ax.axhline(0.0, color="#666666", linestyle="-", linewidth=0.8)
        ax.axhline(1.0, color="#999999", linestyle="--", linewidth=0.6)
        ax.axhline(-1.0, color="#999999", linestyle="--", linewidth=0.6)
        ax.axhline(2.0, color="#E11D48", linestyle=":", linewidth=0.6)
        ax.axhline(-2.0, color="#E11D48", linestyle=":", linewidth=0.6)
        ax.set_ylabel(r"Residuals ($\sigma$)", fontsize=8.5)
        ax.set_ylim(-y_limit, y_limit)
        if not is_cpmg:
            ax.set_xlabel("Offset / Chemical Shift (ppm)", fontsize=9.0)
            ax.xaxis.set_inverted(True)
        else:
            ax.set_xlabel(r"$\nu_{\mathrm{CPMG}}$ (Hz)", fontsize=9.0)
            ax.xaxis.set_inverted(False)
    else:
        ax.text(0.5, 0.5, "Residuals unavailable", ha="center", va="center", color="gray")


def _draw_kinetic_correlation(
    ax: plt.Axes,
    fig: Optional[plt.Figure] = None,
    grid_prof_2d: Optional[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]] = None,
    samples_2d: Optional[Tuple[np.ndarray, np.ndarray]] = None,
    best_fit: Optional[Tuple[Optional[float], Optional[float]]] = None,
    conditions: Optional[str] = None,
) -> bool:
    """Render 2D Grid Chi2 Confidence Contour or 2D Joint Density."""
    if grid_prof_2d is not None:
        surf, min_pt = grid_prof_2d
        X = np.array(surf["x"])
        Y = np.array(surf["y"])
        Z = np.array(surf["z_delta"])

        cs = ax.contourf(X, Y, Z, levels=[0, 2.30, 6.17, 11.83, 30.0], cmap="Blues_r", alpha=0.85)
        if fig is not None:
            cbar = fig.colorbar(cs, ax=ax, pad=0.02)
            cbar.set_label(r"$\Delta \chi^2$ from grid minimum", fontsize=9.5)

        ax.contour(X, Y, Z, levels=[2.30, 6.17, 11.83], colors=["#0072B2", "#00497A", "#00243D"], linewidths=[1.5, 1.2, 1.0])

        if min_pt and min_pt.get("coordinates"):
            mx = min_pt["coordinates"].get(surf["x_param"])
            my = min_pt["coordinates"].get(surf["y_param"])
            if mx is not None and my is not None:
                ax.scatter([mx], [my], color="#D55E00", marker="*", s=180, label="Grid Minimum (Best Fit)", zorder=10)
                ax.legend(loc="upper right", frameon=True, facecolor="white", edgecolor="#CCCCCC")

        ax.set_title(f"Kinetic Likelihood Surface: {surf['x_param']} vs {surf['y_param']} (2D Grid Search)", fontsize=12, fontweight="bold", pad=10)
        ax.set_xlabel(surf["x_param"], fontsize=10.0)
        ax.set_ylabel(surf["y_param"], fontsize=10.0)
        return True

    elif samples_2d is not None:
        pb_s, kex_s = samples_2d
        hb = ax.hexbin(pb_s * 100.0, kex_s, gridsize=30, cmap="Blues", mincnt=1)
        if fig is not None:
            fig.colorbar(hb, ax=ax, label="Sample Density")

        if best_fit is not None:
            pb_val, kex_val = best_fit
            if pb_val is not None and kex_val is not None:
                ax.scatter([pb_val], [kex_val], color="#D55E00", marker="*", s=160, label="Best Fit", zorder=10)
                ax.legend(loc="upper right")

        title = "Joint Posterior Density (Monte Carlo / Bootstrap Resampling)"
        ax.set_title(f"{title}\n{conditions}" if conditions else title, fontsize=12, fontweight="bold", pad=10)
        ax.set_xlabel("Excited State Population p_b (%)", fontsize=10.0)
        ax.set_ylabel("Exchange Rate k_ex (s⁻¹)", fontsize=10.0)
        return True

    return False


def _draw_parameter_distribution(
    ax: plt.Axes,
    col_data: np.ndarray,
    p_raw: str,
    palette: Optional[List[str]] = None,
    label: Optional[str] = None,
):
    """Render marginal error distribution histogram and credible intervals for a single parameter."""
    valid = col_data[~np.isnan(col_data)]
    label = label or format_param_label(p_raw)
    active_palette = palette or get_current_palette()
    is_pb = "PB" in p_raw.upper()
    if is_pb and np.nanmedian(valid) <= 1.0:
        valid = valid * 100.0

    if len(valid) >= 2:
        n_samples = len(valid)
        mean_val = float(np.mean(valid))
        std_val = float(np.std(valid))
        med_val = float(np.median(valid))
        p16, p84 = np.percentile(valid, [15.8655, 84.1345])
        p2_5, p97_5 = np.percentile(valid, [2.5, 97.5])
        skew_val = float(np.mean(((valid - mean_val) / std_val) ** 3)) if std_val > 0 else 0.0

        n_bins = min(30, max(10, int(np.sqrt(n_samples))))
        counts, bins, _ = ax.hist(
            valid, bins=n_bins, density=True, color=active_palette[0],
            alpha=0.60, edgecolor="white", linewidth=0.6, zorder=2
        )

        median_color = active_palette[1] if len(active_palette) > 1 else "#D55E00"
        ci95_color = active_palette[5] if len(active_palette) > 5 else active_palette[-1]

        ax.axvline(med_val, color=median_color, linestyle="-", linewidth=1.8, label=f"Median: {med_val:.3g}", zorder=4)
        ax.axvline(p16, color=median_color, linestyle="--", linewidth=1.1, label=f"68% CI: [{p16:.3g}, {p84:.3g}]", zorder=3)
        ax.axvline(p84, color=median_color, linestyle="--", linewidth=1.1, zorder=3)
        ax.axvline(p2_5, color=ci95_color, linestyle=":", linewidth=1.0, label=f"95% CI: [{p2_5:.3g}, {p97_5:.3g}]", zorder=3)
        ax.axvline(p97_5, color=ci95_color, linestyle=":", linewidth=1.0, zorder=3)

        ax.set_title(label, fontsize=9.5, fontweight="bold")
        ax.set_xlabel(label, fontsize=8.5)
        ax.set_ylabel("Probability Density", fontsize=8.0)
        ax.legend(loc="upper right", fontsize=6.8, frameon=True, facecolor="white", edgecolor="#E5E7EB", framealpha=0.9)

        stats_str = f"N={n_samples} | μ={mean_val:.3g} | σ={std_val:.3g} | Skew={skew_val:.2f}"
        ax.text(
            0.03, 0.95, stats_str,
            transform=ax.transAxes, fontsize=6.5, color="#374151",
            va="top", ha="left",
            bbox=dict(boxstyle="round,pad=0.3", facecolor="#F9FAFB", edgecolor="#E5E7EB", alpha=0.85)
        )
    else:
        ax.text(0.5, 0.5, f"Insufficient replicates\nfor {label}", ha="center", va="center", color="gray", fontsize=9.0)


def _draw_covariance_distribution(
    ax: plt.Axes,
    label: str,
    p_obj: Any,
    palette: Optional[List[str]] = None,
):
    """Render analytical error distribution intervals from covariance uncertainties."""
    mu = float(p_obj.value or 0.0)
    sig = float(p_obj.sigma or (abs(mu) * 0.10 if abs(mu) > 0 else 1.0))
    active_palette = palette or get_current_palette()

    if "p_b" in label and p_obj.unit == "%" and mu <= 1.0:
        mu = mu * 100.0
        sig = sig * 100.0

    bound_low = 0.0 if "k_ex" in label or "R₂" in label or "R₁" in label or ("p_b" in label and p_obj.unit == "%") else -np.inf
    sig1_l, sig1_r = max(bound_low, mu - sig), mu + sig
    sig2_l, sig2_r = max(bound_low, mu - 1.96 * sig), mu + 1.96 * sig

    ci95_bar = active_palette[4] if len(active_palette) > 4 else active_palette[0]
    ci68_bar = active_palette[0]
    fit_color = active_palette[1] if len(active_palette) > 1 else "#D55E00"

    ax.plot([sig2_l, sig2_r], [0, 0], color=ci95_bar, linewidth=3, solid_capstyle="round", label="95% CI (±1.96σ)")
    ax.plot([sig1_l, sig1_r], [0, 0], color=ci68_bar, linewidth=6, solid_capstyle="round", label="68% CI (±1σ)")
    ax.scatter([mu], [0], color=fit_color, marker="o", s=80, zorder=10, label=f"Best Fit: {mu:.3g}")

    if mu - sig < bound_low:
        ax.text(0.05, 0.90, "⚠ 1σ interval crosses physical bound\n(Parameter poorly constrained)", transform=ax.transAxes, color="#B91C1C", fontsize=9, fontweight="bold", va="top")

    ax.set_ylim(-1, 1)
    ax.set_yticks([])

    ax.set_title(f"{label} (Covariance ±1σ/±2σ)", fontsize=10, fontweight="bold", color="#111827", pad=8)
    ax.set_xlabel(f"Value [{p_obj.unit}]" if p_obj.unit else "Value", fontsize=9)
    ax.legend(loc="upper left" if mu < (sig1_l + sig1_r) / 2 else "upper right", fontsize=8, framealpha=0.9)

    stats_str = f"Fit={mu:.3g} | σ={sig:.3g} | 68% CI: [{sig1_l:.3g}, {sig1_r:.3g}] | Covariance"
    ax.text(
        0.02, -0.15, stats_str,
        transform=ax.transAxes, fontsize=6.5, color="#374151",
        va="top", ha="left",
        bbox=dict(boxstyle="round,pad=0.3", facecolor="#F9FAFB", edgecolor="#E5E7EB", alpha=0.85)
    )


def _draw_correlation_matrix(
    ax: plt.Axes,
    fig: Optional[plt.Figure],
    corr_mat: np.ndarray,
    labels: List[str],
    title: str = "Parameter Correlation Matrix",
):
    """Render correlation heatmap matrix with cell values and colorbar."""
    n_p = len(labels)
    im = ax.imshow(corr_mat, cmap="RdBu_r", vmin=-1.0, vmax=1.0, aspect="auto")

    if fig is not None:
        cbar = fig.colorbar(im, ax=ax, pad=0.03, fraction=0.046)
        cbar.set_label("Pearson Correlation Coefficient (r)", fontsize=8.5)
        cbar.set_ticks([-1.0, -0.5, 0.0, 0.5, 1.0])

    ax.set_xticks(range(n_p))
    ax.set_yticks(range(n_p))
    ax.set_xticklabels(labels, rotation=35, ha="right", fontsize=8.0)
    ax.set_yticklabels(labels, fontsize=8.0)
    ax.set_title(title, fontsize=11, fontweight="bold", pad=10)

    for r_i in range(n_p):
        for c_i in range(n_p):
            val = corr_mat[r_i, c_i]
            if not np.isfinite(val):  # ChemEx could not work it out
                ax.text(c_i, r_i, "–", ha="center", va="center", color="black", fontsize=8.0)
                continue
            txt_color = "white" if abs(val) >= 0.55 else "black"
            ax.text(
                c_i, r_i, f"{val:.2f}",
                ha="center", va="center", color=txt_color,
                fontsize=7.5 if n_p > 6 else 8.5,
                fontweight="bold" if abs(val) >= 0.5 else "normal",
            )


def _draw_1d_grid_profile(
    ax: plt.Axes,
    prof: Dict[str, Any],
    palette: Optional[List[str]] = None,
    label: Optional[str] = None,
):
    """Render 1D Grid Search Chi2 profile with 1-sigma and 2-sigma thresholds."""
    x_pts = np.array(prof.get("x", []))
    dchi_pts = np.array(prof.get("delta_chisqr", []))
    p_name = label or format_param_label(prof.get("parameter", "Param"))
    if "(%)" in p_name:
        x_pts = x_pts * 100.0  # grids are over the fraction
    active_palette = palette or get_current_palette()

    if len(x_pts) > 0 and len(dchi_pts) > 0:
        chi_color = active_palette[0]
        sig1_color = active_palette[1] if len(active_palette) > 1 else "#D55E00"
        sig2_color = active_palette[5] if len(active_palette) > 5 else active_palette[-1]

        ax.plot(x_pts, dchi_pts, "-", color=chi_color, linewidth=1.8, label=r"$\Delta \chi^2$ Profile")
        ax.axhline(1.00, color=sig1_color, linestyle="--", linewidth=1.0, label=r"$\Delta\chi^2 = 1.00$ ($1\sigma$)")
        ax.axhline(3.84, color=sig2_color, linestyle=":", linewidth=1.0, label=r"$\Delta\chi^2 = 3.84$ ($2\sigma$)")

        ax.set_title(p_name, fontsize=9.5, fontweight="bold")
        ax.set_xlabel(p_name, fontsize=8.5)
        ax.set_ylabel(r"$\Delta \chi^2$", fontsize=8.5)
        ax.set_ylim(0, max(10.0, min(50.0, np.nanmax(dchi_pts) if len(dchi_pts) else 10.0)))
        ax.legend(loc="upper right", fontsize=7.0, frameon=True, facecolor="white", edgecolor="#E5E7EB")
    else:
        ax.text(0.5, 0.5, f"No grid scan for {p_name}", ha="center", va="center", color="gray")


# ==============================================================================
# Standalone Figure Generation Functions (SVG / PNG Base64)
# ==============================================================================

def dispersion_curve(
    rec: Any,
    analysis_type: str = "CEST",
    compact: bool = False,
    show_anchors: bool = True,
    palette: Optional[str] = None,
) -> str:
    """Generate standalone SVG for CEST or CPMG dispersion profile."""
    atype = (analysis_type or "CEST").upper()
    if atype == "EXCHANGE":
        exps = _get_experiments(rec)
        cpmg_exps = [e for e in exps if _is_cpmg_experiment(e)]
        cest_exps = [e for e in exps if not _is_cpmg_experiment(e)]
        if cpmg_exps and cest_exps:
            def _render_ex():
                fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(6.2, 2.2) if compact else (7.5, 3.4))
                cest_rec = _with_experiments(rec, cest_exps)
                cpmg_rec = _with_experiments(rec, cpmg_exps)
                _draw_dispersion_curve(ax1, cest_rec, analysis_type="CEST", show_anchors=show_anchors, compact=compact)
                _draw_dispersion_curve(ax2, cpmg_rec, analysis_type="CPMG", show_anchors=False, compact=compact)
                disp_name = rec.get("display_name") if isinstance(rec, dict) else getattr(rec, "display_name", "")
                dw_status = dw_status_text(rec)
                ax1.set_title(f"{disp_name} (CEST)" + (f" ({dw_status})" if dw_status else ""), fontsize=9.5 if compact else 11.5, fontweight="bold")
                ax2.set_title(f"{disp_name} (CPMG)", fontsize=9.5 if compact else 11.5, fontweight="bold")
                fig.tight_layout()
                return _svg(fig)

            if palette:
                with apply_report_style(palette=palette):
                    return _render_ex()
            return _render_ex()
        elif cpmg_exps:
            return dispersion_curve(rec, analysis_type="CPMG", compact=compact, show_anchors=False, palette=palette)
        else:
            return dispersion_curve(rec, analysis_type="CEST", compact=compact, show_anchors=show_anchors, palette=palette)

    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(3.2, 2.2) if compact else (6.4, 3.4))
            _draw_dispersion_curve(ax, rec, analysis_type=analysis_type, show_anchors=show_anchors, compact=compact)
            return _svg(fig)
    fig, ax = plt.subplots(figsize=(3.2, 2.2) if compact else (6.4, 3.4))
    _draw_dispersion_curve(ax, rec, analysis_type=analysis_type, show_anchors=show_anchors, compact=compact)
    return _svg(fig)


def residuals_strip(
    rec: Any,
    analysis_type: str = "CEST",
    palette: Optional[str] = None,
) -> str:
    """Generate standalone SVG for normalized residuals strip."""
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(6.4, 1.8))
            _draw_residuals_strip(ax, rec, analysis_type=analysis_type)
            return _svg(fig)
    fig, ax = plt.subplots(figsize=(6.4, 1.8))
    _draw_residuals_strip(ax, rec, analysis_type=analysis_type)
    return _svg(fig)


def report_shows_residuals(analysis_type: Optional[str]) -> bool:
    """Whether the report's per-residue figure carries a residuals strip.

    A relaxation decay is a two-parameter fit to a handful of delay points,
    and its goodness of fit is already reported as RMSD and chi2_red in the
    table beside the curve. The strip added a panel that said nothing the
    numbers did not, so relaxation reports carry the decay curve alone.
    CEST and CPMG keep it: there the residuals across offset or nu_CPMG are
    how a wrong exchange model shows itself.
    """
    return (analysis_type or "").upper() not in ("R1", "R2", "HETNOE")


def detailed_residue_plot(
    rec: Any,
    analysis_type: str = "CEST",
    palette: Optional[str] = None,
) -> str:
    """Generate the report's per-residue SVG: profile, and residuals strip
    beneath it for the analyses that report one."""
    atype = (analysis_type or "CEST").upper()
    if atype == "EXCHANGE":
        exps = _get_experiments(rec)
        cpmg_exps = [e for e in exps if _is_cpmg_experiment(e)]
        cest_exps = [e for e in exps if not _is_cpmg_experiment(e)]
        if cpmg_exps and cest_exps:
            def _render_exchange():
                fig = plt.figure(figsize=(7.6, 4.4))
                gs = GridSpec(nrows=2, ncols=2, height_ratios=[0.70, 0.30], figure=fig, hspace=0.25, wspace=0.30)
                ax_cest_prof = fig.add_subplot(gs[0, 0])
                ax_cest_res = fig.add_subplot(gs[1, 0], sharex=ax_cest_prof)
                ax_cpmg_prof = fig.add_subplot(gs[0, 1])
                ax_cpmg_res = fig.add_subplot(gs[1, 1], sharex=ax_cpmg_prof)

                cest_rec = _with_experiments(rec, cest_exps)
                cpmg_rec = _with_experiments(rec, cpmg_exps)

                _draw_dispersion_curve(ax_cest_prof, cest_rec, analysis_type="CEST", show_anchors=True, compact=False)
                ax_cest_prof.set_xlabel("")
                _draw_residuals_strip(ax_cest_res, cest_rec, analysis_type="CEST")

                _draw_dispersion_curve(ax_cpmg_prof, cpmg_rec, analysis_type="CPMG", show_anchors=False, compact=False)
                ax_cpmg_prof.set_xlabel("")
                _draw_residuals_strip(ax_cpmg_res, cpmg_rec, analysis_type="CPMG")

                disp_name = rec.get("display_name") if isinstance(rec, dict) else getattr(rec, "display_name", "")
                dw_status = dw_status_text(rec)
                ax_cest_prof.set_title(f"Residue: {disp_name} (CEST)" + (f" ({dw_status})" if dw_status else ""), fontsize=9.5, fontweight="bold")
                ax_cpmg_prof.set_title(f"Residue: {disp_name} (CPMG)", fontsize=9.5, fontweight="bold")
                return _svg(fig)

            if palette:
                with apply_report_style(palette=palette):
                    return _render_exchange()
            return _render_exchange()
        elif cpmg_exps:
            return detailed_residue_plot(rec, analysis_type="CPMG", palette=palette)
        else:
            return detailed_residue_plot(rec, analysis_type="CEST", palette=palette)

    def _render():
        if not report_shows_residuals(analysis_type):
            fig, ax = plt.subplots(figsize=(6.4, 3.4))
            _draw_dispersion_curve(ax, rec, analysis_type=analysis_type, show_anchors=True, compact=False)
            return _svg(fig)

        fig = plt.figure(figsize=(6.4, 4.4))
        gs = GridSpec(nrows=2, ncols=1, height_ratios=[0.70, 0.30], figure=fig, hspace=0.25)
        ax_profile = fig.add_subplot(gs[0])
        ax_residual = fig.add_subplot(gs[1], sharex=ax_profile)

        _draw_dispersion_curve(ax_profile, rec, analysis_type=analysis_type, show_anchors=True, compact=False)
        ax_profile.set_xlabel("")
        _draw_residuals_strip(ax_residual, rec, analysis_type=analysis_type)
        return _svg(fig)

    if palette:
        with apply_report_style(palette=palette):
            return _render()
    return _render()


def kinetic_correlation_plot(
    grid_prof_2d: Optional[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]] = None,
    samples_2d: Optional[Tuple[np.ndarray, np.ndarray]] = None,
    best_fit: Optional[Tuple[Optional[float], Optional[float]]] = None,
    conditions: Optional[str] = None,
    fmt: str = "png",
    dpi: int = 300,
    palette: Optional[str] = None,
) -> str:
    """
    Generate kinetic correlation / 2D likelihood contour figure.
    Defaults to 300 dpi base64 PNG data URI to avoid SVG bloat from dense contour paths.
    """
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(6.4, 4.8))
            rendered = _draw_kinetic_correlation(ax, fig=fig, grid_prof_2d=grid_prof_2d, samples_2d=samples_2d, best_fit=best_fit, conditions=conditions)
            if not rendered:
                plt.close(fig)
                return ""
            if fmt.lower() == "svg":
                return _svg(fig)
            return _png_base64(fig, dpi=dpi)
    fig, ax = plt.subplots(figsize=(6.4, 4.8))
    rendered = _draw_kinetic_correlation(ax, fig=fig, grid_prof_2d=grid_prof_2d, samples_2d=samples_2d, best_fit=best_fit, conditions=conditions)
    if not rendered:
        plt.close(fig)
        return ""
    if fmt.lower() == "svg":
        return _svg(fig)
    return _png_base64(fig, dpi=dpi)


def parameter_distribution_plot(
    col_data: np.ndarray,
    p_raw: str,
    palette: Optional[str] = None,
    label: Optional[str] = None,
) -> str:
    """Generate standalone SVG for a parameter error distribution histogram."""
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(4.0, 3.0))
            _draw_parameter_distribution(ax, col_data, p_raw, label=label)
            return _svg(fig)
    fig, ax = plt.subplots(figsize=(4.0, 3.0))
    _draw_parameter_distribution(ax, col_data, p_raw, label=label)
    return _svg(fig)


def covariance_distribution_plot(
    label: str,
    p_obj: Any,
    palette: Optional[str] = None,
) -> str:
    """Generate standalone SVG for a covariance-derived confidence interval bar."""
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(4.0, 2.5))
            _draw_covariance_distribution(ax, label, p_obj)
            return _svg(fig)
    fig, ax = plt.subplots(figsize=(4.0, 2.5))
    _draw_covariance_distribution(ax, label, p_obj)
    return _svg(fig)


def correlation_matrix_plot(
    corr_mat: np.ndarray,
    labels: List[str],
    title: str = "Parameter Correlation Matrix",
    fmt: str = "png",
    dpi: int = 300,
    palette: Optional[str] = None,
) -> str:
    """
    Generate correlation matrix heatmap.
    Defaults to 300 dpi base64 PNG data URI to prevent dense artist SVG bloat.
    """
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(6.0, 5.0))
            _draw_correlation_matrix(ax, fig=fig, corr_mat=corr_mat, labels=labels, title=title)
            if fmt.lower() == "svg":
                return _svg(fig)
            return _png_base64(fig, dpi=dpi)
    fig, ax = plt.subplots(figsize=(6.0, 5.0))
    _draw_correlation_matrix(ax, fig=fig, corr_mat=corr_mat, labels=labels, title=title)
    if fmt.lower() == "svg":
        return _svg(fig)
    return _png_base64(fig, dpi=dpi)


def grid_1d_profile_plot(
    prof: Dict[str, Any],
    palette: Optional[str] = None,
    label: Optional[str] = None,
) -> str:
    """Generate standalone SVG for a 1D grid search likelihood profile."""
    if palette:
        with apply_report_style(palette=palette):
            fig, ax = plt.subplots(figsize=(4.0, 3.0))
            _draw_1d_grid_profile(ax, prof, label=label)
            return _svg(fig)
    fig, ax = plt.subplots(figsize=(4.0, 3.0))
    _draw_1d_grid_profile(ax, prof, label=label)
    return _svg(fig)


def sequence_rate_plot(
    residues: List[Any],
    analysis_type: str = "R2",
    palette: Optional[str] = None,
) -> str:
    """Generate standalone publication SVG of fitted relaxation rate vs residue number along the sequence."""
    def _render():
        fig, ax = plt.subplots(figsize=(7.2, 3.2))
        active_palette = get_current_palette()
        color = active_palette[0]

        res_nums = []
        rates = []
        errs = []
        labels = []

        for r in residues:
            rate_obj = getattr(r, "rate", None) or (r.get("rate") if isinstance(r, dict) else None)
            if rate_obj and getattr(rate_obj, "value", None) is not None:
                r_num = getattr(r, "res_num", None) or (r.get("res_num") if isinstance(r, dict) else None)
                if r_num is None:
                    raw_k = getattr(r, "raw_key", "") or (r.get("raw_key", "") if isinstance(r, dict) else "")
                    digits = re.findall(r"\d+", str(raw_k))
                    r_num = int(digits[0]) if digits else len(res_nums) + 1
                res_nums.append(r_num)
                rates.append(rate_obj.value)
                sig = getattr(rate_obj, "sigma", None)
                errs.append(sig if sig is not None else 0.0)
                labels.append(getattr(r, "display_name", str(r_num)))

        if res_nums and rates:
            sort_idx = np.argsort(res_nums)
            res_nums_sorted = np.array(res_nums)[sort_idx]
            rates_sorted = np.array(rates)[sort_idx]
            errs_sorted = np.array(errs)[sort_idx]

            ax.errorbar(
                res_nums_sorted, rates_sorted, yerr=errs_sorted,
                fmt="o-", color=color, markersize=4.5, linewidth=1.2,
                capsize=2.0, alpha=0.9, label=f"Fitted {analysis_type} Rate", zorder=3
            )

            mean_r = float(np.mean(rates_sorted))
            ax.axhline(
                mean_r, color="#6B7280", linestyle="--", linewidth=1.2,
                label=f"Sequence Mean ({mean_r:.2f})", zorder=2
            )

            sym = "R₂" if analysis_type.upper() == "R2" else ("R₁" if analysis_type.upper() == "R1" else "hetNOE")
            unit_str = " (s⁻¹)" if analysis_type.upper() != "HETNOE" else ""
            ax.set_title(f"Sequence Profile: {sym} vs Residue Number", fontsize=11.0, fontweight="bold", pad=10)
            ax.set_xlabel("Residue Number", fontsize=9.0)
            ax.set_ylabel(f"{sym}{unit_str}", fontsize=9.0)
            ax.grid(True, linestyle=":", alpha=0.5)
            ax.legend(fontsize=8.0, frameon=True, facecolor="white", edgecolor="#E5E7EB", loc="upper right")

        return _svg(fig)

    if palette:
        with apply_report_style(palette=palette):
            return _render()
    return _render()



def _spectral_density_series(residues: List[Any]) -> Dict[str, np.ndarray]:
    """Pull the J arrays out of SDM result rows, sorted along the sequence.

    Excluded residues are dropped, so the figures show the same set the
    summary describes.
    """
    nums, j0, jwn, jh, e0, ewn, eh, cov = [], [], [], [], [], [], [], []
    for i, r in enumerate([r for r in residues if not r.get("excluded")]):
        num = r.get("res_num")
        if num is None:
            digits = re.findall(r"\d+", str(r.get("assignment", "")))
            num = int(digits[0]) if digits else i + 1
        nums.append(num)
        j0.append(r.get("j0", np.nan))
        jwn.append(r.get("j_wn", np.nan))
        jh.append(r.get("j_h", np.nan))
        e0.append(r.get("j0_err", 0.0))
        ewn.append(r.get("j_wn_err", 0.0))
        eh.append(r.get("j_h_err", 0.0))
        cov.append(r.get("covariance") or [[0.0] * 3 for _ in range(3)])

    order = np.argsort(np.asarray(nums))
    return {
        "res_num": np.asarray(nums)[order],
        "j0": np.asarray(j0, dtype=float)[order],
        "jwn": np.asarray(jwn, dtype=float)[order],
        "jh": np.asarray(jh, dtype=float)[order],
        "j0_err": np.asarray(e0, dtype=float)[order],
        "jwn_err": np.asarray(ewn, dtype=float)[order],
        "jh_err": np.asarray(eh, dtype=float)[order],
        "covariance": np.asarray(cov, dtype=float)[order],
    }


def spectral_density_profile_plot(
    residues: List[Any],
    palette: Optional[str] = None,
) -> str:
    """Three stacked panels: J(0), J(wN) and J(0.87 wH) against residue number.

    Every axis is labelled with its unit, since a spectral density in
    ns rad^-1 is easy to confuse with one in s rad^-1 or with a rate.
    """
    def _render():
        data = _spectral_density_series(residues)
        colors = get_current_palette()
        fig, axes = plt.subplots(3, 1, figsize=(7.2, 6.6), sharex=True)

        panels = [
            (axes[0], data["j0"], data["j0_err"], "J(0)", colors[0]),
            (axes[1], data["jwn"], data["jwn_err"], "J(ω$_N$)", colors[1 % len(colors)]),
            (axes[2], data["jh"], data["jh_err"], "J(0.87ω$_H$)", colors[2 % len(colors)]),
        ]
        for ax, values, errors, label, color in panels:
            ax.errorbar(
                data["res_num"], values, yerr=errors,
                fmt="o-", color=color, markersize=4.0, linewidth=1.1,
                capsize=2.0, alpha=0.9, zorder=3,
            )
            finite = values[np.isfinite(values)]
            if finite.size:
                mean_v = float(np.mean(finite))
                ax.axhline(mean_v, color="#6B7280", linestyle="--", linewidth=1.0,
                           zorder=2, label=f"mean {mean_v:.3g}")
                ax.legend(fontsize=7.5, frameon=True, facecolor="white",
                          edgecolor="#E5E7EB", loc="upper right")
            ax.set_ylabel(f"{label}\n(ns rad⁻¹)", fontsize=8.5)
            ax.grid(True, linestyle=":", alpha=0.5)

        axes[0].set_title("Reduced Spectral Density vs Residue Number",
                          fontsize=11.0, fontweight="bold", pad=10)
        axes[-1].set_xlabel("Residue Number", fontsize=9.0)
        fig.tight_layout()
        return _svg(fig)

    if palette:
        with apply_report_style("publication", palette=palette):
            return _render()
    return _render()


def spectral_density_correlation_plot(
    residues: List[Any],
    omega_n_rad_s: float,
    tau_c_s: Optional[float] = None,
    correlation_fit: Optional[Dict[str, Any]] = None,
    palette: Optional[str] = None,
) -> str:
    """J(omega_N) against J(0), in the conventional orientation for this plot.

    J(0) is on the ABSCISSA and J(omega_N) on the ordinate, matching the
    published form. Exchange then displaces a residue horizontally, along
    J(0) -- the axis it contaminates -- which is what makes the plot legible.

    Two references are drawn, and they answer different questions:

    * The rigid-rotor sweep (dark, dashed) is parametric in tau:
          J(0)       = (2/5) tau
          J(omega_N) = (2/5) tau / (1 + (omega_N tau)^2)
      It rises to a maximum at omega_N tau = 1 and decays after it, tracing
      where a rigid isotropic rotor of ANY size would sit. Residues of one
      protein do not move along it -- they share a single tau_c -- but it
      locates the family in the plane.

    * The least-squares fit (coloured), J(omega_N) = alpha J(0) + beta.
      This is the line the overall tumbling time is derived from, following
      Lefevre, Dayie, Peng & Wagner (1996): substituting the rigid-rotor
      forms into it gives a cubic in tau_m. Drawing the line the number came
      from lets its quality be judged by eye, which matters here because the
      correlation is routinely weak.

    Error ELLIPSES rather than crossed bars: J(0) and J(omega_N) are
    correlated by construction, so independent bars overstate the plausible
    region along one diagonal and understate it along the other.

    Args:
        tau_c_s: overall correlation time in seconds, as the analysis derived
            it from the cubic. Nothing is recomputed here: a second
            derivation drawn beside the reported number would disagree with
            it, so without one the annotation is simply omitted.
    """
    def _render():
        data = _spectral_density_series(residues)
        colors = get_current_palette()
        fig, ax = plt.subplots(figsize=(5.4, 5.0))

        j0 = data["j0"]
        jwn = data["jwn"]
        good = np.isfinite(j0) & np.isfinite(jwn)
        if not good.any():
            return _svg(fig)

        omega_n = abs(float(omega_n_rad_s))

        # Covariance is stored [J(0), J(wN), J_h] in ns^2 rad^-2, which is
        # already the (x, y) order used here.
        theta = np.linspace(0.0, 2.0 * np.pi, 48)
        unit = np.vstack([np.cos(theta), np.sin(theta)])
        for i in np.flatnonzero(good):
            block = data["covariance"][i][np.ix_([0, 1], [0, 1])]
            vals, vecs = np.linalg.eigh(0.5 * (block + block.T))
            vals = np.clip(vals, 0.0, None)
            offs = (vecs * np.sqrt(vals)) @ unit
            ax.plot(j0[i] + offs[0], jwn[i] + offs[1],
                    color=colors[0], linewidth=0.6, alpha=0.35, zorder=2)

        ax.scatter(j0[good], jwn[good], s=18, color=colors[0],
                   edgecolor="white", linewidth=0.4, zorder=3, label="Residues")

        tau_c = tau_c_s
        if tau_c is None or not np.isfinite(tau_c) or tau_c <= 0:
            tau_c = None

        x_max = float(np.nanmax(j0[good])) * 1.2

        if omega_n > 0:
            # Sampled in tau, then clipped to the plotted range, so the
            # maximum at omega_N tau = 1 is resolved wherever it falls.
            tau_max = max(2.5 * x_max * 1e-9, 4.0 / omega_n)
            sweep_tau = np.linspace(1e-12, tau_max, 600)
            sweep_j0 = 0.4 * sweep_tau * 1e9
            sweep_jwn = sweep_j0 / (1.0 + (omega_n * sweep_tau) ** 2)
            inside = sweep_j0 <= x_max
            ax.plot(sweep_j0[inside], sweep_jwn[inside], color="#374151",
                    linestyle="--", linewidth=1.3, zorder=1,
                    label="Rigid rotor (τ$_c$ sweep)")

        # The fitted line, in the plotted units (ns rad^-1).
        fit = correlation_fit or {}
        alpha = fit.get("alpha")
        beta_ns = fit.get("beta_ns_rad")
        if alpha is not None and beta_ns is not None:
            line_x = np.linspace(0.0, x_max, 50)
            label = f"fit: α={alpha:.4f}, β={beta_ns:.3f}"
            if fit.get("r") is not None:
                label += f", r={fit['r']:.2f}"
            ax.plot(line_x, alpha * line_x + beta_ns,
                    color=colors[1 % len(colors)], linestyle="-", linewidth=1.4,
                    zorder=1, label=label)

        if tau_c:
            ax.annotate(
                f"τ$_m$ = {tau_c * 1e9:.2f} ns",
                xy=(0.03, 0.93), xycoords="axes fraction", fontsize=8.5,
                color="#374151", va="top", fontweight="bold",
            )

        # The sweep starts at the origin and the fit is read at its
        # intercept, so the origin belongs on the axes.
        ax.set_xlim(left=0.0, right=x_max)
        ax.set_ylim(bottom=0.0)

        ax.set_xlabel("J(0) (ns rad⁻¹)", fontsize=9.0)
        ax.set_ylabel("J(ω$_N$) (ns rad⁻¹)", fontsize=9.0)
        ax.set_title("J(ω$_N$) vs J(0) Correlation", fontsize=11.0,
                     fontweight="bold", pad=10)
        ax.grid(True, linestyle=":", alpha=0.5)
        ax.legend(fontsize=7.5, frameon=True, facecolor="white",
                  edgecolor="#E5E7EB", loc="upper right")
        ax.annotate(
            "exchange → displaces along J(0)",
            xy=(0.03, 0.05), xycoords="axes fraction", fontsize=7.5,
            color="#6B7280", va="bottom",
        )
        fig.tight_layout()
        return _svg(fig)

    if palette:
        with apply_report_style("publication", palette=palette):
            return _render()
    return _render()



def _rate_series(residues: List[Any]) -> Dict[str, np.ndarray]:
    """Pull the measured rates out of SDM result rows, sorted along the sequence.

    Excluded residues are dropped here rather than by the caller, so every
    rate figure agrees with the spectral density ones and with the summary.
    """
    kept = [r for r in residues if not r.get("excluded")]
    nums, r1, r1e, r2, r2e, noe, noee = [], [], [], [], [], [], []
    for i, r in enumerate(kept):
        num = r.get("res_num")
        if num is None:
            digits = re.findall(r"\d+", str(r.get("assignment", "")))
            num = int(digits[0]) if digits else i + 1
        nums.append(num)
        r1.append(r.get("r1", np.nan))
        r1e.append(r.get("r1_err", 0.0))
        r2.append(r.get("r2", np.nan))
        r2e.append(r.get("r2_err", 0.0))
        noe.append(r.get("noe", np.nan))
        noee.append(r.get("noe_err", 0.0))

    order = np.argsort(np.asarray(nums)) if nums else np.array([], dtype=int)
    take = lambda v: np.asarray(v, dtype=float)[order] if nums else np.array([])
    return {
        "res_num": np.asarray(nums)[order] if nums else np.array([]),
        "r1": take(r1), "r1_err": take(r1e),
        "r2": take(r2), "r2_err": take(r2e),
        "noe": take(noe), "noe_err": take(noee),
    }


def _draw_sequence_panel(ax, x, y, yerr, ylabel, color, mean_label=True):
    """One residue-number panel with error bars and a trimmed-mean line."""
    ax.errorbar(
        x, y, yerr=yerr, fmt="o-", color=color, markersize=4.0, linewidth=1.1,
        capsize=2.0, alpha=0.9, zorder=3,
    )
    finite = y[np.isfinite(y)]
    if finite.size and mean_label:
        mean_v = float(np.mean(finite))
        ax.axhline(mean_v, color="#6B7280", linestyle="--", linewidth=1.0,
                   zorder=2, label=f"mean {mean_v:.3g}")
        ax.legend(fontsize=7.5, frameon=True, facecolor="white",
                  edgecolor="#E5E7EB", loc="upper right")
    ax.set_ylabel(ylabel, fontsize=8.5)
    ax.grid(True, linestyle=":", alpha=0.5)


def relaxation_rates_profile_plot(
    residues: List[Any],
    palette: Optional[str] = None,
) -> str:
    """Three stacked panels: R1, R2 and the hetNOE against residue number.

    These are the measured inputs to the mapping, plotted on a shared residue
    axis so a feature in a spectral density can be traced back to whichever
    rate produced it.
    """
    def _render():
        data = _rate_series(residues)
        if data["res_num"].size == 0:
            return _svg(plt.subplots(figsize=(7.2, 1.0))[0])
        colors = get_current_palette()
        fig, axes = plt.subplots(3, 1, figsize=(7.2, 6.6), sharex=True)

        panels = [
            (axes[0], data["r1"], data["r1_err"], "R$_1$\n(s$^{-1}$)", colors[0]),
            (axes[1], data["r2"], data["r2_err"], "R$_2$\n(s$^{-1}$)",
             colors[1 % len(colors)]),
            (axes[2], data["noe"], data["noe_err"], "hetNOE\n(I$_{sat}$/I$_{ref}$)",
             colors[2 % len(colors)]),
        ]
        for ax, values, errors, label, color in panels:
            _draw_sequence_panel(ax, data["res_num"], values, errors, label, color)

        # The NOE is a ratio, and zero is a meaningful line on it: negative
        # values are physically valid and mark flexible regions.
        if np.any(data["noe"] < 0):
            axes[2].axhline(0.0, color="#B45309", linestyle="-", linewidth=0.9,
                            alpha=0.7, zorder=1)

        axes[0].set_title("Measured Relaxation Rates vs Residue Number",
                          fontsize=11.0, fontweight="bold", pad=10)
        axes[-1].set_xlabel("Residue Number", fontsize=9.0)
        fig.tight_layout()
        return _svg(fig)

    if palette:
        with apply_report_style("publication", palette=palette):
            return _render()
    return _render()


def r2_over_r1_plot(
    residues: List[Any],
    palette: Optional[str] = None,
) -> str:
    """R2/R1 against residue number.

    The ratio is the classic route to an overall correlation time without
    needing the NOE, but it is NOT exchange-free: R_ex inflates R2 and so
    inflates the ratio. Elevated points are therefore ambiguous between slow
    tumbling, anisotropy and exchange -- which is exactly why the R1*R2
    product is plotted alongside it.
    """
    def _render():
        data = _rate_series(residues)
        if data["res_num"].size == 0:
            return _svg(plt.subplots(figsize=(7.2, 1.0))[0])
        colors = get_current_palette()
        fig, ax = plt.subplots(figsize=(7.2, 3.2))

        r1, r2 = data["r1"], data["r2"]
        with np.errstate(divide="ignore", invalid="ignore"):
            ratio = r2 / r1
            # R1 and R2 are separate experiments, so their errors combine in
            # quadrature on the relative scale.
            rel = np.sqrt((data["r2_err"] / r2) ** 2 + (data["r1_err"] / r1) ** 2)
            err = np.abs(ratio) * rel
        ratio = np.where(np.isfinite(ratio), ratio, np.nan)
        err = np.nan_to_num(err, nan=0.0, posinf=0.0)

        _draw_sequence_panel(ax, data["res_num"], ratio, err,
                             "R$_2$/R$_1$", colors[0])
        ax.set_title("R$_2$/R$_1$ vs Residue Number", fontsize=11.0,
                     fontweight="bold", pad=10)
        ax.set_xlabel("Residue Number", fontsize=9.0)
        fig.tight_layout()
        return _svg(fig)

    if palette:
        with apply_report_style("publication", palette=palette):
            return _render()
    return _render()


def r1r2_product_plot(
    residues: List[Any],
    palette: Optional[str] = None,
) -> str:
    """R1*R2 against residue number.

    The product is used as an exchange indicator because it is far less
    sensitive to diffusion anisotropy than R2/R1 is: the anisotropy
    dependences of R1 and R2 largely cancel in the product, so a residue
    standing above the trimmed mean points at chemical exchange rather than
    at an orientation effect. See Kneller, Lu & Bracken, JACS 2002.

    A trimmed mean and a +2 sigma band are drawn as an orientation aid. They
    are descriptive, not a hypothesis test -- the multi-field chi-square is
    the test this package offers.
    """
    def _render():
        data = _rate_series(residues)
        if data["res_num"].size == 0:
            return _svg(plt.subplots(figsize=(7.2, 1.0))[0])
        colors = get_current_palette()
        fig, ax = plt.subplots(figsize=(7.2, 3.2))

        r1, r2 = data["r1"], data["r2"]
        product = r1 * r2
        with np.errstate(divide="ignore", invalid="ignore"):
            rel = np.sqrt((data["r1_err"] / r1) ** 2 + (data["r2_err"] / r2) ** 2)
            err = np.abs(product) * rel
        err = np.nan_to_num(err, nan=0.0, posinf=0.0)

        _draw_sequence_panel(ax, data["res_num"], product, err,
                             "R$_1$·R$_2$ (s$^{-2}$)", colors[0],
                             mean_label=False)

        finite = product[np.isfinite(product)]
        if finite.size:
            # Trimmed mean and a robust sigma, so the very residues being
            # looked for do not set the reference they are judged against.
            ordered = np.sort(finite)
            k = int(np.floor(finite.size * 0.1))
            core = ordered[k:finite.size - k] if 2 * k < finite.size else ordered
            centre = float(np.mean(core))
            mad = float(np.median(np.abs(finite - np.median(finite))))
            sigma = mad * 1.4826 if mad > 0 else float(np.std(finite))

            ax.axhline(centre, color="#6B7280", linestyle="--", linewidth=1.0,
                       zorder=2, label=f"trimmed mean {centre:.3g}")
            if sigma > 0:
                ax.axhline(centre + 2 * sigma, color="#B45309", linestyle=":",
                           linewidth=1.0, zorder=2, label="+2σ")
            ax.legend(fontsize=7.5, frameon=True, facecolor="white",
                      edgecolor="#E5E7EB", loc="upper right")

        ax.set_title("R$_1$·R$_2$ vs Residue Number", fontsize=11.0,
                     fontweight="bold", pad=10)
        ax.set_xlabel("Residue Number", fontsize=9.0)
        fig.tight_layout()
        return _svg(fig)

    if palette:
        with apply_report_style("publication", palette=palette):
            return _render()
    return _render()
