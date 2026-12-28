"""Grid search metadata and profile routes for analysis runs."""

import json
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from .. import models
from ..services.analysis_paths import locate_analysis_run_dir
from ..services.json_utils import sanitize_floats_for_json
from .deps import get_analysis

router = APIRouter(prefix="/api/projects/{project_uuid}/analysis", tags=["analysis"])


_locate_analysis_run_dir = locate_analysis_run_dir


def _locate_step_grid_dir(run_dir: Path, step_name: str) -> Optional[Path]:
    from ..services.fitting.chemex_output import locate
    return locate.grid_dir(run_dir, step_name)


def _get_analysis_residue_mapping(run_dir: Path) -> dict[str, str]:
    for cfg in ("config.json", "cpmg_config.json"):
        cfg_path = run_dir / cfg
        if cfg_path.exists():
            try:
                with open(cfg_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    return data.get("residue_mapping", {})
            except Exception:
                pass

    return {}


def _lookup_fitted_param(step_res, pname: str, group_str: Optional[str] = None) -> Optional[float]:
    if not step_res:
        return None
    base_p = pname.split(",")[0].strip()
    p_clean = pname.strip().strip("[]")
    # 1. Check globals
    if step_res.globals:
        for cand in (pname, p_clean, base_p, pname.lower(), p_clean.lower(), base_p.lower()):
            if cand in step_res.globals and step_res.globals[cand].value is not None:
                return float(step_res.globals[cand].value)
    # 2. Check residues
    if step_res.residues:
        res_candidates = []
        nuc = re.search(r",?\s*NUC->([^,\]]+)", pname)
        if nuc:
            res_candidates.append(nuc.group(1).strip())
            # The parameters of a residue are named "DW_AB, T->25.0C", without the residue.
            p_clean = p_clean.replace(nuc.group(0), "", 1)
        if group_str:
            from ..services.fitting.chemex_output.grid_parser import extract_residue_label_from_filename
            res_candidates.append(extract_residue_label_from_filename(group_str))
            res_candidates.append(group_str)
        for r_key in res_candidates:
            if r_key in step_res.residues and step_res.residues[r_key].parameters:
                params_dict = step_res.residues[r_key].parameters
                for cand in (pname, p_clean, base_p, pname.lower(), p_clean.lower(), base_p.lower()):
                    if cand in params_dict and params_dict[cand].value is not None:
                        return float(params_dict[cand].value)
    return None


@router.get("/{analysis_uuid}/steps/{step_name}/grid")
def get_step_grid_info(
    step_name: str,
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Get grid metadata, parameters, specs, groups, and PDF availability for a step.
    """
    from ..services.fitting.chemex_output import (
        parse_output_tree,
        parse_grid_directory,
        get_grid_data_for_group,
        compute_grid_minimum,
    )
    from pathlib import Path

    run_dir = _locate_analysis_run_dir(analysis)
    if not run_dir.exists():
        raise HTTPException(status_code=404, detail="Analysis directory not found on disk.")

    res_map = _get_analysis_residue_mapping(run_dir)
    grid_dir = _locate_step_grid_dir(run_dir, step_name)

    if not grid_dir:
        return {
            "analysis_uuid": analysis.analysis_uuid,
            "step_name": step_name,
            "has_grid": False,
            "parameters": [],
            "specs": {},
            "groups": [],
            "has_1d_pdf": False,
            "has_2d_pdf": False,
            "min_point": None,
            "fitted_point": None,
        }

    run_info_dir = run_dir / "run_info" if (run_dir / "run_info").exists() else (run_dir / "Output" / "run_info")
    grid_res = parse_grid_directory(
        grid_dir,
        [],
        step_name=step_name,
        run_info_dir=run_info_dir,
        residue_labels_map=res_map,
    )

    if not grid_res or not grid_res.has_grid:
        return {
            "analysis_uuid": analysis.analysis_uuid,
            "step_name": step_name,
            "has_grid": False,
            "parameters": [],
            "specs": {},
            "groups": [],
            "has_1d_pdf": False,
            "has_2d_pdf": False,
            "min_point": None,
            "fitted_point": None,
        }

    min_point = None
    pairs = None  # The pairs with a 2D surface; None: any two parameters have one.
    fitted_point = {}
    from ..services.fitting.chemex_output.grid_parser_v2 import (
        is_v2_grid_dir,
        list_v2_2d_pairs,
    )
    if is_v2_grid_dir(grid_dir):
        pairs = [[p1, p2] for p1, p2, _ in list_v2_2d_pairs(grid_dir)]
        if grid_res.best_point:
            min_point = {
                "chisqr": grid_res.best_point.chisqr,
                "coordinates": grid_res.best_point.values,
            }
    else:
        try:
            from ..services.fitting.chemex_output import load_grid_file
            global_params, agg_data, _ = get_grid_data_for_group(grid_dir, None, residue_mapping=res_map)
            global_min = compute_grid_minimum(global_params, agg_data)
            all_min_coords = dict(global_min["coordinates"])

            out_files = sorted((grid_dir / "Groups").glob("*.out"))
            for f in out_files:
                pnames, g_data = load_grid_file(f)
                g_min = compute_grid_minimum(pnames, g_data)
                for p in pnames:
                    if p not in global_params and p in g_min["coordinates"]:
                        all_min_coords[p] = g_min["coordinates"][p]

            min_point = {
                "chisqr": global_min["chisqr"],
                "coordinates": all_min_coords,
                "point_index": global_min.get("point_index"),
            }
        except Exception:
            pass

    # Extract fitted point for this step if available
    try:
        out_tree = parse_output_tree(run_dir if (run_dir / "run_info").exists() else (run_dir / "Output"))
        step_res = out_tree.steps.get(step_name)
        if step_res:
            for p in grid_res.parameters:
                val = _lookup_fitted_param(step_res, p)
                if val is not None:
                    fitted_point[p] = val
    except Exception:
        pass

    return sanitize_floats_for_json({
        "analysis_uuid": analysis.analysis_uuid,
        "step_name": step_name,
        "has_grid": True,
        "parameters": grid_res.parameters,
        "pairs": pairs,
        "specs": {k: v.model_dump() for k, v in grid_res.specs.items()},
        "groups": [g.model_dump() for g in grid_res.groups],
        "has_1d_pdf": bool(grid_res.grid_1d_pdf),
        "has_2d_pdf": bool(grid_res.grid_2d_pdf),
        "min_point": min_point,
        "fitted_point": fitted_point,
    })


@router.get("/{analysis_uuid}/steps/{step_name}/grid/plots/{filename}")
def get_grid_plot_pdf(
    step_name: str,
    filename: str,
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Stream the raw grid_1d.pdf or grid_2d.pdf.
    """
    from fastapi.responses import FileResponse
    run_dir = _locate_analysis_run_dir(analysis)
    grid_dir = _locate_step_grid_dir(run_dir, step_name)
    if not grid_dir:
        raise HTTPException(status_code=404, detail="Grid directory not found for this step.")

    if filename not in ("grid_1d.pdf", "grid_2d.pdf"):
        raise HTTPException(status_code=400, detail=f"Invalid grid plot filename: {filename}")

    target = grid_dir / filename
    if not target.is_file():
        raise HTTPException(status_code=404, detail=f"{filename} not found on disk.")

    return FileResponse(
        path=str(target),
        media_type="application/pdf",
        filename=f"{step_name}_{filename}",
    )


@router.get("/{analysis_uuid}/steps/{step_name}/grid/1d")
def get_grid_1d_profiles(
    step_name: str,
    param: Optional[str] = None,
    group: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Get 1D profile likelihood curves minimizing chi-square over other parameters.
    """
    from ..services.fitting.chemex_output import (
        load_grid_file,
        get_grid_data_for_group,
        compute_1d_profiles,
        compute_grid_minimum,
        parse_output_tree,
    )
    run_dir = _locate_analysis_run_dir(analysis)
    grid_dir = _locate_step_grid_dir(run_dir, step_name)
    if not grid_dir:
        raise HTTPException(status_code=404, detail="Grid directory not found for this step.")

    res_map = _get_analysis_residue_mapping(run_dir)
    out_tree = None
    try:
        out_tree = parse_output_tree(run_dir if (run_dir / "run_info").exists() else (run_dir / "Output"))
    except Exception:
        pass
    step_res = out_tree.steps.get(step_name) if out_tree else None

    from ..services.fitting.chemex_output.grid_parser_v2 import (
        is_v2_grid_dir,
        load_v2_1d_profiles,
        load_v2_2d_surface,
    )
    if is_v2_grid_dir(grid_dir):
        profiles = load_v2_1d_profiles(grid_dir, target_param=param)
        for prof in profiles:
            prof["fitted_val"] = _lookup_fitted_param(step_res, prof["parameter"]) if step_res else None
        min_coords = {p["parameter"]: p["min_val"] for p in profiles}
        min_chi2 = min((p["min_chisqr"] for p in profiles), default=0.0)
        return sanitize_floats_for_json({
            "step_name": step_name,
            "group": group or "All Groups",
            "parameters": [p["parameter"] for p in profiles],
            "profiles": profiles,
            "min_point": {"chisqr": min_chi2, "coordinates": min_coords},
        })

    if group:
        try:
            param_names, data, resolved_group = get_grid_data_for_group(
                grid_dir, group=group, residue_mapping=res_map
            )
        except Exception as e:
            raise HTTPException(status_code=404, detail=str(e))

        profiles = compute_1d_profiles(param_names, data, target_param=param)
        min_info = compute_grid_minimum(param_names, data)

        for prof in profiles:
            prof["fitted_val"] = _lookup_fitted_param(step_res, prof["parameter"], group_str=group) if step_res else None

        return sanitize_floats_for_json({
            "step_name": step_name,
            "group": resolved_group,
            "parameters": param_names,
            "profiles": profiles,
            "min_point": min_info,
        })
    else:
        try:
            global_params, agg_data, _ = get_grid_data_for_group(
                grid_dir, group=None, residue_mapping=res_map
            )
        except Exception as e:
            raise HTTPException(status_code=404, detail=str(e))

        global_profiles = compute_1d_profiles(global_params, agg_data, target_param=param)
        global_min = compute_grid_minimum(global_params, agg_data)

        for prof in global_profiles:
            prof["fitted_val"] = _lookup_fitted_param(step_res, prof["parameter"]) if step_res else None

        all_profiles = []
        all_min_coords = dict(global_min["coordinates"])
        all_param_names = []

        # Gather per-group profiles (e.g. DW_AB for each group)
        out_files = sorted((grid_dir / "Groups").glob("*.out"))
        for f in out_files:
            g_key = f.stem
            pnames, g_data = load_grid_file(f)
            g_min = compute_grid_minimum(pnames, g_data)
            for p in pnames:
                if p not in global_params:
                    if p not in all_param_names:
                        all_param_names.append(p)
                    if not param or param.upper() in p.upper() or p.upper() in param.upper():
                        g_profs = compute_1d_profiles(pnames, g_data, target_param=p)
                        for gp in g_profs:
                            gp["fitted_val"] = _lookup_fitted_param(step_res, gp["parameter"], group_str=g_key) if step_res else None
                            all_profiles.append(gp)
                    if p in g_min["coordinates"]:
                        all_min_coords[p] = g_min["coordinates"][p]

        # Add global profiles at the end
        for gp in global_params:
            if gp not in all_param_names:
                all_param_names.append(gp)
        all_profiles.extend(global_profiles)

        combined_min_info = {
            "chisqr": global_min["chisqr"],
            "coordinates": all_min_coords,
            "point_index": global_min.get("point_index"),
        }

        return sanitize_floats_for_json({
            "step_name": step_name,
            "group": "All Groups",
            "parameters": all_param_names,
            "profiles": all_profiles,
            "min_point": combined_min_info,
        })


@router.get("/{analysis_uuid}/steps/{step_name}/grid/2d")
def get_grid_2d_surface(
    step_name: str,
    x: Optional[str] = None,
    y: Optional[str] = None,
    group: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Get 2D surface matrix of delta-chi-square and chi-square with fitted and minimum points.
    """
    from ..services.fitting.chemex_output import (
        load_grid_file,
        get_grid_data_for_group,
        compute_2d_surface,
        compute_grid_minimum,
        parse_output_tree,
    )
    run_dir = _locate_analysis_run_dir(analysis)
    grid_dir = _locate_step_grid_dir(run_dir, step_name)
    if not grid_dir:
        raise HTTPException(status_code=404, detail="Grid directory not found for this step.")

    res_map = _get_analysis_residue_mapping(run_dir)
    out_tree = None
    try:
        out_tree = parse_output_tree(run_dir if (run_dir / "run_info").exists() else (run_dir / "Output"))
    except Exception:
        pass
    step_res = out_tree.steps.get(step_name) if out_tree else None

    from ..services.fitting.chemex_output.grid_parser_v2 import is_v2_grid_dir, load_v2_2d_surface
    if is_v2_grid_dir(grid_dir):
        try:
            surf_data = load_v2_2d_surface(grid_dir, x_param=x, y_param=y)
            x_p = surf_data["x_param"]
            y_p = surf_data["y_param"]
            surf_data["fitted_point"] = {
                "x": _lookup_fitted_param(step_res, x_p) if step_res else None,
                "y": _lookup_fitted_param(step_res, y_p) if step_res else None,
            }
            surf_data["group"] = group or "All Groups"
            return sanitize_floats_for_json(surf_data)
        except Exception as e:
            raise HTTPException(status_code=404, detail=str(e))

    out_files = sorted((grid_dir / "Groups").glob("*.out"))

    # Map parameters to group stems
    all_params: list[str] = []
    group_param_map: dict[str, str] = {}
    for f in out_files:
        g_key = f.stem
        pnames, _ = load_grid_file(f)
        for p in pnames:
            if p not in all_params:
                all_params.append(p)
            group_param_map[p] = g_key

    try:
        global_params, agg_data, _ = get_grid_data_for_group(
            grid_dir, group=None, residue_mapping=res_map
        )
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))

    for gp in global_params:
        if gp not in all_params:
            all_params.append(gp)

    target_group = group
    if not target_group:
        # Check if x or y belongs to a residue group
        for p_test in (x, y):
            if p_test and p_test not in global_params:
                for p_full, g_k in group_param_map.items():
                    if p_test.strip().upper() == p_full.strip().upper():
                        target_group = g_k
                        break
                if not target_group:
                    for p_full, g_k in group_param_map.items():
                        g_tag = g_k.split("_")[-1].upper()
                        if g_tag in p_test.upper():
                            target_group = g_k
                            break
                if target_group:
                    break

    if target_group:
        try:
            param_names, data, resolved_group = get_grid_data_for_group(
                grid_dir, group=target_group, residue_mapping=res_map
            )
        except Exception as e:
            raise HTTPException(status_code=404, detail=str(e))
        avail_params = all_params if not group else param_names
    else:
        param_names = global_params
        data = agg_data
        resolved_group = "All Groups"
        avail_params = all_params

    if len(param_names) < 2:
        raise HTTPException(status_code=400, detail="Grid has fewer than 2 parameters; cannot generate 2D surface.")

    x_param = x or param_names[0]
    y_param = y or param_names[1]

    try:
        surface = compute_2d_surface(param_names, data, x_param=x_param, y_param=y_param)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    min_info = compute_grid_minimum(param_names, data)

    # Attach fitted values for x and y
    fitted_point = {"x": None, "y": None}
    try:
        out_tree = parse_output_tree(run_dir if (run_dir / "run_info").exists() else (run_dir / "Output"))
        step_res = out_tree.steps.get(step_name)
        if step_res:
            fitted_point["x"] = _lookup_fitted_param(step_res, x_param, group_str=target_group)
            fitted_point["y"] = _lookup_fitted_param(step_res, y_param, group_str=target_group)
    except Exception:
        pass

    surface["fitted_point"] = fitted_point
    surface["group"] = resolved_group
    surface["available_parameters"] = avail_params

    return sanitize_floats_for_json(surface)
