"""
Celery task to run ChemEx CEST analysis.

This module manages the full lifecycle of a ChemEx fitting job:
  1. Creates the directory structure and TOML config files
  2. Launches `chemex fit` as a subprocess
  3. Captures stdout/stderr to a log file
  4. Parses results and updates the analysis record
"""

import os
import json
import logging
import subprocess
import shutil
from datetime import datetime

from ...celery_app import celery_app
from ... import models, database
from .chemex_runner import run_chemex_job, get_chemex_image_info
from .chemex_jobs import build_fit_spec
from ..path_utils import resolve_existing_path
from .config_normalizer import normalize_chemex_config
from ..path_auth import open_beneath, open_project_file
from .config_paths import (
    check_experiment_toml,
    check_run_inputs,
    confine_config_paths,
    experiment_filename,
    output_component,
    read_experiment_toml,
)

logger = logging.getLogger(__name__)


def _write_toml(path: str, content: str):
    """Write raw TOML string content to a file."""
    with open_beneath(os.path.dirname(os.path.dirname(path)), path, "w") as f:
        f.write(content)


def _update_experiment_toml_exclusions(toml_content: str, excluded_residues: set) -> str:
    """Comment out excluded residues in [data.profiles] and uncomment active ones."""
    if not toml_content:
        return ""

    from .spin_system import SpinSystemKey
    parsed_exclusions = [SpinSystemKey.parse(str(r)) for r in excluded_residues]
    excluded_nums = {sp.res_num for sp in parsed_exclusions if sp.res_num > 0}
    excluded_canonical = {sp.canonical.upper() for sp in parsed_exclusions if sp.canonical}
    excluded_raw = {str(r).strip().upper() for r in excluded_residues}

    def is_excluded(res_str: str) -> bool:
        if res_str.upper() in excluded_raw:
            return True
        sp = SpinSystemKey.parse(res_str)
        if sp.canonical and sp.canonical.upper() in excluded_canonical:
            return True
        if sp.res_num and sp.res_num in excluded_nums:
            return True
        return False

    import re
    lines = toml_content.splitlines()
    out_lines = []
    in_profiles = False
    in_data = False

    for line in lines:
        stripped = line.strip()
        sec_m = re.match(r"^\[([A-Za-z0-9_.-]+)\]$", stripped)
        if sec_m:
            sec_name = sec_m.group(1).strip().lower()
            in_data = (sec_name == "data")
            in_profiles = (sec_name == "data.profiles")
            out_lines.append(line)
            continue

        if in_data and not in_profiles:
            path_m = re.match(r"^(\s*path\s*=\s*)(['\"])(.*?)(['\"])", line)
            if path_m:
                prefix = path_m.group(1)
                quote = path_m.group(2)
                raw_path = path_m.group(3).strip()
                if os.path.isabs(raw_path):
                    out_lines.append(f"{prefix}{quote}../Data{quote}")
                    continue

        if in_profiles:
            m = re.match(r"^(#\s*)?([A-Za-z0-9_.-]+)\s*=\s*(.+)$", stripped)
            if m:
                res_key = m.group(2).strip()
                val_part = m.group(3).strip()
                if is_excluded(res_key):
                    out_lines.append(f'# {res_key} = {val_part}')
                else:
                    out_lines.append(f'{res_key} = {val_part}')
                continue

        out_lines.append(line)

    return "\n".join(out_lines) + ("\n" if toml_content.endswith("\n") else "")


def _setup_cest_directory(run_dir: str, config: dict):
    """
    Create the ChemEx directory structure and write all config files.

    Expected config keys:
      - experiment_toml: str  (raw TOML content for the experiment file)
      - parameter_toml: str   (raw TOML content for parameters)
      - method_toml: str       (raw TOML content for methods, may be empty)
      - data_files: dict       (mapping of residue_name -> absolute path to .out file)
      - model: str             (kinetic model, default "2st")
      - include: list[int]     (residue numbers to include, optional)
      - exclude: list[int]     (residue numbers to exclude, optional)
    """
    config = confine_config_paths(normalize_chemex_config(config), run_dir)
    check_run_inputs(run_dir)
    experiments_dir = os.path.join(run_dir, "Experiments")
    experiments_dir_lower = os.path.join(run_dir, "experiments")
    parameters_dir = os.path.join(run_dir, "Parameters")
    methods_dir = os.path.join(run_dir, "Methods")
    data_dir = os.path.join(run_dir, "Data")
    data_dir_lower = os.path.join(run_dir, "data")
    output_dir = os.path.join(run_dir, "Output")

    for d in [experiments_dir, experiments_dir_lower, parameters_dir, methods_dir, data_dir, data_dir_lower, output_dir]:
        os.makedirs(d, exist_ok=True)

    # Clean up any stale or dangling symlinks in data_dir
    if os.path.exists(data_dir):
        for fname in os.listdir(data_dir):
            fpath = os.path.join(data_dir, fname)
            if os.path.islink(fpath):
                try:
                    os.remove(fpath)
                except Exception:
                    pass

    # Extract excluded residues from config
    param_cfg = config.get("parameter_config") or {}
    excluded_residues = set(
        param_cfg.get("excludedResidues", [])
        or config.get("excluded_residues", [])
        or []
    )

    # Check for multi-experiment config: generatedExperiments or experiments list
    generated_experiments = config.get("generatedExperiments", []) or config.get("experiments", [])
    if isinstance(generated_experiments, list) and len(generated_experiments) > 0:
        # Clear existing toml files in experiments_dir to avoid mixing stale runs
        if os.path.exists(experiments_dir):
            for f in os.listdir(experiments_dir):
                if f.endswith(".toml"):
                    try:
                        os.remove(os.path.join(experiments_dir, f))
                    except Exception:
                        pass
        for i, exp_entry in enumerate(generated_experiments):
            fname = experiment_filename(exp_entry, i)
            exp_toml = read_experiment_toml(exp_entry, run_dir, i) if isinstance(exp_entry, dict) else str(exp_entry)
            exp_toml = _update_experiment_toml_exclusions(exp_toml, excluded_residues)
            check_experiment_toml(exp_toml, run_dir)
            _write_toml(os.path.join(experiments_dir, fname), exp_toml)
    else:
        # Fallback to singular experiment_toml if provided
        exp_toml = config.get("experiment_toml", "")
        if exp_toml:
            exp_toml = _update_experiment_toml_exclusions(exp_toml, excluded_residues)
            check_experiment_toml(exp_toml, run_dir)
            _write_toml(os.path.join(experiments_dir, "cest_15n.toml"), exp_toml)

    # Clean parameters_dir of existing .toml files to avoid mixing stale/output files
    if os.path.exists(parameters_dir):
        for f in os.listdir(parameters_dir):
            if f.endswith(".toml"):
                try:
                    os.remove(os.path.join(parameters_dir, f))
                except Exception:
                    pass

    # Clean methods_dir of existing .toml files
    if os.path.exists(methods_dir):
        for f in os.listdir(methods_dir):
            if f.endswith(".toml"):
                try:
                    os.remove(os.path.join(methods_dir, f))
                except Exception:
                    pass

    # Write parameter TOML
    parameter_toml = config.get("parameter_toml", "")
    if parameter_toml:
        _write_toml(os.path.join(parameters_dir, "parameters.toml"), parameter_toml)

    # Write method TOML (optional)
    method_toml = config.get("method_toml", "")
    if method_toml.strip():
        _write_toml(os.path.join(methods_dir, "method.toml"), method_toml)

    # Symlink or copy data files into Data/ directory safely
    data_files = config.get("data_files", {})
    for residue_name, src_path in data_files.items():
        actual_src = resolve_existing_path(src_path, run_dir) or src_path
        if os.path.exists(actual_src):
            dest = os.path.join(data_dir, os.path.basename(actual_src))
            if os.path.lexists(dest):
                try:
                    os.remove(dest)
                except Exception:
                    pass
            try:
                rel_src = os.path.relpath(actual_src, data_dir)
                os.symlink(rel_src, dest)
            except Exception:
                try:
                    shutil.copy2(actual_src, dest)
                except Exception as ce:
                    logger.warning(f"Failed to copy data file {actual_src} to {dest}: {ce}")

    return {
        "experiments_dir": experiments_dir,
        "parameters_dir": parameters_dir,
        "methods_dir": methods_dir,
        "data_dir": data_dir,
        "output_dir": output_dir,
    }


def _backup_output_directory(run_dir: str):
    """Backup any existing Output, results bundle, results.json, and chemex.log."""
    output_dir = os.path.join(run_dir, "Output")
    output_bak = os.path.join(run_dir, "Output_bak")

    bundle_dir = os.path.join(run_dir, "results")
    bundle_bak = os.path.join(run_dir, "results_bak")
    
    results_path = os.path.join(run_dir, "results.json")
    results_bak = os.path.join(run_dir, "results_bak.json")
    
    log_path = os.path.join(run_dir, "chemex.log")
    log_bak = os.path.join(run_dir, "chemex_bak.log")

    # Invalidate results bundle fingerprint cache
    try:
        from ..results_bundle.fingerprint import invalidate_fingerprint_cache
        invalidate_fingerprint_cache(run_dir)
    except Exception:
        pass

    # Backup results bundle directory
    if os.path.exists(bundle_dir):
        try:
            if os.path.exists(bundle_bak):
                shutil.rmtree(bundle_bak, ignore_errors=True)
            shutil.move(bundle_dir, bundle_bak)
        except Exception as e:
            logger.warning(f"Failed to backup results bundle directory: {e}")

    # Backup Output folder
    if os.path.exists(output_dir):
        try:
            if os.path.exists(output_bak):
                shutil.rmtree(output_bak, ignore_errors=True)
            shutil.move(output_dir, output_bak)
        except Exception as e:
            logger.warning(f"Failed to backup Output directory: {e}")

    # Backup results.json
    if os.path.exists(results_path):
        try:
            if os.path.exists(results_bak):
                os.remove(results_bak)
            shutil.move(results_path, results_bak)
        except Exception as e:
            logger.warning(f"Failed to backup results.json: {e}")
        if os.path.exists(results_path):
            try:
                os.remove(results_path)
            except Exception:
                pass

    # Backup chemex.log
    if os.path.exists(log_path):
        try:
            if os.path.exists(log_bak):
                os.remove(log_bak)
            shutil.copy2(log_path, log_bak)
        except Exception as e:
            logger.warning(f"Failed to backup chemex.log: {e}")

    # Remove stale progress.json
    progress_path = os.path.join(run_dir, "progress.json")
    if os.path.exists(progress_path):
        try:
            os.remove(progress_path)
        except Exception:
            pass






def parse_individual_plot(filepath):
    """Parse a plot file that lacks [residue] headers (simple XY format)."""
    import math
    pts = {"x": [], "y": [], "y_err": []}
    try:
        with open(filepath, "r") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or line.startswith("["):
                    continue
                parts = line.split()
                if len(parts) >= 2:
                    try:
                        x_val = float(parts[0])
                        y_val = float(parts[1])
                        y_err = float(parts[2]) if len(parts) >= 3 else 0.0
                        if math.isinf(x_val) or math.isnan(x_val):
                            continue
                        if math.isinf(y_val) or math.isnan(y_val):
                            continue
                        if math.isinf(y_err) or math.isnan(y_err):
                            y_err = 0.0
                        pts["x"].append(x_val)
                        pts["y"].append(y_val)
                        pts["y_err"].append(y_err)
                    except (ValueError, IndexError):
                        continue
    except Exception:
        pass
    return pts



def _parse_chemex_output(output_dir: str) -> dict:
    """
    Parse ChemEx output tree using the conforming chemex_output protocol parser (§1.1–§1.13).
    Returns a step-aware, typed dictionary with backward-compatible global/residues access.
    """
    from .chemex_output import parse_output_tree

    target_dir = os.path.join(output_dir, "Output") if os.path.isdir(os.path.join(output_dir, "Output")) else output_dir
    run_res = parse_output_tree(target_dir)

    primary_step = run_res.primary_step
    if primary_step is None and run_res.step_order:
        primary_step = run_res.steps.get(run_res.step_order[-1])

    global_dict: dict = {}
    residues_dict: dict = {}

    if primary_step is not None:
        # Populate globals with both lower and upper case keys for compatibility
        for g_key, g_val in primary_step.globals.items():
            k_lower = g_key.lower()
            global_dict[k_lower] = g_val.value
            global_dict[g_key] = g_val.value
            if g_val.has_stderr and g_val.stderr is not None:
                global_dict[f"{k_lower}_err"] = g_val.stderr
                global_dict[f"{g_key}_err"] = g_val.stderr

        if primary_step.statistics is not None:
            st = primary_step.statistics
            global_dict["chisqr"] = st.chisqr
            global_dict["chi2"] = st.chisqr
            global_dict["redchi"] = st.redchi
            global_dict["chi2_red"] = st.redchi
            global_dict["ndata"] = st.ndata
            global_dict["nvarys"] = st.nvarys
            global_dict["pvalue"] = st.pvalue
            global_dict["ks_pvalue"] = st.ks_pvalue
            global_dict["aic"] = st.aic
            global_dict["bic"] = st.bic

        # Populate residues
        for res_key, res_model in primary_step.residues.items():
            params: dict = {}
            for p_sec, p_val in res_model.parameters.items():
                sec_name = p_sec.lower().strip().strip('"')
                params[sec_name] = p_val.value
                if p_val.has_stderr and p_val.stderr is not None:
                    params[f"{sec_name}_err"] = p_val.stderr

            if res_model.cs_a is not None:
                params["cs_a"] = res_model.cs_a.value
                if res_model.cs_a.has_stderr and res_model.cs_a.stderr is not None:
                    params["cs_a_err"] = res_model.cs_a.stderr
            if res_model.cs_b is not None:
                params["cs_b"] = res_model.cs_b.value
                if res_model.cs_b.has_stderr and res_model.cs_b.stderr is not None:
                    params["cs_b_err"] = res_model.cs_b.stderr
            if res_model.dw_ab is not None:
                params["dw_ab"] = res_model.dw_ab.value
                params["dw"] = res_model.dw_ab.value
                if res_model.dw_ab.has_stderr and res_model.dw_ab.stderr is not None:
                    params["dw_ab_err"] = res_model.dw_ab.stderr
            if res_model.r1_a is not None:
                params["r1_a"] = res_model.r1_a.value
                if res_model.r1_a.has_stderr and res_model.r1_a.stderr is not None:
                    params["r1_a_err"] = res_model.r1_a.stderr
            if res_model.r2_a is not None:
                params["r2_a"] = res_model.r2_a.value
                if res_model.r2_a.has_stderr and res_model.r2_a.stderr is not None:
                    params["r2_a_err"] = res_model.r2_a.stderr
            if res_model.r2_b is not None:
                params["r2_b"] = res_model.r2_b.value
                if res_model.r2_b.has_stderr and res_model.r2_b.stderr is not None:
                    params["r2_b_err"] = res_model.r2_b.stderr
            if res_model.kex_ab is not None:
                params["kex_ab"] = res_model.kex_ab.value
                if res_model.kex_ab.has_stderr and res_model.kex_ab.stderr is not None:
                    params["kex_ab_err"] = res_model.kex_ab.stderr
            if res_model.pb is not None:
                params["pb"] = res_model.pb.value
                if res_model.pb.has_stderr and res_model.pb.stderr is not None:
                    params["pb_err"] = res_model.pb.stderr
            if res_model.kab is not None:
                params["kab"] = res_model.kab.value
                if res_model.kab.has_stderr and res_model.kab.stderr is not None:
                    params["kab_err"] = res_model.kab.stderr
            if res_model.kba is not None:
                params["kba"] = res_model.kba.value
                if res_model.kba.has_stderr and res_model.kba.stderr is not None:
                    params["kba_err"] = res_model.kba.stderr
            if res_model.tau_b is not None:
                params["tau_b"] = res_model.tau_b.value
                if res_model.tau_b.has_stderr and res_model.tau_b.stderr is not None:
                    params["tau_b_err"] = res_model.tau_b.stderr

            if res_model.chi2 is not None:
                params["chi2"] = res_model.chi2
            elif global_dict.get("chi2"):
                params["chi2"] = global_dict["chi2"]

            if res_model.chi2_red is not None:
                params["chi2_red"] = res_model.chi2_red
            elif global_dict.get("chi2_red"):
                params["chi2_red"] = global_dict["chi2_red"]

            residues_dict[res_key] = {
                "parameters": params,
                "experiments": res_model.experiments,
                "chi2": res_model.chi2,
                "chi2_red": res_model.chi2_red,
                "ndata": res_model.ndata,
                "nvarys": res_model.nvarys,
            }

    output_files: list[str] = []
    if os.path.exists(output_dir):
        for root_dir, _, files in os.walk(output_dir):
            for f in files:
                output_files.append(os.path.relpath(os.path.join(root_dir, f), output_dir))

    return {
        "global": global_dict,
        "residues": residues_dict,
        "steps": {sname: s.model_dump(mode="json") for sname, s in run_res.steps.items()},
        "step_order": run_res.step_order,
        "is_multi_step": run_res.is_multi_step,
        "primary_step": primary_step.name if primary_step else "",
        "state": run_res.state.value if hasattr(run_res.state, "value") else str(run_res.state),
        "is_provisional": run_res.is_provisional,
        "can_continue_fit": run_res.can_continue_fit,
        "continue_explanation": run_res.continue_explanation,
        "restart_file_path": run_res.restart_file_path,
        "provenance": run_res.provenance.model_dump(mode="json") if run_res.provenance else None,
        "outcome": run_res.outcome.model_dump(mode="json") if run_res.outcome else None,
        "warnings": [w.model_dump(mode="json") for w in run_res.warnings],
        "output_files": output_files,
        "fit_mode": "global",
    }


@celery_app.task(bind=True)
def run_cest_analysis_task(self, analysis_uuid: str, config: dict):
    """
    Celery task to run a ChemEx CEST fitting job.
    Supports Global (all residues together) or Individual (one run per residue) fitting.
    """
    db = next(database.get_db())
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid
    ).first()

    if not analysis:
        logger.error(f"CEST Analysis {analysis_uuid} not found")
        return

    task_id = self.request.id if self.request else None
    from ..path_auth import PathAuthError, PathCapability, authorize_analysis_task, authorize_path

    try:
        auth_ctx = authorize_analysis_task(db, analysis, require_write=True, task_id=task_id)
        analysis.project._path_auth_ctx = auth_ctx
        for df_path in (config.get("data_files") or {}).values():
            if df_path:
                authorize_path(
                    auth_ctx,
                    str(df_path),
                    PathCapability.READ,
                    base_dir=analysis.project.local_directory_path,
                    db=db,
                )
    except PathAuthError as exc:
        logger.warning("CEST task %s denied: %s", analysis_uuid, exc.internal_reason)
        analysis.status = "FAILED"
        analysis.error_message = exc.user_message
        analysis.completed_at = datetime.utcnow()
        db.commit()
        db.close()
        return

    analysis.status = "RUNNING"
    analysis.cancel_requested = False
    analysis.completed_at = None
    analysis.error_message = None
    analysis.celery_task_id = task_id

    # Record ChemEx container image digest and version
    digest, ver = get_chemex_image_info()
    if digest:
        analysis.chemex_image_digest = digest
    if ver:
        analysis.chemex_version = ver

    db.commit()

    try:
        project = analysis.project
        run_dir = os.path.join(
            project.local_directory_path, "cest_fitting", analysis.analysis_uuid
        )
        os.makedirs(run_dir, exist_ok=True)
        check_run_inputs(run_dir)

        log_path = os.path.join(run_dir, "chemex.log")
        results_path = os.path.join(run_dir, "results.json")

        analysis.log_path = log_path
        analysis.results_path = results_path
        db.commit()

        # Backup existing results before creating new ones
        _backup_output_directory(run_dir)

        # Setup directory structure and write config files
        dirs = _setup_cest_directory(run_dir, config)
        
        fit_mode = config.get("fit_mode", "global")
        
        # Determine residues to fit
        include_list = config.get("include", [])
        if fit_mode == "individual":
            # Extract set of residues from data_files or include list
            if include_list:
                # Standardize to {num}N format
                residues_to_fit = [str(r) + "N" if str(r).isdigit() else str(r) for r in include_list]
            else:
                data_files = config.get("data_files", {})
                residues_to_fit = sorted(list(set(k.split(":")[0] for k in data_files.keys())))
        else:
            residues_to_fit = [None] # Single global run

        # Clear/Create log file
        with open_project_file(analysis.project, log_path, "w") as log_file:
            log_file.write(f"CEST Analysis Started: {datetime.now().isoformat()}\n")
            log_file.write(f"Fit Mode: {fit_mode.upper()}\n")
            if analysis.chemex_image_digest:
                log_file.write(f"ChemEx Image Digest: {analysis.chemex_image_digest}\n")
            if analysis.chemex_version:
                log_file.write(f"ChemEx Version: {analysis.chemex_version}\n")
            log_file.write("=" * 60 + "\n\n")

        for idx, residue in enumerate(residues_to_fit):
            run_config = config.copy()
            output_dir = dirs["output_dir"]
            
            if fit_mode == "individual" and residue:
                run_config["include"] = [residue]
                output_dir = os.path.join(dirs["output_dir"], output_component(residue))
                os.makedirs(output_dir, exist_ok=True)
                
                with open_project_file(analysis.project, log_path, "a") as log_file:
                    log_file.write(f"\n--- Fitting Residue {idx+1}/{len(residues_to_fit)}: {residue} ---\n")

            # Build spec
            run_spec = build_fit_spec(dirs, run_config, job_dir=run_dir)
            if fit_mode == "individual" and residue:
                run_spec.output_dir = f"Output/{residue}"

            # Run ChemEx via ephemeral container/local runner
            return_code = run_chemex_job(
                job_id=analysis_uuid,
                work_dir=run_dir,
                spec=run_spec,
                log_file=log_path,
            )

            # Check for cancellation (SIGINT=130, SIGKILL=137, SIGTERM=143)
            if return_code in (130, 137, 143):
                logger.info(f"CEST Analysis {analysis_uuid} was cancelled by user (exit code {return_code})")
                analysis.status = "CANCELLED"
                analysis.error_message = "Cancelled by user"
                analysis.completed_at = datetime.now()
                db.commit()
                return

            if return_code != 0 and fit_mode == "global":
                raise RuntimeError(f"ChemEx exited with return code {return_code}. Check logs.")

        # Finalize
        with open_project_file(analysis.project, log_path, "a") as log_file:
            log_file.write(f"\n{'=' * 60}\n")
            log_file.write(f"Completed at: {datetime.now().isoformat()}\n")

        # Ingest results bundle and chain artifact prebuilding
        try:
            from celery import chain
            from app.services.results_bundle.tasks import ingest_results_task, prebuild_artifacts_task

            chain(
                ingest_results_task.si(analysis_uuid),
                prebuild_artifacts_task.si(analysis_uuid),
            ).apply_async()
        except Exception as queue_exc:
            logger.warning(f"Could not queue ingest chain for {analysis_uuid}, executing directly: {queue_exc}")
            from app.services.results_bundle.ingest import ingest_results
            meta = ingest_results(
                run_dir=run_dir,
                analysis_uuid=analysis_uuid,
                chemex_version=analysis.chemex_version,
                analysis_name=analysis.name,
                analysis_type=analysis.analysis_type or "CEST",
            )
            analysis.status = "COMPLETED"
            analysis.bundle_status = "VALID"
            analysis.summary_redchi = meta.get("summary_redchi")
            analysis.summary_n_residues = meta.get("summary_n_residues")
            analysis.completed_at = datetime.now()
            db.commit()

    except Exception as e:
        logger.exception(f"CEST Analysis {analysis_uuid} failed")
        analysis.status = "FAILED"
        analysis.error_message = str(e)
        if analysis.log_path:
            try:
                with open_project_file(analysis.project, analysis.log_path, "a") as f:
                    f.write(f"\n\nERROR: {str(e)}\n")
            except Exception:
                pass
        db.commit()
    finally:
        pid_file = os.path.join(run_dir, "chemex.pid") if 'run_dir' in locals() else None
        if pid_file and os.path.exists(pid_file):
            try:
                os.remove(pid_file)
            except Exception:
                pass
        db.close()
