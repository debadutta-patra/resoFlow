"""
Top-level ChemEx Output Tree Parser (§1.1, §1.2).
Entry point: parse_output_tree(path) -> RunResult
Total function over arbitrary directory states, never raises on missing or malformed files.
"""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Callable, Optional

from .data import parse_data_directory
from .grid import parse_grid_directory
from .models import (
    OutcomeModel,
    ProvenanceModel,
    RunResult,
    RunState,
    StepResult,
    StructuredWarning,
)
from .parameters import parse_parameters_directory
from .provenance import (
    locate_restart_file,
    parse_outcome_toml,
    parse_parameters_used_toml,
    parse_run_toml,
)
from .statistics import parse_statistics_toml
from .statistics_dir import parse_statistics_tree, merge_statistics_collections
from ..param_canonicalizer import canonicalize
from ..spin_system import SpinSystemKey


def _catalogue_plots(plot_dir: Path) -> list[str]:
    if not plot_dir.exists() or not plot_dir.is_dir():
        return []
    return [str(p) for p in sorted(plot_dir.glob("*.pdf"))]


import re
from .models import (
    OutcomeModel,
    PER_RESIDUE_DOF_CONVENTION,
    ProvenanceModel,
    RunResult,
    RunState,
    StepResidueModel,
    StepResult,
    StructuredWarning,
    UncertaintyValue,
)


#: Kinetic parameters that can be shared by all residues or belong to each of them.
_KINETIC_NAMES = ("KEX_AB", "PB", "PA", "KAB", "KBA", "TAU_B")
_KINETIC_ALIASES = {"KEX": "KEX_AB", "KEQ": "KEQ_AB"}


def _split_conditions(name: str) -> tuple[str, str]:
    """"KEX_AB, T->25.0C, [P]->1.000E-03M" -> ("KEX_AB", "T->25.0C, [P]->1.000E-03M").

    ChemEx adds the conditions that an experiment file gives to the names of the
    parameters, always in the same order, so equal conditions are equal strings.
    """
    base, _, conditions = name.strip().upper().partition(",")
    return base.strip(), conditions.strip()


def _join_conditions(base: str, conditions: str) -> str:
    return f"{base}, {conditions}" if conditions else base


def _by_conditions(params: dict[str, UncertaintyValue]) -> dict[str, dict[str, UncertaintyValue]]:
    """Parameters by their full name -> conditions -> name -> parameter."""
    sets: dict[str, dict[str, UncertaintyValue]] = {}
    for full_name, param in params.items():
        base, conditions = _split_conditions(full_name)
        sets.setdefault(conditions, {}).setdefault(_KINETIC_ALIASES.get(base, base), param)
    return sets


def _only_value(sets: dict[str, dict[str, UncertaintyValue]], name: str) -> Optional[UncertaintyValue]:
    """The parameter if only one set of conditions has it. With several there is no single value."""
    found = [values[name] for values in sets.values() if name in values]
    return found[0] if len(found) == 1 else None


def _single_values(params: dict[str, UncertaintyValue]) -> dict[str, UncertaintyValue]:
    """The parameters of a residue by their bare name, those of several static fields as the last one.

    A parameter with several temperatures or concentrations is left out: none of its
    values may pass for the one of the whole step. All are under their full names.
    """
    sets: dict[str, dict[str, UncertaintyValue]] = {}
    for full_name, param in params.items():
        key = canonicalize(full_name)
        sets.setdefault(key.name, {})[key.conditions] = param
    return {name: next(iter(found.values())) for name, found in sets.items() if len(found) == 1}


def _derive_kinetics(values: dict[str, UncertaintyValue], conditions: str, section: str) -> dict[str, UncertaintyValue]:
    """The PB, KAB, KBA and TAU_B that ChemEx did not write for one set of conditions (§1.3)."""
    derived: dict[str, UncertaintyValue] = {}

    def get(name: str) -> Optional[UncertaintyValue]:
        param = derived.get(name) or values.get(name)
        return param if param is not None and param.value is not None else None

    def add(name: str, value: float, stderr: Optional[float], error_reason: Optional[str] = None) -> None:
        full_name = _join_conditions(name, conditions)
        derived[name] = UncertaintyValue(
            name=full_name,
            section=section,
            key=full_name,
            value=value,
            stderr=stderr,
            has_stderr=stderr is not None,
            error_reason=error_reason,
            is_derived=True,
        )

    def stderr_of(param: UncertaintyValue) -> Optional[float]:
        return param.stderr if param.has_stderr else None

    keq = get("KEQ_AB")
    if "PB" not in values and keq is not None:
        add("PB", keq.value / (1.0 + keq.value), None)

    kex, pb = get("KEX_AB"), get("PB")
    if kex is not None and pb is not None:
        kex_err = stderr_of(kex)
        for name, fraction in (("KAB", pb.value), ("KBA", 1.0 - pb.value)):
            if name not in values:
                add(name, kex.value * fraction, kex_err * fraction if kex_err is not None else None)

    kba = get("KBA")
    if "TAU_B" not in values and kba is not None and kba.value > 0:
        kba_err = stderr_of(kba)
        if kba_err:
            add("TAU_B", 1000.0 / kba.value, 1000.0 * kba_err / kba.value**2)  # in milliseconds
        else:
            add("TAU_B", 1000.0 / kba.value, None, "Uncertainty withheld by ChemEx")
    return derived


def _mean_of_residues(residues: dict[str, StepResidueModel]) -> dict[str, UncertaintyValue]:
    """Mean KEX_AB and PB at each set of conditions, for models in which every residue has its own."""
    found: dict[str, list[UncertaintyValue]] = {}
    for residue in residues.values():
        for conditions, values in _by_conditions(residue.parameters).items():
            for name in ("KEX_AB", "PB"):
                if name in values and values[name].value is not None:
                    found.setdefault(_join_conditions(name, conditions), []).append(values[name])

    means = {}
    for full_name, params in found.items():
        errors = [p.stderr for p in params if p.stderr is not None]
        stderr = sum(errors) / len(errors) if errors else None
        means[full_name] = UncertaintyValue(
            name=full_name,
            section="GLOBAL",
            key=full_name,
            value=sum(p.value for p in params) / len(params),
            stderr=stderr,
            has_stderr=stderr is not None,
            is_derived=True,
        )
    return means


def _step_globals(
    params: Optional[ParameterReportModel],
    residues: dict[str, StepResidueModel],
) -> dict[str, UncertaintyValue]:
    """The global parameters of a step, by the name in the files and in lower and upper case.

    Conditions are part of a name ("KEX_AB, T->25.0C"). A parameter with one set of
    conditions is also stored without them, as the same object, so its ``key`` tells
    such a second name from a parameter that has no conditions. With several sets the
    bare name is left out: any one of the values would pass for that of the whole step.
    """
    found = dict(params.get_global_parameters()) if params is not None else {}
    bases = {_split_conditions(name)[0] for name in found}
    for full_name, mean in _mean_of_residues(residues).items():
        if _split_conditions(full_name)[0] not in bases:
            found[full_name] = mean

    sets = _by_conditions(found)
    for conditions, values in sets.items():
        for name, param in _derive_kinetics(values, conditions, "GLOBAL").items():
            values[name] = param
            found[param.key] = param

    for name in {name for values in sets.values() for name in values}:
        only = _only_value(sets, name)
        if only is not None:
            found.setdefault(name, only)

    return {spelling: param for name, param in found.items() for spelling in (name, name.lower(), name.upper())}


_RESIDUE_REGEX = re.compile(r"^(?:[A-Za-z]{1,4})?(\d+)(?:[-_A-Za-z0-9]+)?$")


def _parse_plot_curve_file(filepath: Path) -> dict[str, dict[str, list[float]]]:
    """
    Parse a .exp or .fit file from Plots directory (§1.6).
    Section headers are [residue], columns are OFFSET (PPM), INTENSITY, ERROR.
    """
    data_by_res: dict[str, dict[str, list[float]]] = {}
    curr_res: Optional[str] = None
    try:
        lines = filepath.read_text(encoding="utf-8").splitlines()
        for line in lines:
            line_str = line.strip()
            if not line_str:
                continue
            if line_str.startswith("[") and line_str.endswith("]"):
                curr_res = line_str[1:-1].strip()
                if curr_res not in data_by_res:
                    data_by_res[curr_res] = {
                        "x": [],
                        "y": [],
                        "y_err": [],
                        "mask_x": [],
                        "mask_y": [],
                    }
            elif curr_res:
                if "# NOT USED IN THE FIT" in line_str:
                    clean = line_str.replace("#", "").replace("NOT USED IN THE FIT", "").strip()
                    parts = clean.split()
                    if len(parts) >= 2:
                        try:
                            data_by_res[curr_res]["mask_x"].append(float(parts[0]))
                            data_by_res[curr_res]["mask_y"].append(float(parts[1]))
                        except (ValueError, TypeError):
                            pass
                elif line_str.startswith("#"):
                    continue
                else:
                    parts = line_str.split()
                    if len(parts) >= 2:
                        try:
                            x_val = float(parts[0])
                            y_val = float(parts[1])
                            y_err = float(parts[2]) if len(parts) >= 3 else 0.0
                            data_by_res[curr_res]["x"].append(x_val)
                            data_by_res[curr_res]["y"].append(y_val)
                            if len(parts) >= 3:
                                data_by_res[curr_res]["y_err"].append(y_err)
                        except (ValueError, TypeError):
                            pass
    except Exception:
        pass
    return data_by_res


def _discover_experiment_metadata(search_dirs: list[Path]) -> dict[str, dict[str, Any]]:
    exp_metadata: dict[str, dict[str, Any]] = {}
    for d in search_dirs:
        if d.exists() and d.is_dir():
            for f in d.glob("*.toml"):
                try:
                    data = tomllib.loads(f.read_text(encoding="utf-8"))
                    exp_sec = data.get("experiment", {})
                    exp_name = str(exp_sec.get("name", "")).lower()
                    b1_val = exp_sec.get("b1_frq")
                    b0_val = exp_sec.get("b0")
                    is_cpmg = "cpmg" in exp_name or "cpmg" in f.stem.lower()

                    if b1_val is not None:
                        label = f"{b1_val} Hz"
                    elif is_cpmg and b0_val:
                        label = f"{b0_val} MHz ({f.stem})"
                    else:
                        label = f.stem

                    exp_metadata[f.stem] = {
                        "b1_label": label,
                        "experiment_type": "cpmg" if is_cpmg else "cest",
                        "b0": b0_val,
                        "b1": b1_val,
                        "exp_name": f.stem,
                    }
                except Exception:
                    pass
    return exp_metadata


def _discover_b1_mappings(search_dirs: list[Path]) -> dict[str, str]:
    meta = _discover_experiment_metadata(search_dirs)
    return {stem: m["b1_label"] for stem, m in meta.items()}


def _extract_step_residues(
    step_dir: Path,
    params: Optional[ParameterReportModel],
    data_files: dict[str, DataFileModel],
    warnings: list[StructuredWarning],
) -> dict[str, StepResidueModel]:
    """
    Extract canonical residues, aggregate parameters, compute resoFlow-derived chi2 (§3.12),
    and fetch exact plot curves from .exp and .fit files in Plots/.
    """
    candidate_keys: set[str] = set()
    param_keys: set[str] = set()

    if params is not None:
        for group in (params.fitted, params.fixed, params.constrained):
            for section, section_params in group.items():
                if section == "GLOBAL":
                    continue
                for k in section_params.keys():
                    k_clean = k.strip()
                    candidate_keys.add(k_clean)
                    param_keys.add(k_clean)

    for dfile in data_files.values():
        for prof_name in dfile.profiles.keys():
            candidate_keys.add(prof_name.strip())

    # Discover and parse Plots/*.exp and Plots/*.fit files
    search_exp_dirs = [
        step_dir / "Experiments",
        step_dir / "All" / "Experiments",
        step_dir.parent / "run_info" / "inputs" / "experiments",
        step_dir.parent / "Experiments",
    ]
    exp_metadata = _discover_experiment_metadata(search_exp_dirs)
    b1_map = {stem: m["b1_label"] for stem, m in exp_metadata.items()}

    candidate_plot_dirs = [
        step_dir / "Plots",
        step_dir / "All" / "Plots",
        step_dir.parent / "Plots",
    ]

    plots_by_exp: dict[str, dict[str, dict[str, Any]]] = {}
    for pd in candidate_plot_dirs:
        if pd.exists() and pd.is_dir():
            for f in sorted(pd.iterdir()):
                if f.suffix in (".exp", ".obs"):
                    stem = f.stem
                    if stem not in plots_by_exp:
                        plots_by_exp[stem] = {}
                    parsed_exp = _parse_plot_curve_file(f)
                    for r_k, r_pts in parsed_exp.items():
                        candidate_keys.add(r_k.strip())
                        if r_k not in plots_by_exp[stem]:
                            plots_by_exp[stem][r_k] = {}
                        plots_by_exp[stem][r_k]["exp_points"] = {
                            "x": r_pts["x"],
                            "y": r_pts["y"],
                            "y_err": r_pts["y_err"],
                        }
                        plots_by_exp[stem][r_k]["masked_points"] = {
                            "x": r_pts["mask_x"],
                            "y": r_pts["mask_y"],
                        }
                elif f.suffix == ".fit":
                    stem = f.stem
                    if stem not in plots_by_exp:
                        plots_by_exp[stem] = {}
                    parsed_fit = _parse_plot_curve_file(f)
                    for r_k, r_pts in parsed_fit.items():
                        candidate_keys.add(r_k.strip())
                        if r_k not in plots_by_exp[stem]:
                            plots_by_exp[stem][r_k] = {}
                        plots_by_exp[stem][r_k]["calc_points"] = {
                            "x": r_pts["x"],
                            "y": r_pts["y"],
                        }
                        plots_by_exp[stem][r_k]["fit_curve"] = {
                            "x": r_pts["x"],
                            "y": r_pts["y"],
                        }

    # Deduplicate candidate keys representing the same spin system entity (e.g. "32N" and "32N-H")
    grouped_keys: dict[Any, list[str]] = {}
    for k in candidate_keys:
        parsed = SpinSystemKey.parse(k)
        rnum = parsed.res_num
        sym = parsed.symbol
        spin0 = parsed.spins[0] if parsed.spins else ""
        if rnum == 0:
            gid = ("raw", k)
        else:
            gid = (rnum, sym, spin0)
        grouped_keys.setdefault(gid, []).append(k)

    canonical_keys: list[str] = []
    for gid, keys in grouped_keys.items():
        def _key_score(x: str) -> tuple[int, int, str]:
            p = SpinSystemKey.parse(x)
            is_canonical = (x == p.canonical)
            in_params = x in param_keys
            # Rank 0: in parameters and canonical form (e.g. 32N)
            # Rank 1: canonical form
            # Rank 2: in parameters (e.g. 32)
            # Rank 3: other
            if in_params and is_canonical:
                rank = 0
            elif is_canonical:
                rank = 1
            elif in_params:
                rank = 2
            else:
                rank = 3
            return (rank, len(x), x)

        best_key = sorted(keys, key=_key_score)[0]
        canonical_keys.append(best_key)

    residues: dict[str, StepResidueModel] = {}

    for raw_key in sorted(canonical_keys, key=lambda k: (SpinSystemKey.parse(k).res_num or (int(m.group(1)) if (m := _RESIDUE_REGEX.match(k)) else 999999), k)):
        m = _RESIDUE_REGEX.match(raw_key)
        is_unrec = m is None
        display_name = raw_key
        raw_parsed = SpinSystemKey.parse(raw_key)
        res_num = str(raw_parsed.res_num) if raw_parsed.res_num > 0 else (m.group(1) if m else raw_key)
        raw_spin0 = raw_parsed.spins[0] if raw_parsed.spins else ""

        res_params: dict[str, UncertaintyValue] = {}
        single: dict[str, Optional[UncertaintyValue]] = {}
        kinetics: dict[str, Optional[UncertaintyValue]] = {}
        nvarys = 0

        if params is not None:
            for group_name, group in (("fitted", params.fitted), ("fixed", params.fixed), ("constrained", params.constrained)):
                for section, section_params in group.items():
                    if section == "GLOBAL":
                        continue
                    for k, param in section_params.items():
                        k_clean = k.strip()
                        k_parsed = SpinSystemKey.parse(k_clean)
                        k_m = _RESIDUE_REGEX.match(k_clean)
                        k_num = str(k_parsed.res_num) if k_parsed.res_num > 0 else (k_m.group(1) if k_m else k_clean)
                        k_spin0 = k_parsed.spins[0] if k_parsed.spins else ""

                        matches_param = (
                            k_clean == raw_key
                            or (
                                k_num == res_num
                                and (not (k_spin0 and raw_spin0) or k_spin0 == raw_spin0)
                            )
                        )

                        if matches_param:
                            res_params[section] = param
                            if group_name == "fitted":
                                nvarys += 1

            single = _single_values(res_params)

            # Kinetics at each set of conditions: those of the residue, else the shared ones
            own = _by_conditions(res_params)
            shared = _by_conditions(params.get_global_parameters())
            kinetic_sets: dict[str, dict[str, UncertaintyValue]] = {}
            for conditions in [*own, *(c for c in shared if c not in own)]:
                own_values = own.get(conditions, {})
                values = {**shared.get(conditions, {}), **own_values}
                derived = _derive_kinetics(values, conditions, "DERIVED")
                kinetic_sets[conditions] = {**values, **derived}
                if any(name in own_values for name in ("KEX_AB", "PB", "KBA")):
                    res_params.update({param.key: param for param in derived.values()})
            kinetics = {name: _only_value(kinetic_sets, name) for name in _KINETIC_NAMES}

        # Compute per-residue chi2 from data files
        chi2_sum = 0.0
        ndata = 0
        fallback_experiments: list[dict[str, Any]] = []

        for stem, dfile in sorted(data_files.items()):
            # Find matching profile
            matching_prof = dfile.profiles.get(raw_key)
            if matching_prof is None:
                for pname, pobj in dfile.profiles.items():
                    p_parsed = SpinSystemKey.parse(pname)
                    p_m = _RESIDUE_REGEX.match(pname)
                    p_num = str(p_parsed.res_num) if p_parsed.res_num > 0 else (p_m.group(1) if p_m else pname)
                    p_spin0 = p_parsed.spins[0] if p_parsed.spins else ""
                    if p_num == res_num and (not (p_spin0 and raw_spin0) or p_spin0 == raw_spin0):
                        matching_prof = pobj
                        break

            if matching_prof is not None:
                x_col = matching_prof.columns[0] if matching_prof.columns else "x"
                exp_x: list[float] = []
                exp_y: list[float] = []
                exp_err: list[float] = []
                calc_x: list[float] = []
                calc_y: list[float] = []
                mask_x: list[float] = []
                mask_y: list[float] = []

                for pt in matching_prof.points:
                    x_val = pt.metadata.get(x_col, 0.0)
                    if pt.calc is not None:
                        calc_x.append(x_val)
                        calc_y.append(pt.calc)

                    if pt.mask:
                        if pt.exp is not None:
                            exp_x.append(x_val)
                            exp_y.append(pt.exp)
                            err_val = pt.err if (pt.err is not None and pt.err > 0) else 1.0
                            exp_err.append(err_val)
                            if pt.calc is not None and pt.err is not None and pt.err > 0:
                                residual = (pt.exp - pt.calc) / pt.err
                                chi2_sum += residual * residual
                                ndata += 1
                    else:
                        if pt.exp is not None:
                            mask_x.append(x_val)
                            mask_y.append(pt.exp)

                m_info = exp_metadata.get(stem, {})
                exp_type = m_info.get("experiment_type") or ("cpmg" if "cpmg" in stem.lower() else "cest")
                fallback_experiments.append({
                    "b1_label": m_info.get("b1_label", stem),
                    "exp_name": stem,
                    "experiment_type": exp_type,
                    "exp_points": {"x": exp_x, "y": exp_y, "y_err": exp_err},
                    "calc_points": {"x": calc_x, "y": calc_y},
                    "fit_curve": {"x": calc_x, "y": calc_y},
                    "masked_points": {"x": mask_x, "y": mask_y},
                })

        # Fetch values for plotting directly from .exp and .fit files in Plots/
        plot_experiments: list[dict[str, Any]] = []
        if plots_by_exp:
            for stem, res_dict in sorted(plots_by_exp.items()):
                matching_plot = res_dict.get(raw_key)
                if matching_plot is None:
                    for pk, pv in res_dict.items():
                        pk_parsed = SpinSystemKey.parse(pk)
                        pk_m = _RESIDUE_REGEX.match(pk)
                        pk_num = str(pk_parsed.res_num) if pk_parsed.res_num > 0 else (pk_m.group(1) if pk_m else pk)
                        pk_spin0 = pk_parsed.spins[0] if pk_parsed.spins else ""
                        if pk_num == res_num and (not (pk_spin0 and raw_spin0) or pk_spin0 == raw_spin0):
                            matching_plot = pv
                            break
                if matching_plot:
                    m_info = exp_metadata.get(stem, {})
                    exp_type = m_info.get("experiment_type") or ("cpmg" if "cpmg" in stem.lower() else "cest")
                    b1_lbl = m_info.get("b1_label", b1_map.get(stem, stem))
                    plot_experiments.append({
                        "b1_label": b1_lbl,
                        "exp_name": stem,
                        "experiment_type": exp_type,
                        "exp_points": matching_plot.get("exp_points", {"x": [], "y": [], "y_err": []}),
                        "calc_points": matching_plot.get("calc_points", {"x": [], "y": []}),
                        "fit_curve": matching_plot.get("fit_curve", {"x": [], "y": []}),
                        "masked_points": matching_plot.get("masked_points", {"x": [], "y": []}),
                    })

        final_experiments = plot_experiments if plot_experiments else fallback_experiments

        chi2 = float(chi2_sum) if ndata > 0 else None
        dof = max(ndata - nvarys, 1)
        chi2_red = (chi2 / dof) if chi2 is not None else None

        residues[raw_key] = StepResidueModel(
            residue=raw_key,
            raw_key=raw_key,
            display_name=display_name,
            is_unrecognized=is_unrec,
            chi2=chi2,
            chi2_red=chi2_red,
            ndata=ndata,
            nvarys=nvarys,
            dof_convention=PER_RESIDUE_DOF_CONVENTION,
            r2_a=single.get("R2_A"),
            r2_b=single.get("R2_B"),
            r1_a=single.get("R1_A"),
            cs_a=single.get("CS_A"),
            cs_b=single.get("CS_B"),
            dw_ab=single.get("DW_AB"),
            kex_ab=kinetics.get("KEX_AB"),
            pb=kinetics.get("PB"),
            kab=kinetics.get("KAB"),
            kba=kinetics.get("KBA"),
            tau_b=kinetics.get("TAU_B"),
            parameters=res_params,
            experiments=final_experiments,
        )

    return residues


def _parse_step_directory(
    step_dir: Path,
    step_name: str,
    warnings: list[StructuredWarning],
    run_info_dir: Optional[Path] = None,
) -> StepResult:
    """
    Parse a single scientific result folder (root or step subfolder).
    Respects §1.2: if All/ exists and has Parameters, uses All/ as aggregate fallback.
    """
    params_dir = step_dir / "Parameters"
    data_dir = step_dir / "Data"
    stats_file = step_dir / "statistics.toml"
    grid_dir = step_dir / "Grid"
    statistics_dir = step_dir / "Statistics"
    plots_dir = step_dir / "Plots"

    # §1.2 Fallback
    if not params_dir.exists() and (step_dir / "All" / "Parameters").exists():
        all_dir = step_dir / "All"
        params_dir = all_dir / "Parameters"
        if not data_dir.exists() and (all_dir / "Data").exists():
            data_dir = all_dir / "Data"
        if not stats_file.exists() and (all_dir / "statistics.toml").exists():
            stats_file = all_dir / "statistics.toml"
        if not grid_dir.exists() and (all_dir / "Grid").exists():
            grid_dir = all_dir / "Grid"
        if not plots_dir.exists() and (all_dir / "Plots").exists():
            plots_dir = all_dir / "Plots"
        if not statistics_dir.exists() and (all_dir / "Statistics").exists():
            statistics_dir = all_dir / "Statistics"

    params = parse_parameters_directory(params_dir, warnings) if params_dir.exists() else None
    data_files = parse_data_directory(data_dir, warnings) if data_dir.exists() else {}
    stats = parse_statistics_toml(stats_file, warnings) if stats_file.exists() else None
    grid = parse_grid_directory(grid_dir, warnings, step_name=step_name, run_info_dir=run_info_dir) if grid_dir.exists() else None
    stat_analyses = parse_statistics_tree(statistics_dir, warnings) if statistics_dir.exists() else None
    plots = _catalogue_plots(plots_dir)

    # §1.2 Group-fit resampling / MCMC aggregation fallback
    if (step_dir / "Groups").exists():
        groups_dir = step_dir / "Groups"
        group_stats = []
        for g_dir in sorted(groups_dir.iterdir()):
            if g_dir.is_dir() and (g_dir / "Statistics").exists():
                g_parsed = parse_statistics_tree(g_dir / "Statistics", warnings)
                if g_parsed is not None:
                    group_stats.append(g_parsed)
        if group_stats:
            merged_group_stats = merge_statistics_collections(group_stats)
            if stat_analyses is None:
                stat_analyses = merged_group_stats
            elif merged_group_stats is not None:
                if merged_group_stats.monte_carlo and (not stat_analyses.monte_carlo or not stat_analyses.monte_carlo.correlations):
                    stat_analyses.monte_carlo = merged_group_stats.monte_carlo
                if merged_group_stats.bootstrap and (not stat_analyses.bootstrap or not stat_analyses.bootstrap.correlations):
                    stat_analyses.bootstrap = merged_group_stats.bootstrap
                if merged_group_stats.bootstrap_ns and (not stat_analyses.bootstrap_ns or not stat_analyses.bootstrap_ns.correlations):
                    stat_analyses.bootstrap_ns = merged_group_stats.bootstrap_ns
                if merged_group_stats.mcmc and (not stat_analyses.mcmc or not stat_analyses.mcmc.correlations):
                    stat_analyses.mcmc = merged_group_stats.mcmc

    # If stats is None, check if Groups/ has individual statistics.toml
    if stats is None and (step_dir / "Groups").exists():
        g_ndata = 0
        g_nvarys = 0
        g_chisqr = 0.0
        g_aics = []
        g_bics = []
        has_group_stats = False
        for g_dir in sorted((step_dir / "Groups").iterdir()):
            if g_dir.is_dir() and (g_dir / "statistics.toml").exists():
                g_s = parse_statistics_toml(g_dir / "statistics.toml", warnings)
                if g_s is not None:
                    has_group_stats = True
                    if g_s.ndata:
                        g_ndata += g_s.ndata
                    if g_s.nvarys:
                        g_nvarys += g_s.nvarys
                    if g_s.chisqr:
                        g_chisqr += g_s.chisqr
                    if g_s.aic is not None:
                        g_aics.append(g_s.aic)
                    if g_s.bic is not None:
                        g_bics.append(g_s.bic)
        if has_group_stats:
            dof = max(g_ndata - g_nvarys, 1)
            g_redchi = (g_chisqr / dof) if g_ndata > 0 else None
            g_aic = sum(g_aics) if g_aics else ((g_chisqr + 2 * g_nvarys) if g_ndata > 0 else None)
            g_bic = sum(g_bics) if g_bics else None
            from .models import GoodnessOfFitModel
            stats = GoodnessOfFitModel(
                ndata=g_ndata if g_ndata > 0 else None,
                nvarys=g_nvarys if g_nvarys > 0 else None,
                chisqr=g_chisqr if g_ndata > 0 else None,
                redchi=g_redchi,
                aic=g_aic,
                bic=g_bic,
            )

    residues = _extract_step_residues(step_dir, params, data_files, warnings)

    # Determine step status
    if params is None and stats is None and not data_files and stat_analyses is None and grid is None and not residues:
        status = "missing"
    elif (params is not None or residues) and (stats is not None or stat_analyses is not None or grid is not None):
        status = "complete"
    else:
        status = "complete" if (stat_analyses is not None or stats is not None or residues) else "partial"

    globals_dict = _step_globals(params, residues)

    has_stats = (
        stat_analyses is not None
        and any(
            getattr(stat_analyses, a) is not None
            for a in ("monte_carlo", "bootstrap", "bootstrap_ns", "mcmc", "covariance_evidence")
        )
    )

    has_grid = grid is not None and grid.has_grid

    return StepResult(
        name=step_name,
        status=status,
        has_grid=has_grid,
        parameters=params,
        data=data_files,
        statistics=stats,
        grid=grid,
        statistical_analyses=stat_analyses,
        plots=plots,
        residues=residues,
        globals=globals_dict,
        kab=globals_dict.get("kab"),
        kba=globals_dict.get("kba"),
        pa=globals_dict.get("pa"),
        tau_b=globals_dict.get("tau_b"),
        has_statistics=has_stats,
    )


def _extract_step_names_from_methods(
    run_info_dir: Path,
    warnings: list[StructuredWarning],
) -> list[str]:
    """
    Extract declared step names from archived method files in run_info/inputs/methods/.
    """
    methods_dir = run_info_dir / "inputs" / "methods"
    if not methods_dir.exists() or not methods_dir.is_dir():
        return []

    step_names: list[str] = []
    for method_file in sorted(methods_dir.glob("*.toml")):
        try:
            data = tomllib.loads(method_file.read_text(encoding="utf-8"))
            # Only tables are steps; v2 top-level scalars (FORMAT_VERSION) are not.
            for section, body in data.items():
                if not isinstance(body, dict):
                    continue
                if section and section not in step_names:
                    step_names.append(section)
        except Exception as exc:
            warnings.append(
                StructuredWarning(
                    code="CORRUPT_METHOD_INPUT",
                    message=f"Could not parse archived method file {method_file.name}: {exc}",
                    path=str(method_file),
                )
            )
    return step_names


def parse_output_tree(
    output_path: Path | str,
    *,
    staleness_minutes: float = 5.0,
    is_task_active_fn: Optional[Callable[[], bool]] = None,
) -> RunResult:
    """
    Main entry point for parsing ChemEx output trees (§1.1–§1.11).
    Total function: never raises on missing, partial, or corrupted output trees.
    """
    root = Path(output_path).resolve()
    warnings: list[StructuredWarning] = []

    if not root.exists():
        warnings.append(
            StructuredWarning(
                code="DIRECTORY_NOT_FOUND",
                message=f"Output directory does not exist: {root}",
                path=str(root),
            )
        )
        outcome = OutcomeModel(
            status=RunState.UNKNOWN,
            is_provisional=True,
            failure_reason=f"Directory not found: {root}",
        )
        return RunResult(
            output_path=str(root),
            state=RunState.UNKNOWN,
            is_provisional=True,
            is_multi_step=False,
            outcome=outcome,
            warnings=warnings,
        )

    # 1. Trust Gate & Provenance
    outcome = parse_outcome_toml(
        root,
        warnings,
        staleness_minutes=staleness_minutes,
        is_task_active_fn=is_task_active_fn,
    )
    provenance = parse_run_toml(root, warnings)
    starting_params = parse_parameters_used_toml(root, warnings)
    restart_path, can_continue, continue_expl = locate_restart_file(root)

    # Check revision divergence (§1.3)
    if (
        outcome.latest_committed_revision is not None
        and outcome.latest_restart_revision is not None
        and outcome.latest_committed_revision > outcome.latest_restart_revision
    ):
        warnings.append(
            StructuredWarning(
                code="REVISION_DIVERGENCE",
                message=(
                    f"Parameters reflect committed revision {outcome.latest_committed_revision}, "
                    f"but restart checkpoint is at revision {outcome.latest_restart_revision}."
                ),
                details={
                    "committed_revision": outcome.latest_committed_revision,
                    "restart_revision": outcome.latest_restart_revision,
                },
            )
        )

    # 2. Layout Discrimination (§1.1, chemex/optimize/fitting.py:154)
    declared_steps = _extract_step_names_from_methods(root / "run_info", warnings)
    if not declared_steps:
        # If root itself has scientific outputs, it is a single-step run
        if (root / "Parameters").exists() or (root / "Data").exists() or (root / "statistics.toml").exists():
            declared_steps = []
        else:
            # Fallback to discovering step directories on disk
            ignored_names = {"run_info", "Parameters", "Data", "Plots", "Grid", "Statistics", "All", "Groups", "Output"}
            candidate_dirs = [
                d for d in root.iterdir()
                if d.is_dir() and d.name not in ignored_names and not d.name.startswith(".")
                and ((d / "Parameters").exists() or (d / "Data").exists() or (d / "statistics.toml").exists() or (d / "All").exists() or (d / "Groups").exists() or (d / "Statistics").exists())
            ]
            if candidate_dirs:
                def _step_sort_key(d: Path) -> tuple[int, str]:
                    m = re.search(r"(\d+)", d.name)
                    return (int(m.group(1)) if m else 999999, d.name)

                # Natural numeric sort: STEP1, STEP2, ..., STEP10
                declared_steps = [d.name for d in sorted(candidate_dirs, key=_step_sort_key)]

    is_multi_step = len(declared_steps) > 1 or (len(declared_steps) == 1 and declared_steps[0] != "" and (root / declared_steps[0]).exists())

    steps: dict[str, StepResult] = {}
    step_order: list[str] = []

    if is_multi_step:
        for sname in declared_steps:
            s_dir = root / sname
            if s_dir.exists() and s_dir.is_dir():
                step_res = _parse_step_directory(s_dir, sname, warnings, run_info_dir=root / "run_info")
                steps[sname] = step_res
                step_order.append(sname)
            else:
                # Step was planned but not reached / created
                steps[sname] = StepResult(name=sname)
                step_order.append(sname)
                warnings.append(
                    StructuredWarning(
                        code="MISSING_STEP_DIRECTORY",
                        message=f"Planned step {sname!r} directory not found on disk.",
                        path=str(s_dir),
                    )
                )

        # Check for lingering root-level outputs on directory reuse (§1.10)
        if (root / "Parameters").exists():
            warnings.append(
                StructuredWarning(
                    code="STALE_ROOT_ARTIFACTS",
                    message="Root-level scientific directories detected in multi-step run; ignoring stale root outputs.",
                    path=str(root),
                )
            )
    else:
        # Single-step run
        step_res = _parse_step_directory(root, "", warnings, run_info_dir=root / "run_info")
        steps[""] = step_res
        step_order.append("")

        # Check for lingering step directories from previous runs (§1.10)
        for child in root.iterdir():
            if child.is_dir() and child.name not in ("run_info", "Parameters", "Data", "Plots", "Grid", "Statistics", "All", "Groups"):
                if not child.name.startswith("."):
                    warnings.append(
                        StructuredWarning(
                            code="STALE_STEP_DIRECTORY",
                            message=f"Lingering subdirectory {child.name!r} detected in single-step run; ignoring stale directory.",
                            path=str(child),
                        )
                    )

    # Determine primary step
    primary_step: Optional[StepResult] = None
    if "" in steps:
        primary_step = steps[""]
    elif step_order:
        # Pick the last step with parameters, or the last declared step
        for sname in reversed(step_order):
            if steps[sname].parameters is not None:
                primary_step = steps[sname]
                break
        if primary_step is None and step_order:
            primary_step = steps[step_order[0]]

    return RunResult(
        output_path=str(root),
        state=outcome.status,
        is_provisional=outcome.is_provisional,
        is_multi_step=is_multi_step,
        outcome=outcome,
        provenance=provenance,
        starting_parameters=starting_params,
        restart_file_path=restart_path,
        can_continue_fit=can_continue,
        continue_explanation=continue_expl,
        steps=steps,
        step_order=step_order,
        primary_step=primary_step,
        warnings=warnings,
    )
