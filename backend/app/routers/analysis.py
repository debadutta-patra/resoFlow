from ..services.fitting.experiments.cest_builder import build_cest_experiment
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session, object_session
from typing import List, Optional, Tuple, Dict, Any
import os
import re
import json
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
import logging

from .. import models, schemas, database, security

logger = logging.getLogger(__name__)
from ..services.path_auth import (
    PathAuthContext,
    PathAuthError,
    PathCapability,
    authorize_path,
    build_path_auth_context,
    copy_beneath,
    open_project_file,
    safe_delete_tree,
    validate_clean_child_name,
)
from ..services.path_utils import resolve_existing_path
from ..services.fitting.relaxation import (
    get_relaxation_times,
    validate_relaxation_spectrum,
    extract_peak_intensities_from_results,
    fit_exponential_decay,
)
from ..services.fitting.relaxation_tasks import run_relaxation_analysis_task
from ..services.fitting.sdm_runner import NOE_THRESHOLD_UNSET, stored_noe_threshold
from .deps import (
    authorized_run_dir,
    authorize_or_http,
    bind_auth_context,
    get_project,
    get_analysis,
    get_project_spectra_or_400,
    raise_for_path_error,
    require_project_dir,
)
from ..celery_app import celery_app
from ..services.fitting.cest_report import generate_cest_pdf_report
from ..services.fitting.cest_tasks import _update_experiment_toml_exclusions
from ..services.inspection.cest_sources import sync_masks_into_experiments, write_experiment_tomls
from ..services.fitting.param_catalog import method_parameters_response
from ..services.fitting.config_normalizer import merge_chemex_config, normalize_chemex_config
from ..services.fitting.config_paths import confine_config_paths, read_experiment_toml, data_file_allowed
from ..services.fitting.run_dirs import chemex_run_dir, load_chemex_config
from fastapi.responses import StreamingResponse, HTMLResponse, JSONResponse, FileResponse, Response
from ..services.processing.records import spectra_processing
from ..services.reporting.model import build_report_model
from ..services.reporting.render import render_html, render_pdf
from ..services.reporting.report_generator import generate_modern_pdf_report
from ..services.reporting.tasks import generate_report_pdf_task, export_plots_zip_task
from ..services.reporting.plot_styles import PALETTE_METADATA
from ..services.export.plot_export import export_all_plots_zip
from ..services.export.zip_export import generate_export_token, verify_export_token

from ..services.analysis_paths import (
    get_analysis_run_dir as _get_analysis_run_dir,
    locate_analysis_run_dir as _locate_analysis_run_dir,
)
from ..services.json_utils import sanitize_floats_for_json

router = APIRouter(prefix="/api/projects/{project_uuid}/analysis", tags=["analysis"])
analysis_report_router = APIRouter(prefix="/analysis", tags=["analysis-report"])


@router.post("", response_model=schemas.Analysis)
def create_analysis(
    analysis_data: schemas.AnalysisCreate,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db)
):
    
    analysis_uuid = str(uuid.uuid4())
    new_analysis = models.Analysis(
        analysis_uuid=analysis_uuid,
        name=analysis_data.name,
        analysis_type=analysis_data.analysis_type,
        project_id=project.id,
        status="PENDING"
    )
    db.add(new_analysis)
    db.commit()
    db.refresh(new_analysis)
    return new_analysis

@router.get("", response_model=List[schemas.Analysis])
def list_analyses(
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db)
):
    
    return project.analyses

@router.get("/{analysis_uuid}", response_model=schemas.Analysis)
def get_analysis_info(
    analysis: models.Analysis = Depends(get_analysis)
):
    return analysis

@router.put("/{analysis_uuid}", response_model=schemas.Analysis)
def update_analysis(
    analysis_update: schemas.AnalysisUpdate,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db)
):
    
    update_data = analysis_update.dict(exclude_unset=True)
    for key, value in update_data.items():
        setattr(analysis, key, value)
    
    if "parameters" in update_data:
        try:
            run_dir = _get_analysis_run_dir(analysis)
            if os.path.isdir(run_dir):
                for fname in os.listdir(run_dir):
                    if fname.startswith("report") and fname.endswith(".pdf"):
                        try:
                            os.remove(os.path.join(run_dir, fname))
                        except Exception:
                            pass
        except Exception:
            pass

    db.commit()
    db.refresh(analysis)
    return analysis


@router.post("/{analysis_uuid}/continue", response_model=schemas.Analysis)
def continue_from_run(
    analysis: models.Analysis = Depends(get_analysis),
    name: Optional[str] = None,
    db: Session = Depends(database.get_db),
):
    """Create a new analysis initialized from <source>/run_info/restart.toml."""
    source_dir = _locate_analysis_run_dir(analysis)
    restart_toml = source_dir / "run_info" / "restart.toml"
    if not restart_toml.exists():
        restart_toml = source_dir / "Output" / "run_info" / "restart.toml"

    if not restart_toml.exists():
        raise HTTPException(
            status_code=400,
            detail=f"No restart.toml found in {source_dir}. Source run must have completed or created a checkpoint.",
        )

    new_uuid = str(uuid.uuid4())
    new_name = name or f"{analysis.name} (continued)"

    new_analysis = models.Analysis(
        analysis_uuid=new_uuid,
        name=new_name,
        analysis_type=analysis.analysis_type,
        project_id=analysis.project_id,
        status="PENDING",
        parameters=analysis.parameters,
        use_height=analysis.use_height,
    )
    if hasattr(analysis, "spectra"):
        new_analysis.spectra = list(analysis.spectra)

    db.add(new_analysis)
    db.commit()
    db.refresh(new_analysis)

    new_run_dir = _locate_analysis_run_dir(new_analysis)
    project_dir = analysis.project.local_directory_path
    new_run_dir.mkdir(parents=True, exist_ok=True)

    # 1. Copy Experiments and Data
    if (source_dir / "Experiments").exists():
        copy_beneath(project_dir, source_dir / "Experiments", new_run_dir / "Experiments")
    if (source_dir / "Data").exists():
        copy_beneath(project_dir, source_dir / "Data", new_run_dir / "Data")

    # 2. Copy Methods
    if (source_dir / "Methods").exists():
        copy_beneath(project_dir, source_dir / "Methods", new_run_dir / "Methods")

    # 3. Parameters: copy restart.toml as parameters.toml
    new_param_dir = new_run_dir / "Parameters"
    new_param_dir.mkdir(parents=True, exist_ok=True)
    copy_beneath(project_dir, restart_toml, new_param_dir / "parameters.toml")

    # 4. Copy config.json if exists
    if (source_dir / "config.json").exists():
        try:
            copy_beneath(project_dir, source_dir / "config.json", new_run_dir / "config.json")
        except Exception:
            pass

    return new_analysis

@router.put("/{analysis_uuid}/spectra")
def update_analysis_spectra(
    spectrum_ids: List[int],
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db)
):
    spectra = get_project_spectra_or_400(db, analysis.project_id, spectrum_ids)
    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        base_dir = analysis.project.local_directory_path if analysis.project else None
        for spec in spectra:
            for f in ("file_path", "results_json_path", "vdlist_path", "vclist_path", "f3list_path"):
                val = getattr(spec, f, None)
                if val:
                    authorize_or_http(ctx, val, PathCapability.READ, base_dir=base_dir, db=db)
    analysis.spectra = spectra
    db.commit()
    return {"message": "Analysis spectra updated"}

@router.post("/{analysis_uuid}/run")
def run_analysis(
    request: schemas.AnalysisRunRequest,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db)
):
    spectra = get_project_spectra_or_400(db, analysis.project_id, request.spectrum_ids)
    if not spectra:
        raise HTTPException(status_code=400, detail="No valid spectra selected")

    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(analysis.project, ctx, PathCapability.WRITE, db=db)
        base_dir = analysis.project.local_directory_path
        for spec in spectra:
            for f in ("file_path", "results_json_path", "vdlist_path", "vclist_path", "f3list_path"):
                val = getattr(spec, f, None)
                if val:
                    authorize_or_http(ctx, val, PathCapability.READ, base_dir=base_dir, db=db)

    # Link spectra to analysis
    analysis.spectra = spectra

    # Pre-run validation for relaxation analyses
    atype = (analysis.analysis_type or "").upper()
    if atype in ["R1", "R2", "T1", "T2", "HETNOE"]:
        first_s = spectra[0]
        ref_peak_path = resolve_existing_path(first_s.results_json_path)
        if not ref_peak_path or not os.path.exists(ref_peak_path):
            raise HTTPException(
                status_code=400,
                detail=f"Spectrum '{first_s.name}' must have completed peak fitting before running relaxation analysis."
            )

        if atype != "HETNOE":
            validation_errors = []
            for s in spectra:
                err = validate_relaxation_spectrum(s, atype)
                if err:
                    validation_errors.append(err)
            if validation_errors:
                err_detail = "Cannot start analysis: " + " ".join(validation_errors)
                analysis.error_message = err_detail
                db.commit()
                raise HTTPException(
                    status_code=400,
                    detail=err_detail
                )

    # Store workers and noise/uncertainty parameters
    params = json.loads(analysis.parameters) if analysis.parameters else {}
    params['workers'] = request.workers
    if getattr(request, 'noise_model', None):
        params['noise_model'] = request.noise_model
    if getattr(request, 'uncertainty_method', None):
        params['uncertainty_method'] = request.uncertainty_method
    if getattr(request, 'n_samples', None):
        params['n_samples'] = request.n_samples
    if getattr(request, 'seed', None) is not None:
        params['seed'] = request.seed
    # Store even when empty: clearing every exclusion must clear the stored
    # list, which a truthiness check would keep alive from the previous run.
    if getattr(request, 'excluded_planes', None) is not None:
        params['excluded_planes'] = request.excluded_planes
    if getattr(request, 'excluded_residues', None) is not None:
        params['excludedResidues'] = request.excluded_residues
    analysis.parameters = json.dumps(params)
    
    analysis.status = "RUNNING"
    analysis.cancel_requested = False
    analysis.error_message = None
    db.commit()

    # Create job directory
    project = analysis.project
    folder_name = f"{analysis.analysis_type.lower()}_fitting"
    run_dir = os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid)
    os.makedirs(run_dir, exist_ok=True)
    analysis.log_path = os.path.join(run_dir, "analysis.log")
    
    # Clean up stale progress.json from prior run
    stale_progress = os.path.join(run_dir, "progress.json")
    if os.path.exists(stale_progress):
        try:
            os.remove(stale_progress)
        except OSError:
            pass

    # Initialize / clear log
    try:
        with open_project_file(analysis.project, analysis.log_path, "w") as f:
            f.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Analysis queued: {analysis.name} (UUID: {analysis.analysis_uuid})\n")
    except Exception:
        pass

    # Backup existing results before rerun
    results_path = os.path.join(run_dir, "results.json")
    if os.path.exists(results_path):
        import shutil
        bak_path = results_path.replace(".json", "_bak.json")
        try:
            shutil.move(results_path, bak_path)
            # Also backup log
            log_path = analysis.log_path
            if os.path.exists(log_path):
                shutil.copy(log_path, log_path.replace(".log", "_bak.log"))
        except Exception as e:
            print(f"Warning: Could not create backup: {e}")

    analysis.results_path = results_path
    db.commit()

    # Dispatch Celery task
    run_relaxation_analysis_task.delay(analysis.analysis_uuid, request.spectrum_ids, request.workers)
    
    return {"message": "Analysis started", "analysis_uuid": analysis.analysis_uuid}


@router.get("/{analysis_uuid}/logs")
def get_analysis_logs(
    analysis: models.Analysis = Depends(get_analysis),
):
    """Return live log content, status, error message, and progress state for the analysis."""
    ctx = getattr(analysis, "_path_auth_ctx", None)
    log_file = None
    if analysis.log_path:
        if ctx is not None:
            log_file = authorize_or_http(ctx, analysis.log_path, PathCapability.READ).str_path
        else:
            log_file = resolve_existing_path(analysis.log_path)
    progress_data = None

    # Check progress.json from log dir or run dir
    candidate_dirs = []
    if log_file:
        candidate_dirs.append(os.path.dirname(log_file))
    candidate_dirs.append(_get_analysis_run_dir(analysis))

    for c_dir in candidate_dirs:
        p_file = os.path.join(c_dir, "progress.json")
        if os.path.exists(p_file):
            try:
                with open_project_file(analysis.project, p_file, "r", encoding="utf-8") as pf:
                    progress_data = json.load(pf)
                break
            except Exception:
                pass

    if analysis and analysis.status in ("COMPLETED", "FAILED", "CANCELLED"):
        progress_data = None

    if not log_file or not os.path.exists(log_file):
        return {
            "logs": "",
            "status": analysis.status if analysis else "PENDING",
            "error_message": getattr(analysis, "error_message", None),
            "progress": progress_data
        }

    try:
        file_size = os.path.getsize(log_file)
        if file_size > 500 * 1024:
            with open_project_file(analysis.project, log_file, "rb") as f:
                f.seek(-250 * 1024, os.SEEK_END)
                raw = f.read()
                first_nl = raw.find(b"\n")
                if first_nl != -1:
                    raw = raw[first_nl + 1 :]
                logs = "[... earlier log lines truncated for performance ...]\n" + raw.decode("utf-8", errors="replace")
        else:
            with open_project_file(analysis.project, log_file, "r", errors="replace") as f:
                logs = f.read()
    except Exception:
        logs = ""

    return {
        "logs": logs,
        "status": analysis.status,
        "error_message": getattr(analysis, "error_message", None),
        "progress": progress_data
    }

@router.get("/{analysis_uuid}/results")
def get_analysis_results(
    request: Request,
    response: Response,
    analysis: models.Analysis = Depends(get_analysis)
):
    if analysis.status in ["RUNNING", "PENDING", "CANCELLING"]:
        return {"status": analysis.status, "results": None}

    if analysis.status in ["FAILED", "CANCELLED"]:
        return {"status": analysis.status, "error_message": analysis.error_message, "results": None}

    run_dir = _get_analysis_run_dir(analysis)
    from ..services.results_bundle import store, is_bundle_valid
    from ..services.results_bundle.tasks import ingest_results_task

    ingest_failed = analysis.status == "COMPLETED_WITH_ERRORS" and analysis.bundle_status == "ERROR"

    # 1. If valid bundle exists, serve directly from bundle with ETag
    if run_dir and os.path.exists(run_dir) and is_bundle_valid(run_dir):
        if ingest_failed:
            # A concurrent ingest built the bundle after this one failed; re-ingest reuses it and clears the error.
            try:
                ingest_results_task.delay(analysis.analysis_uuid)
            except Exception as q_exc:
                logger.debug("Could not queue ingest retry: %s", q_exc)
        etag = store.get_etag(run_dir)
        response.headers["ETag"] = etag
        inm = request.headers.get("if-none-match")
        if inm and inm.strip() == etag:
            return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})

        results = store.get_summary(run_dir)
        config_name = "cpmg_config.json" if analysis.analysis_type.upper() == "CPMG" else "config.json"
        config_path = os.path.join(run_dir, config_name)
        residue_mapping = {}
        if os.path.exists(config_path):
            try:
                with open_project_file(analysis.project, config_path, "r") as cf:
                    config = json.load(cf)
                    residue_mapping = config.get("residue_mapping", {})
            except Exception:
                pass

        if isinstance(results, dict):
            results["residue_mapping"] = residue_mapping

        return JSONResponse(
            content={"status": analysis.status, "results": sanitize_floats_for_json(results)},
            headers={"ETag": etag},
        )

    # 2. Lazy migration fallback: bundle missing or stale for completed runs
    # Parse raw tree once, return results, and enqueue background ingest
    if (
        (analysis.status == "COMPLETED" or ingest_failed)
        and run_dir
        and os.path.exists(run_dir)
        and analysis.analysis_type
        and analysis.analysis_type.lower() in ["cest", "15n-cest", "cpmg", "exchange"]
    ):
        try:
            from ..services.fitting.cest_tasks import _parse_chemex_output
            parsed = _parse_chemex_output(run_dir)
            if parsed and parsed.get("residues"):
                results_data = {
                    "analysis_uuid": analysis.analysis_uuid,
                    "timestamp": datetime.now().isoformat(),
                    "fit_mode": parsed.get("fit_mode", "global"),
                    **parsed
                }
                config_name = "cpmg_config.json" if analysis.analysis_type.upper() == "CPMG" else "config.json"
                config_path = os.path.join(run_dir, config_name)
                residue_mapping = {}
                if os.path.exists(config_path):
                    try:
                        with open_project_file(analysis.project, config_path, "r") as cf:
                            config = json.load(cf)
                            residue_mapping = config.get("residue_mapping", {})
                    except Exception:
                        pass
                results_data["residue_mapping"] = residue_mapping

                # Enqueue background migration
                try:
                    ingest_results_task.delay(analysis.analysis_uuid)
                except Exception as q_exc:
                    logger.debug("Could not queue background ingest migration: %s", q_exc)

                return {"status": analysis.status, "results": sanitize_floats_for_json(results_data)}
        except Exception as e:
            logger.warning(f"Error parsing raw analysis results fallback: {e}")

    if not analysis.results_path or not os.path.exists(analysis.results_path):
        return {"status": analysis.status, "results": None}
        
    with open_project_file(analysis.project, analysis.results_path, "r") as f:
        results = json.load(f)
        
    config_name = "cpmg_config.json" if analysis.analysis_type.upper() == "CPMG" else "config.json"
    config_path = os.path.join(run_dir, config_name)
    residue_mapping = {}
    if os.path.exists(config_path):
        try:
            with open_project_file(analysis.project, config_path, "r") as cf:
                config = json.load(cf)
                residue_mapping = config.get("residue_mapping", {})
        except Exception:
            pass

    if isinstance(results, dict):
        results["residue_mapping"] = residue_mapping
        
    return {"status": analysis.status, "results": sanitize_floats_for_json(results)}


@router.get("/{analysis_uuid}/results/summary")
def get_analysis_results_summary(
    request: Request,
    response: Response,
    analysis: models.Analysis = Depends(get_analysis)
):
    """Serve eager summary payload (< 200 kB) with ETag support."""
    if analysis.status in ["RUNNING", "PENDING", "CANCELLING"]:
        raise HTTPException(status_code=409, detail="Analysis is currently running")
    if analysis.status in ["FAILED", "CANCELLED"]:
        raise HTTPException(status_code=400, detail="Analysis failed; results unavailable")

    run_dir = _get_analysis_run_dir(analysis)
    if not run_dir or not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")

    from ..services.results_bundle import store, is_bundle_valid
    from ..services.results_bundle.tasks import ingest_results_task

    if not is_bundle_valid(run_dir):
        if analysis.status != "COMPLETED":
            raise HTTPException(status_code=404, detail="Results bundle not available")
        try:
            from ..services.results_bundle.ingest import ingest_results
            ingest_results(run_dir, analysis_uuid=analysis.analysis_uuid, chemex_version=analysis.chemex_version, analysis_name=analysis.name, analysis_type=analysis.analysis_type or "CEST")
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to generate summary: {e}")

    etag = store.get_etag(run_dir)
    inm = request.headers.get("if-none-match")
    if inm and inm.strip() == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})

    summary = store.get_summary(run_dir)
    return JSONResponse(
        content=sanitize_floats_for_json(summary),
        headers={"ETag": etag},
    )


@router.get("/{analysis_uuid}/results/residues/{residue}")
def get_analysis_residue_details(
    residue: str,
    step: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
):
    """Lazy query for a single residue's parameters, profiles, and residuals from results.sqlite."""
    if analysis.status in ["RUNNING", "PENDING", "CANCELLING"]:
        raise HTTPException(status_code=409, detail="Analysis is currently running")
    if analysis.status in ["FAILED", "CANCELLED"]:
        raise HTTPException(status_code=400, detail="Analysis failed; results unavailable")

    run_dir = _get_analysis_run_dir(analysis)
    if not run_dir or not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")

    from ..services.results_bundle import store, is_bundle_valid
    if not is_bundle_valid(run_dir):
        if analysis.status != "COMPLETED":
            raise HTTPException(status_code=404, detail="Results bundle not available")
        try:
            from ..services.results_bundle.ingest import ingest_results
            ingest_results(run_dir, analysis_uuid=analysis.analysis_uuid, chemex_version=analysis.chemex_version, analysis_name=analysis.name, analysis_type=analysis.analysis_type or "CEST")
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to ingest bundle: {e}")

    try:
        data = store.get_residue(run_dir, residue=residue, step=step)
        return sanitize_floats_for_json(data)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error querying residue: {exc}")


@router.delete("/{analysis_uuid}")
def delete_analysis(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db)
):
    project = analysis.project
    ctx = getattr(analysis, "_path_auth_ctx", None)
    folder_name = f"{analysis.analysis_type.lower()}_fitting"
    run_dir = os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.DELETE, db=db)
        try:
            safe_delete_tree(ctx, run_dir, within_dir=project.local_directory_path, db=db)
        except PathAuthError as exc:
            raise_for_path_error(exc)
    elif os.path.exists(run_dir):
        import shutil
        try:
            shutil.rmtree(run_dir)
        except Exception as e:
            print(f"Warning: Could not delete results directory {run_dir}: {e}")

    db.delete(analysis)
    db.commit()
    return {"message": "Analysis deleted"}

@router.post("/{analysis_uuid}/restore", response_model=schemas.Analysis)
def restore_analysis(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db)
):
    if not analysis.results_path:
        raise HTTPException(status_code=400, detail="No results path defined for this analysis")

    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        authorize_or_http(ctx, analysis.results_path, PathCapability.WRITE, db=db)
        if analysis.log_path:
            authorize_or_http(ctx, analysis.log_path, PathCapability.WRITE, db=db)

    bak_path = analysis.results_path.replace(".json", "_bak.json")
    if ctx is not None:
        authorize_or_http(ctx, bak_path, PathCapability.WRITE, db=db)
    if not os.path.exists(bak_path):
        raise HTTPException(status_code=404, detail="Backup file not found")
        
    import shutil
    try:
        # Move current to temporary if it exists
        if os.path.exists(analysis.results_path):
            temp_path = analysis.results_path.replace(".json", "_tmp.json")
            shutil.move(analysis.results_path, temp_path)
            shutil.move(bak_path, analysis.results_path)
            shutil.move(temp_path, bak_path) # Swap them
            
            # Swap logs too if they exist
            if analysis.log_path:
                bak_log = analysis.log_path.replace(".log", "_bak.log")
                if os.path.exists(bak_log):
                    tmp_log = analysis.log_path.replace(".log", "_tmp.log")
                    shutil.move(analysis.log_path, tmp_log)
                    shutil.move(bak_log, analysis.log_path)
                    shutil.move(tmp_log, bak_log)
        else:
            # Just move backup to current
            shutil.move(bak_path, analysis.results_path)
            bak_log = analysis.log_path.replace(".log", "_bak.log")
            if os.path.exists(bak_log):
                shutil.move(bak_log, analysis.log_path)
                
        analysis.status = "COMPLETED"
        analysis.completed_at = datetime.utcnow()
        db.commit()
        db.refresh(analysis)
        return analysis
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Restore failed: {str(e)}")


# =========================================================================
# 15N-CEST (ChemEx) Endpoints
# =========================================================================

@router.post("/{analysis_uuid}/cest/run")
def run_cest_analysis(
    request: dict,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """
    Launch a ChemEx CEST fitting job.

    Expects a JSON body with:
      - experiment_toml: str
      - parameter_toml: str
      - method_toml: str (optional)
      - data_files: dict {residue_name: filepath}
      - model: str (default "2st")
      - include: list[int] (optional)
      - exclude: list[int] (optional)
    """
    from ..services.fitting.cest_tasks import run_cest_analysis_task

    if analysis.analysis_type != "15N-CEST":
        raise HTTPException(status_code=400, detail="This endpoint is only for 15N-CEST analyses")

    project = analysis.project
    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.WRITE, db=db)

    # Setup run directory
    run_dir = authorized_run_dir(analysis, "cest_fitting")
    if ctx is not None:
        run_dir = authorize_or_http(ctx, run_dir, PathCapability.WRITE, db=db).str_path
    os.makedirs(run_dir, exist_ok=True)

    # Update config for later retrieval (merging with existing data config)
    config_path = os.path.join(run_dir, "config.json")
    existing_config = {}
    if os.path.exists(config_path):
        with open_project_file(analysis.project, config_path, "r") as f:
            existing_config = json.load(f)
    
    # Merge new fit parameters into config
    existing_config = confine_config_paths(merge_chemex_config(existing_config, request), run_dir)
    
    with open_project_file(analysis.project, config_path, "w") as f:
        json.dump(existing_config, f, indent=2)

    import uuid
    task_id = str(uuid.uuid4())

    # Clean up stale progress.json from prior run
    stale_progress = os.path.join(run_dir, "progress.json")
    if os.path.exists(stale_progress):
        try:
            os.remove(stale_progress)
        except OSError:
            pass

    # Set up log and results paths
    analysis.log_path = os.path.join(run_dir, "chemex.log")
    analysis.results_path = os.path.join(run_dir, "results.json")
    analysis.status = "PENDING"
    analysis.cancel_requested = False
    analysis.completed_at = None
    analysis.error_message = None
    analysis.celery_task_id = task_id
    analysis.bundle_status = "NONE"
    analysis.summary_redchi = None
    analysis.summary_n_residues = None

    # Backup previous outputs immediately so no stale outputs exist during the run
    from ..services.fitting.cest_tasks import _backup_output_directory
    _backup_output_directory(run_dir)

    # Initialize / clear log for the new run
    try:
        with open_project_file(analysis.project, analysis.log_path, "w") as f:
            f.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] CEST analysis queued: {analysis.name} (UUID: {analysis.analysis_uuid})\n")
    except Exception:
        pass

    params = json.loads(analysis.parameters) if analysis.parameters else {}
    params["config_path"] = config_path
    params["task_id"] = task_id
    params["queued_at"] = datetime.now(timezone.utc).isoformat()
    analysis.parameters = json.dumps(params)
    db.commit()

    # Dispatch Celery task with FULL merged configuration and preset task_id
    run_cest_analysis_task.apply_async(
        args=[analysis.analysis_uuid, existing_config],
        task_id=task_id
    )

    return {"message": "CEST analysis started", "analysis_uuid": analysis.analysis_uuid, "task_id": task_id, "status": "PENDING"}


@router.post("/{analysis_uuid}/cest/stop")
@router.post("/{analysis_uuid}/cancel")
def stop_cest_analysis(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Terminate a running CEST/CPMG fitting job inside its ephemeral container."""
    if analysis.status not in ["RUNNING", "PENDING"]:
        return {"message": f"Analysis is already in {analysis.status} state"}

    # 1. Terminate Celery task if recorded
    task_id = analysis.celery_task_id
    if not task_id and analysis.parameters:
        try:
            params = json.loads(analysis.parameters)
            task_id = params.get("task_id")
        except Exception:
            pass
    if task_id:
        try:
            celery_app.control.revoke(task_id, terminate=True, signal="SIGTERM")
        except Exception:
            pass

    # 2. Terminate ChemEx ephemeral container
    from ..services.fitting.chemex_runner import cancel_chemex_job
    cancel_chemex_job(analysis.analysis_uuid)

    # 3. Update analysis status
    analysis.cancel_requested = True
    analysis.status = "CANCELLED"
    analysis.error_message = "Cancelled by user"
    analysis.completed_at = datetime.utcnow()
    db.commit()

    # Append stop message to log if possible
    if analysis.log_path and os.path.exists(analysis.log_path):
        try:
            with open_project_file(analysis.project, analysis.log_path, "a") as f:
                f.write(f"\n\n{'=' * 60}\n")
                f.write(f"ANALYSIS CANCELLED BY USER AT: {datetime.utcnow().isoformat()}\n")
                f.write(f"{'=' * 60}\n")
        except Exception:
            pass

    return {"message": "Analysis cancelled successfully", "status": "CANCELLED"}


@router.get("/{analysis_uuid}/cest/logs")
def get_cest_logs(
    analysis: models.Analysis = Depends(get_analysis),
):
    """Return the live log content and progress state from the ChemEx run."""
    if not analysis.log_path or not os.path.exists(analysis.log_path):
        return {"logs": "", "status": analysis.status if analysis else "PENDING", "progress": None}

    progress_data = None
    progress_file = os.path.join(os.path.dirname(analysis.log_path), "progress.json")
    if os.path.exists(progress_file):
        try:
            with open_project_file(analysis.project, progress_file, "r", encoding="utf-8") as pf:
                progress_data = json.load(pf)
        except Exception:
            pass

    if analysis and analysis.status in ("COMPLETED", "FAILED", "CANCELLED"):
        progress_data = None

    try:
        file_size = os.path.getsize(analysis.log_path)
        if file_size > 500 * 1024:
            with open_project_file(analysis.project, analysis.log_path, "rb") as f:
                f.seek(-250 * 1024, os.SEEK_END)
                raw = f.read()
                first_nl = raw.find(b"\n")
                if first_nl != -1:
                    raw = raw[first_nl + 1 :]
                logs = "[... earlier log lines truncated for performance ...]\n" + raw.decode("utf-8", errors="replace")
        else:
            with open_project_file(analysis.project, analysis.log_path, "r", errors="replace") as f:
                logs = f.read()
    except Exception:
        logs = ""

    return {"logs": logs, "status": analysis.status, "progress": progress_data}


@router.get("/{analysis_uuid}/cest/config")
def get_cest_config(
    analysis: models.Analysis = Depends(get_analysis),
):
    """Return the saved CEST configuration."""
    project = analysis.project
    run_dir = authorized_run_dir(analysis, "cest_fitting")
    config_path = os.path.join(run_dir, "config.json")

    if not os.path.exists(config_path):
        return {"config": None, "has_backup": False}

    with open_project_file(analysis.project, config_path, "r") as f:
        config = json.load(f)
    
    output_bak = os.path.join(run_dir, "Output_bak")
    return {"config": normalize_chemex_config(config), "has_backup": os.path.exists(output_bak)}


@router.get("/{analysis_uuid}/cest/method-parameters")
def get_cest_method_parameters(
    model: str = "2st",
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Return the parameter definitions, glosses, and metadata for a given kinetic model in ChemEx.
    """
    return method_parameters_response(model)


def _get_analysis_run_metadata(analysis: models.Analysis) -> Dict[str, Any]:
    """Extract metadata for an analysis from its config.json, database, and spectra."""
    run_dir = chemex_run_dir(analysis)
    config = load_chemex_config(analysis)

    # Extract model
    model = config.get("model") or "2st"

    # Extract fit mode
    fit_mode = config.get("fit_mode") or "global"

    # Extract nucleus (from analysis_type e.g. 15N-CEST -> 15N)
    nucleus = "15N" if "15N" in (analysis.analysis_type or "").upper() else "15N"

    # Extract static field (b0) & temperature
    spectra = analysis.spectra
    static_field = None
    temperature = None
    if spectra:
        for s in spectra:
            if s.b0 is not None and static_field is None:
                static_field = s.b0
            if s.temperature is not None and temperature is None:
                temperature = s.temperature

    metadata = config.get("metadata", {})
    if not static_field and metadata:
        for b1_k, b1_meta in metadata.items():
            if isinstance(b1_meta, dict) and b1_meta.get("b0"):
                static_field = b1_meta["b0"]
                break

    if static_field is None:
        static_field = 600.0
    if temperature is None:
        temperature = 298.15

    # Extract chi2_red and total_residues if available
    chi2_red = None
    total_residues = 0

    results_path = analysis.results_path or os.path.join(run_dir, "results.json")
    if os.path.exists(results_path):
        try:
            with open_project_file(analysis.project, results_path, "r") as rf:
                res_data = json.load(rf)
                chi2_red = res_data.get("global", {}).get("chi2_red")
                residues = res_data.get("residues", {})
                total_residues = len(residues)
                if not fit_mode and res_data.get("fit_mode"):
                    fit_mode = res_data.get("fit_mode")
        except Exception:
            pass

    # Fallback to statistics.toml or parser if results.json didn't have chi2_red
    if chi2_red is None or total_residues == 0:
        try:
            from ..services.fitting.chemex_parser import parse_chemex_run_parameters
            parsed = parse_chemex_run_parameters(run_dir)
            if chi2_red is None:
                chi2_red = parsed.get("statistics", {}).get("chi2_red")
            if total_residues == 0:
                total_residues = len(parsed.get("residues", {}))
            if parsed.get("fit_mode"):
                fit_mode = parsed.get("fit_mode")
        except Exception:
            pass

    return {
        "analysis_uuid": analysis.analysis_uuid,
        "name": analysis.name,
        "analysis_type": analysis.analysis_type,
        "status": analysis.status,
        "created_at": analysis.created_at.isoformat() if analysis.created_at else None,
        "completed_at": analysis.completed_at.isoformat() if analysis.completed_at else None,
        "model": model,
        "nucleus": nucleus,
        "fit_mode": fit_mode,
        "static_field": static_field,
        "temperature": temperature,
        "chi2_red": chi2_red,
        "total_residues": total_residues,
    }


from ..services.fitting.chemex_parser import (
    evaluate_source_compatibility as _evaluate_source_compatibility,
)


@router.get("/compatible-sources")
def list_compatible_sources_for_project(
    project: models.Project = Depends(get_project),
    model: str = "2st",
    nucleus: str = "15N",
    temperature: Optional[float] = None,
    static_field: Optional[float] = None,
    db: Session = Depends(database.get_db),
):
    """
    List completed runs in the project for source parameter inheritance during new analysis creation.
    """
    target_meta = {
        "model": model,
        "nucleus": nucleus,
        "temperature": temperature or 298.15,
        "static_field": static_field or 600.0,
        "analysis_type": f"{nucleus}-CEST",
    }

    candidate_analyses = (
        db.query(models.Analysis)
        .filter(
            models.Analysis.project_id == project.id,
            models.Analysis.status == "COMPLETED",
        )
        .order_by(models.Analysis.created_at.desc())
        .all()
    )

    sources = []
    for cand in candidate_analyses:
        cand_meta = _get_analysis_run_metadata(cand)
        is_compat, block_reasons, warn_reasons = _evaluate_source_compatibility(cand_meta, target_meta)
        cand_meta["is_compatible"] = is_compat
        cand_meta["block_reasons"] = block_reasons
        cand_meta["warning_reasons"] = warn_reasons
        sources.append(cand_meta)

    return {
        "target": target_meta,
        "sources": sources,
    }


@router.get("/{analysis_uuid}/cest/compatible-sources")
def get_compatible_cest_sources(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
):
    """
    List completed runs in the project for source parameter inheritance with compatibility status.
    """
    project = analysis.project
    target_meta = _get_analysis_run_metadata(analysis)

    candidate_analyses = (
        db.query(models.Analysis)
        .filter(
            models.Analysis.project_id == project.id,
            models.Analysis.status == "COMPLETED",
            models.Analysis.id != analysis.id,
        )
        .order_by(models.Analysis.created_at.desc())
        .all()
    )

    sources = []
    for cand in candidate_analyses:
        cand_meta = _get_analysis_run_metadata(cand)
        is_compat, block_reasons, warn_reasons = _evaluate_source_compatibility(cand_meta, target_meta)
        cand_meta["is_compatible"] = is_compat
        cand_meta["block_reasons"] = block_reasons
        cand_meta["warning_reasons"] = warn_reasons
        sources.append(cand_meta)

    return {
        "target": target_meta,
        "sources": sources,
    }


@router.get("/source-parameters/{source_uuid}")
@router.get("/{analysis_uuid}/cest/source-parameters/{source_uuid}")
def get_cest_source_parameters(
    source_uuid: str,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """
    Fetch parsed fitted parameters and uncertainties for a specific completed source run.
    """
    source_analysis = (
        db.query(models.Analysis)
        .filter(
            models.Analysis.project_id == project.id,
            models.Analysis.analysis_uuid == source_uuid,
        )
        .first()
    )

    if not source_analysis:
        raise HTTPException(status_code=404, detail="Source analysis not found")

    if source_analysis.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Source analysis is not completed")

    from ..services.fitting.chemex_parser import parse_chemex_run_parameters
    run_dir = chemex_run_dir(source_analysis)
    if not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Source analysis run directory not found on disk")

    parsed_results = parse_chemex_run_parameters(run_dir)
    source_meta = _get_analysis_run_metadata(source_analysis)

    return {
        "source": source_meta,
        "parameters": parsed_results,
    }


@router.put("/{analysis_uuid}/cest/config")
def save_cest_config(
    request: dict,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Save CEST configuration without running."""
    project = analysis.project
    run_dir = authorized_run_dir(analysis, "cest_fitting", PathCapability.WRITE, create=True)

    config_path = os.path.join(run_dir, "config.json")
    existing_config = {}
    if os.path.exists(config_path):
        with open_project_file(analysis.project, config_path, "r") as f:
            existing_config = json.load(f)

    existing_config = confine_config_paths(merge_chemex_config(existing_config, request), run_dir)

    # Offset masks (Pick CEST) → filter_planes of each experiment TOML (written below).
    sync_masks_into_experiments(existing_config)

    # Sync exclusions to experiment TOML files on disk
    param_cfg = existing_config.get("parameter_config") or {}
    excluded_res = set(
        param_cfg.get("excludedResidues", [])
        or existing_config.get("excluded_residues", [])
        or []
    )
    gen_exps = existing_config.get("generatedExperiments", [])

    if isinstance(gen_exps, list) and os.path.isdir(os.path.join(run_dir, "experiments")):
        updated_exps = [exp for exp in gen_exps if isinstance(exp, dict)]
        for i, exp in enumerate(updated_exps):
            toml_content = read_experiment_toml(exp, run_dir, i)
            if toml_content:
                exp["toml_content"] = _update_experiment_toml_exclusions(toml_content, excluded_res)
        write_experiment_tomls(updated_exps, run_dir)
        existing_config["generatedExperiments"] = updated_exps

    with open_project_file(analysis.project, config_path, "w") as f:
        json.dump(existing_config, f, indent=2)

    params = json.loads(analysis.parameters) if analysis.parameters else {}
    params["config_path"] = config_path
    analysis.parameters = json.dumps(params)
    db.commit()

    return {
        "message": "Configuration saved",
        "config_path": config_path,
        "experiments": existing_config.get("generatedExperiments", []),
    }


@router.post("/{analysis_uuid}/cest/restore")
def restore_cest_analysis(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Restore the last backed-up CEST results."""
    project = analysis.project
    run_dir = authorized_run_dir(analysis, "cest_fitting")
    
    output_dir = os.path.join(run_dir, "Output")
    output_bak = os.path.join(run_dir, "Output_bak")
    output_tmp = os.path.join(run_dir, "Output_tmp")
    
    results_path = os.path.join(run_dir, "results.json")
    results_bak = os.path.join(run_dir, "results_bak.json")
    results_tmp = os.path.join(run_dir, "results_tmp.json")
    
    log_path = os.path.join(run_dir, "chemex.log")
    log_bak = os.path.join(run_dir, "chemex_bak.log")
    log_tmp = os.path.join(run_dir, "chemex_tmp.log")

    if not os.path.exists(output_bak):
        raise HTTPException(status_code=404, detail="No backup found to restore")

    try:
        # Swap Output directories
        if os.path.exists(output_dir):
            os.rename(output_dir, output_tmp)
        os.rename(output_bak, output_dir)
        if os.path.exists(output_tmp):
            os.rename(output_tmp, output_bak)

        # Swap Results JSON files
        if os.path.exists(results_path):
            os.rename(results_path, results_tmp)
        if os.path.exists(results_bak):
            os.rename(results_bak, results_path)
        if os.path.exists(results_tmp):
            os.rename(results_tmp, results_bak)

        # Swap Results bundle directories
        bundle_dir = os.path.join(run_dir, "results")
        bundle_bak = os.path.join(run_dir, "results_bak")
        bundle_tmp = os.path.join(run_dir, "results_bundle_tmp")
        if os.path.exists(bundle_dir):
            os.rename(bundle_dir, bundle_tmp)
        if os.path.exists(bundle_bak):
            os.rename(bundle_bak, bundle_dir)
        if os.path.exists(bundle_tmp):
            os.rename(bundle_tmp, bundle_bak)

        try:
            from ..services.results_bundle.fingerprint import invalidate_fingerprint_cache
            invalidate_fingerprint_cache(run_dir)
        except Exception:
            pass

        # Swap Log files
        if os.path.exists(log_path):
            os.rename(log_path, log_tmp)
        if os.path.exists(log_bak):
            os.rename(log_bak, log_path)
        if os.path.exists(log_tmp):
            os.rename(log_tmp, log_bak)

        # Update analysis status back to completed 
        analysis.status = "COMPLETED"
        db.commit()
        
        return {"message": "Results restored from backup"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Restore failed: {str(e)}")



def _sdm_noe_threshold(analysis: models.Analysis):
    """The hetNOE cutoff a report must filter at.

    Only SDM analyses have one; everything else passes the sentinel so the
    shared builder leaves the setting alone. Without this the report filtered
    at the default while the analysis was set to something else, refitting the
    J(wN)-J(0) line over a different residue set and printing a tau_m that
    disagreed with the results page.
    """
    if (analysis.analysis_type or "").upper() != "SDM":
        return NOE_THRESHOLD_UNSET
    return stored_noe_threshold(analysis)


def _extract_excluded_residues(analysis: models.Analysis) -> Optional[List[str]]:
    if not analysis.parameters:
        return None
    try:
        p_data = json.loads(analysis.parameters)
        return p_data.get("excludedResidues") or p_data.get("excluded_residues")
    except Exception:
        return None


def _spectra_processing(analysis: models.Analysis, run_dir: str) -> List[Dict[str, Any]]:
    return spectra_processing(object_session(analysis), analysis, run_dir)


def _render_analysis_html(
    analysis: models.Analysis,
    style: str = "screen",
    palette: Optional[str] = None,
) -> HTMLResponse:
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "R1", "R2", "HETNOE", "SDM", "EXCHANGE"):
        raise HTTPException(
            status_code=400,
            detail=f"Interactive reports are available for CPMG, CEST, R1, R2, hetNOE and SDM analyses. Analysis '{analysis.name}' is of type {analysis.analysis_type}.",
        )
    run_dir = _get_analysis_run_dir(analysis)
    if not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")
    try:
        report_atype = "CPMG" if atype == "CPMG" else ("CEST" if atype in ("CEST", "15N-CEST") else atype)
        excluded = _extract_excluded_residues(analysis)
        model = build_report_model(
            analysis_dir=run_dir,
            analysis_name=analysis.name,
            analysis_type=report_atype,
            chemex_image_digest=analysis.chemex_image_digest,
            excluded_residues=excluded,
            noe_threshold=_sdm_noe_threshold(analysis),
        )
        model.provenance.spectra = _spectra_processing(analysis, run_dir)
        html_str = render_html(model, style=style, palette=palette)
        return HTMLResponse(content=html_str)
    except Exception as e:
        logger.exception("Failed to render HTML report for %s: %s", analysis.analysis_uuid, e)
        raise HTTPException(status_code=500, detail="Failed to generate report. Please check server logs.")


def _render_analysis_json(analysis: models.Analysis) -> Response:
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "R1", "R2", "HETNOE", "SDM", "EXCHANGE"):
        raise HTTPException(
            status_code=400,
            detail=f"Interactive reports are available for CPMG, CEST, R1, R2, hetNOE and SDM analyses. Analysis '{analysis.name}' is of type {analysis.analysis_type}.",
        )
    run_dir = _get_analysis_run_dir(analysis)
    if not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")
    try:
        report_atype = "CPMG" if atype == "CPMG" else ("CEST" if atype in ("CEST", "15N-CEST") else atype)
        excluded = _extract_excluded_residues(analysis)
        model = build_report_model(
            analysis_dir=run_dir,
            analysis_name=analysis.name,
            analysis_type=report_atype,
            chemex_image_digest=analysis.chemex_image_digest,
            excluded_residues=excluded,
            noe_threshold=_sdm_noe_threshold(analysis),
        )
        model.provenance.spectra = _spectra_processing(analysis, run_dir)
        from ..services.results_bundle import store
        etag = store.get_etag(run_dir)
        json_str = json.dumps(model.to_dict())
        return Response(content=json_str, media_type="application/json", headers={"ETag": etag})
    except Exception as e:
        logger.exception("Failed to generate report JSON for %s: %s", analysis.analysis_uuid, e)
        raise HTTPException(status_code=500, detail="Failed to generate report data. Please check server logs.")


def _render_or_serve_pdf(
    analysis: models.Analysis,
    style: str = "publication",
    palette: Optional[str] = None,
):
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "R1", "R2", "HETNOE", "SDM", "EXCHANGE"):
        raise HTTPException(
            status_code=400,
            detail=f"Publication reports are available for CPMG, CEST, R1, R2, hetNOE and SDM analyses. Analysis '{analysis.name}' is of type {analysis.analysis_type}.",
        )
    run_dir = _get_analysis_run_dir(analysis)
    if not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")
    report_atype = "CPMG" if atype == "CPMG" else ("CEST" if atype in ("CEST", "15N-CEST") else atype)
    type_name = report_atype.lower()

    try:
        from ..services.results_bundle.artifacts import get_or_render_artifact
        excluded = _extract_excluded_residues(analysis)
        pdf_path = get_or_render_artifact(
            run_dir=run_dir,
            kind="report",
            spectra_processing=_spectra_processing(analysis, run_dir),
            analysis_name=analysis.name,
            analysis_type=report_atype,
            style=style,
            palette=palette or "okabe_ito",
            excluded_residues=excluded,
            noe_threshold=_sdm_noe_threshold(analysis),
            chemex_image_digest=analysis.chemex_image_digest,
        )
        return FileResponse(
            str(pdf_path),
            media_type="application/pdf",
            filename=f"{type_name}_{analysis.analysis_uuid}_report.pdf",
        )
    except Exception as e:
        logger.exception("Failed to generate PDF report for %s: %s", analysis.analysis_uuid, e)
        raise HTTPException(status_code=500, detail="Failed to generate report. Please check server logs.")


def _trigger_pdf_async(
    analysis: models.Analysis,
    current_user: models.User,
    style: str = "publication",
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "R1", "R2", "HETNOE", "SDM", "EXCHANGE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Publication reports are available for CPMG, CEST, R1, R2, hetNOE and SDM analyses. Analysis '{analysis.name}' is of type {analysis.analysis_type}.",
        )
    if analysis.status != "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Analysis report requires status COMPLETED (current status: {analysis.status})",
        )

    req_options = dict(options or {})
    palette = req_options.get("palette") or req_options.get("color")
    if palette:
        req_options["palette"] = palette

    task = generate_report_pdf_task.delay(
        analysis_uuid=analysis.analysis_uuid,
        style=style,
        options=req_options,
    )
    _register_async_export_task(task.id, analysis.analysis_uuid)
    token_opts = {"style": style, "type": "report"}
    if palette:
        token_opts["palette"] = palette

    token = generate_export_token(
        project_uuid=analysis.project.project_uuid,
        analysis_uuid=analysis.analysis_uuid,
        user_id=current_user.id,
        options=token_opts,
        validity_seconds=600,
    )
    palette_param = f"&palette={palette}" if palette else ""
    download_url = (
        f"/api/projects/{analysis.project.project_uuid}/analysis/{analysis.analysis_uuid}/report/download?token={token}{palette_param}"
    )
    return {
        "task_id": task.id,
        "token": token,
        "download_url": download_url,
        "expires_in": 600,
    }


_ASYNC_EXPORT_TASKS: Dict[str, str] = {}
_MAX_TRACKED_EXPORT_TASKS = 2000


def _register_async_export_task(task_id: str, analysis_uuid: str) -> None:
    if len(_ASYNC_EXPORT_TASKS) >= _MAX_TRACKED_EXPORT_TASKS:
        # Evict oldest entry (dict preserves insertion order in Python 3.7+)
        _ASYNC_EXPORT_TASKS.pop(next(iter(_ASYNC_EXPORT_TASKS)), None)
    _ASYNC_EXPORT_TASKS[task_id] = analysis_uuid


def _poll_pdf_status(task_id: str, analysis_uuid: str) -> Dict[str, Any]:
    owner_uuid = _ASYNC_EXPORT_TASKS.get(task_id)
    if owner_uuid is None or owner_uuid != analysis_uuid:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export task not found")
    res = celery_app.AsyncResult(task_id)
    if res.state == "SUCCESS":
        return {"status": "SUCCESS", "ready": True, "result": res.result}
    elif res.state == "FAILURE":
        return {
            "status": "FAILURE",
            "ready": True,
            "error": "Report generation failed. Please check server logs.",
        }
    return {"status": res.state, "ready": False}


def _trigger_plots_export_async(
    analysis: models.Analysis,
    current_user: models.User,
    palette: Optional[str] = None,
    style: str = "publication",
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "R1", "R2", "HETNOE", "EXCHANGE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Plot archive export is available for CPMG, CEST, R1, R2 and hetNOE analyses; it packages per-residue decay and dispersion figures, which a {analysis.analysis_type} analysis does not produce. Its plots are in the PDF and interactive reports instead.",
        )
    if analysis.status != "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Analysis export requires status COMPLETED (current status: {analysis.status})",
        )

    req_options = dict(options or {})
    chosen_palette = palette or req_options.get("palette") or req_options.get("color") or "okabe_ito"
    req_options["palette"] = chosen_palette

    task = export_plots_zip_task.delay(
        analysis_uuid=analysis.analysis_uuid,
        palette=chosen_palette,
        style=style,
        options=req_options,
    )
    _register_async_export_task(task.id, analysis.analysis_uuid)
    token_opts = {"style": style, "type": "plots", "palette": chosen_palette}

    token = generate_export_token(
        project_uuid=analysis.project.project_uuid,
        analysis_uuid=analysis.analysis_uuid,
        user_id=current_user.id,
        options=token_opts,
        validity_seconds=600,
    )
    download_url = (
        f"/api/projects/{analysis.project.project_uuid}/analysis/{analysis.analysis_uuid}/export/plots/download?token={token}&palette={chosen_palette}"
    )
    return {
        "task_id": task.id,
        "token": token,
        "download_url": download_url,
        "expires_in": 600,
        "palette": chosen_palette,
    }


def _render_or_serve_plots_zip(
    analysis: models.Analysis,
    palette: Optional[str] = None,
    style: str = "publication",
):
    atype = (analysis.analysis_type or "").upper()
    if atype not in ("CPMG", "CEST", "15N-CEST", "EXCHANGE"):
        raise HTTPException(
            status_code=400,
            detail=f"Plot archive export is currently available for CPMG and CEST dispersion analyses. Analysis '{analysis.name}' is of type {analysis.analysis_type}.",
        )
    run_dir = _get_analysis_run_dir(analysis)
    if not os.path.exists(run_dir):
        raise HTTPException(status_code=404, detail="Analysis results directory not found")

    chosen_palette = palette or "okabe_ito"
    safe_palette = "".join(c for c in chosen_palette if c.isalnum() or c in ("_", "-"))
    clean_name = re.sub(r"[^A-Za-z0-9_-]", "_", analysis.name.strip()).lower()
    filename = f"{clean_name}_{analysis.analysis_uuid[:8]}_plots_{safe_palette}.zip"

    try:
        from ..services.results_bundle.artifacts import get_or_render_artifact
        report_atype = "CPMG" if atype == "CPMG" else ("CEST" if atype in ("CEST", "15N-CEST") else atype)
        excluded = _extract_excluded_residues(analysis)
        zip_path = get_or_render_artifact(
            run_dir=run_dir,
            kind="plots",
            analysis_name=analysis.name,
            analysis_type=report_atype,
            style=style,
            palette=chosen_palette,
            excluded_residues=excluded,
            chemex_image_digest=analysis.chemex_image_digest,
        )
        return FileResponse(
            str(zip_path),
            media_type="application/zip",
            filename=filename,
        )
    except Exception as e:
        logger.exception("Failed to generate plots ZIP export for %s: %s", analysis.analysis_uuid, e)
        raise HTTPException(status_code=500, detail="Failed to export plots archive. Please check server logs.")


def _get_analysis_for_standalone_report(
    analysis_uuid: str,
    db: Session,
    current_user: Optional[models.User] = None,
    token: Optional[str] = None,
    expected_type: Optional[str] = None,
) -> models.Analysis:
    from ..features import is_multi_user_path_scoping
    from ..services.export.zip_export import verify_export_token_with_user

    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid
    ).first()
    if not analysis:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found")

    project = analysis.project
    acting_user: Optional[models.User] = None

    if token:
        valid, _, token_user_id, err = verify_export_token_with_user(
            token, project.project_uuid, analysis_uuid, expected_type=expected_type
        )
        if not valid:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=err)
        if token_user_id is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject")
        acting_user = db.query(models.User).filter(models.User.id == token_user_id).first()
        if not acting_user or not acting_user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is inactive")
    elif current_user:
        acting_user = current_user
    else:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    if is_multi_user_path_scoping():
        if project.user_id != acting_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enough permissions")
    else:
        if project.user_id != acting_user.id and not acting_user.is_superuser:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enough permissions")

    ctx = build_path_auth_context(db, acting_user)
    bind_auth_context(analysis, ctx)
    require_project_dir(project, ctx, PathCapability.READ, db=db)
    return analysis


# ==============================================================================
# Nested Endpoints (/api/projects/{project_uuid}/analysis/{analysis_uuid}/...)
# ==============================================================================

@router.get("/report/palettes")
def get_report_palettes():
    """Return available plot color palettes with preview hex values."""
    return PALETTE_METADATA


@router.get("/{analysis_uuid}/report.html", response_class=HTMLResponse)
def get_report_html(
    analysis: models.Analysis = Depends(get_analysis),
    style: str = "screen",
    palette: Optional[str] = None,
):
    """Render and return the interactive HTML report using screen.css."""
    return _render_analysis_html(analysis, style=style, palette=palette)


@router.get("/{analysis_uuid}/report.json", response_class=JSONResponse)
def get_report_json(
    analysis: models.Analysis = Depends(get_analysis),
):
    """Return the ReportModel data serialized to dictionary per WeasyPrint spec §9."""
    return _render_analysis_json(analysis)


@router.get("/{analysis_uuid}/report.pdf")
def get_report_pdf(
    style: str = "publication",
    palette: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
):
    """Return the publication-ready PDF report."""
    return _render_or_serve_pdf(analysis, style=style, palette=palette)


@router.get("/{analysis_uuid}/cest/report")
def export_cest_report(
    style: str = "publication",
    palette: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
):
    """Generate and return a multi-page PDF report for the CEST analysis."""
    return _render_or_serve_pdf(analysis, style=style, palette=palette)


@router.get("/{analysis_uuid}/cpmg/report")
@router.get("/{analysis_uuid}/report")
def export_cpmg_report(
    style: str = "publication",
    palette: Optional[str] = None,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
):
    """Generate and return a multi-page PDF report for the CPMG or general analysis."""
    return _render_or_serve_pdf(analysis, style=style, palette=palette)


@router.post("/{analysis_uuid}/report/async")
def trigger_report_pdf_async(
    request: Optional[Dict[str, Any]] = None,
    analysis: models.Analysis = Depends(get_analysis),
    current_user: models.User = Depends(security.get_current_user),
):
    """
    Dispatch asynchronous PDF report generation to Celery 'stats' queue.
    Returns task_id, signed download token, and download_url.
    """
    req = request or {}
    style = req.get("style", "publication")
    return _trigger_pdf_async(analysis, current_user, style=style, options=req)


@router.get("/{analysis_uuid}/report/status/{task_id}")
def check_report_pdf_status(
    task_id: str,
    analysis: models.Analysis = Depends(get_analysis),
):
    """Poll Celery task status for asynchronous report generation."""
    return _poll_pdf_status(task_id, analysis.analysis_uuid)


@router.get("/{analysis_uuid}/report/download")
def download_report_pdf(
    project_uuid: str,
    analysis_uuid: str,
    token: Optional[str] = None,
    palette: Optional[str] = None,
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
):
    """Download the generated PDF report via signed token or active session."""
    analysis = _get_analysis_for_standalone_report(
        analysis_uuid=analysis_uuid,
        db=db,
        current_user=current_user,
        token=token,
        expected_type="report",
    )
    return _render_or_serve_pdf(analysis, palette=palette)


@router.post("/{analysis_uuid}/export/plots/async")
def trigger_plots_export_async(
    project_uuid: str,
    analysis_uuid: str,
    request: Optional[Dict[str, Any]] = None,
    analysis: models.Analysis = Depends(get_analysis),
    current_user: models.User = Depends(security.get_current_user),
):
    """
    Dispatch asynchronous plots ZIP archive export to Celery 'stats' queue.
    Generates all figures in 300 DPI PNG and vector PDF formats using the requested color palette.
    """
    req = request or {}
    style = req.get("style", "publication")
    palette = req.get("palette") or req.get("color")
    return _trigger_plots_export_async(analysis, current_user, palette=palette, style=style, options=req)


@router.get("/{analysis_uuid}/export/plots/status/{task_id}")
def check_plots_export_status(
    task_id: str,
    analysis: models.Analysis = Depends(get_analysis),
):
    """Poll Celery task status for asynchronous plot export."""
    return _poll_pdf_status(task_id, analysis.analysis_uuid)


@router.get("/{analysis_uuid}/export/plots/download")
def download_plots_export(
    project_uuid: str,
    analysis_uuid: str,
    token: Optional[str] = None,
    palette: Optional[str] = None,
    style: str = "publication",
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
):
    """Download the generated plots ZIP archive via signed token or active session."""
    analysis = _get_analysis_for_standalone_report(
        analysis_uuid=analysis_uuid,
        db=db,
        current_user=current_user,
        token=token,
        expected_type="plots",
    )
    return _render_or_serve_plots_zip(analysis, palette=palette, style=style)


@router.get("/{analysis_uuid}/export/plots")
def export_plots_direct(
    project_uuid: str,
    analysis_uuid: str,
    palette: Optional[str] = None,
    style: str = "publication",
    analysis: models.Analysis = Depends(get_analysis),
):
    """Direct synchronous/cached download of the plots ZIP archive."""
    return _render_or_serve_plots_zip(analysis, palette=palette, style=style)


# ==============================================================================
# Top-level Endpoints (/analysis/{analysis_uuid}/...) per WeasyPrint spec §9
# ==============================================================================

@analysis_report_router.get("/report/palettes")
def get_standalone_report_palettes():
    """Return available plot color palettes with preview hex values."""
    return PALETTE_METADATA


@analysis_report_router.get("/{analysis_uuid}/report.html", response_class=HTMLResponse)
def get_standalone_report_html(
    analysis_uuid: str,
    style: str = "screen",
    palette: Optional[str] = None,
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
    token: Optional[str] = None,
):
    """Standalone GET /analysis/{uuid}/report.html per spec §9."""
    analysis = _get_analysis_for_standalone_report(analysis_uuid, db, current_user, token)
    return _render_analysis_html(analysis, style=style, palette=palette)


@analysis_report_router.get("/{analysis_uuid}/report.json", response_class=JSONResponse)
def get_standalone_report_json(
    analysis_uuid: str,
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
    token: Optional[str] = None,
):
    """Standalone GET /analysis/{uuid}/report.json per spec §9."""
    analysis = _get_analysis_for_standalone_report(analysis_uuid, db, current_user, token)
    return _render_analysis_json(analysis)


@analysis_report_router.get("/{analysis_uuid}/report.pdf")
def get_standalone_report_pdf(
    analysis_uuid: str,
    style: str = "publication",
    palette: Optional[str] = None,
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
    token: Optional[str] = None,
):
    """Standalone GET /analysis/{uuid}/report.pdf per spec §9."""
    analysis = _get_analysis_for_standalone_report(analysis_uuid, db, current_user, token)
    return _render_or_serve_pdf(analysis, style=style, palette=palette)


@analysis_report_router.post("/{analysis_uuid}/report/async")
def trigger_standalone_report_async(
    analysis_uuid: str,
    request: Optional[Dict[str, Any]] = None,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Standalone POST /analysis/{uuid}/report/async."""
    analysis = _get_analysis_for_standalone_report(analysis_uuid, db, current_user)
    req = request or {}
    style = req.get("style", "publication")
    return _trigger_pdf_async(analysis, current_user, style=style, options=req)


@analysis_report_router.get("/{analysis_uuid}/report/status/{task_id}")
def check_standalone_report_status(
    analysis_uuid: str,
    task_id: str,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Standalone GET /analysis/{uuid}/report/status/{task_id}."""
    _get_analysis_for_standalone_report(analysis_uuid, db, current_user)
    return _poll_pdf_status(task_id, analysis_uuid)


@analysis_report_router.get("/{analysis_uuid}/report/download")
def download_standalone_report(
    analysis_uuid: str,
    token: Optional[str] = None,
    palette: Optional[str] = None,
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
):
    """Standalone GET /analysis/{uuid}/report/download."""
    analysis = _get_analysis_for_standalone_report(
        analysis_uuid, db, current_user, token, expected_type="report"
    )
    return _render_or_serve_pdf(analysis, palette=palette)


@analysis_report_router.post("/{analysis_uuid}/export/plots/async")
def trigger_standalone_plots_export_async(
    analysis_uuid: str,
    request: Optional[Dict[str, Any]] = None,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Standalone POST /analysis/{uuid}/export/plots/async."""
    analysis = _get_analysis_for_standalone_report(analysis_uuid, db, current_user)
    req = request or {}
    style = req.get("style", "publication")
    palette = req.get("palette") or req.get("color")
    return _trigger_plots_export_async(analysis, current_user, palette=palette, style=style, options=req)


@analysis_report_router.get("/{analysis_uuid}/export/plots/status/{task_id}")
def check_standalone_plots_export_status(
    analysis_uuid: str,
    task_id: str,
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    """Standalone GET /analysis/{uuid}/export/plots/status/{task_id}."""
    _get_analysis_for_standalone_report(analysis_uuid, db, current_user)
    return _poll_pdf_status(task_id, analysis_uuid)


@analysis_report_router.get("/{analysis_uuid}/export/plots/download")
@analysis_report_router.get("/{analysis_uuid}/export/plots")
def download_standalone_plots_export(
    analysis_uuid: str,
    token: Optional[str] = None,
    palette: Optional[str] = None,
    style: str = "publication",
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
):
    """Standalone GET /analysis/{uuid}/export/plots/download."""
    analysis = _get_analysis_for_standalone_report(
        analysis_uuid, db, current_user, token, expected_type="plots"
    )
    return _render_or_serve_plots_zip(analysis, palette=palette, style=style)


@router.post("/{analysis_uuid}/export-token")
def create_export_token(
    request: Optional[Dict[str, Any]] = None,
    analysis: models.Analysis = Depends(get_analysis),
    current_user: models.User = Depends(security.get_current_user),
):
    """
    Issue a short-lived (60s) single-use signed download token for streaming ZIP archive export.
    """
    from ..services.export.zip_export import generate_export_token

    if analysis.status != "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Analysis export requires status COMPLETED (current status: {analysis.status})",
        )

    options = request or {}
    token = generate_export_token(
        project_uuid=analysis.project.project_uuid,
        analysis_uuid=analysis.analysis_uuid,
        user_id=current_user.id,
        options=options,
        validity_seconds=60,
    )
    return {"token": token, "expires_in": 60}


@router.get("/{analysis_uuid}/export")
def export_analysis_zip(
    project_uuid: str,
    analysis_uuid: str,
    token: Optional[str] = None,
    include_data: bool = False,
    include_plots: bool = True,
    include_statistics: bool = True,
    style: str = "publication",
    db: Session = Depends(database.get_db),
    current_user: Optional[models.User] = Depends(security.get_optional_current_user),
):
    """
    Stream a deterministic ZIP archive of the analysis direct to disk.
    Supports short-lived signed tokens as well as direct session authentication.
    """
    from ..features import is_multi_user_path_scoping
    from ..services.export.zip_export import verify_export_token_with_user, stream_analysis_zip
    import re

    acting_user: Optional[models.User] = None
    if token:
        valid, token_opts, token_user_id, err_msg = verify_export_token_with_user(
            token, project_uuid, analysis_uuid
        )
        if not valid:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=err_msg)
        if token_user_id is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject")
        acting_user = db.query(models.User).filter(models.User.id == token_user_id).first()
        if not acting_user or not acting_user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is inactive")
        if token_opts:
            include_data = token_opts.get("include_data", include_data)
            include_plots = token_opts.get("include_plots", include_plots)
            include_statistics = token_opts.get("include_statistics", include_statistics)
            style = token_opts.get("style", style)
    elif current_user:
        acting_user = current_user
    else:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication token required")

    project = db.query(models.Project).filter(models.Project.project_uuid == project_uuid).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    if is_multi_user_path_scoping():
        if project.user_id != acting_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enough permissions")
    else:
        if project.user_id != acting_user.id and not acting_user.is_superuser:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not enough permissions")

    # Fetch analysis record strictly scoped to project
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid,
        models.Analysis.project_id == project.id,
    ).first()
    if not analysis:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found")

    if analysis.status != "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Analysis export requires status COMPLETED (current status: {analysis.status})",
        )

    ctx = build_path_auth_context(db, acting_user)
    is_cpmg = analysis.analysis_type.upper() == "CPMG"
    is_exchange = analysis.analysis_type.upper() == "EXCHANGE"
    folder_name = "exchange_fitting" if is_exchange else ("cpmg_fitting" if is_cpmg else "cest_fitting")
    run_dir = authorize_or_http(
        ctx,
        os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid),
        PathCapability.READ,
        must_exist=True,
        db=db,
    ).str_path

    clean_name = re.sub(r"[^A-Za-z0-9_-]", "_", analysis.name.strip()).lower()
    short_uuid = analysis.analysis_uuid[:8]
    date_str = datetime.now().strftime("%Y%m%d")
    filename = f"resoflow_{clean_name}_{short_uuid}_{date_str}.zip"

    generator = stream_analysis_zip(
        analysis_dir=run_dir,
        analysis_name=analysis.name,
        analysis_type=analysis.analysis_type,
        include_data=include_data,
        include_plots=include_plots,
        include_statistics=include_statistics,
        style=style,
        chemex_image_digest=analysis.chemex_image_digest,
        spectra_processing=spectra_processing(db, analysis, run_dir),
    )

    return StreamingResponse(
        generator,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )



@router.get("/{analysis_uuid}/chemex-results")
def get_typed_chemex_results(
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Return fully typed, protocol-conforming ChemEx output tree results (docs/chemex-output-protocol.md).
    Includes discriminated RunState, provisional status, separate deterministic fit and statistics,
    restart checkpoint status, and structured warnings.
    """
    from ..services.fitting.chemex_output import parse_output_tree
    from pathlib import Path

    project = analysis.project
    is_cpmg = analysis.analysis_type.upper() == "CPMG"
    is_exchange = analysis.analysis_type.upper() == "EXCHANGE"
    folder_name = "exchange_fitting" if is_exchange else ("cpmg_fitting" if is_cpmg else "cest_fitting")
    run_dir = Path(project.local_directory_path) / folder_name / analysis.analysis_uuid

    if not run_dir.exists():
        raise HTTPException(status_code=404, detail="Analysis directory not found on disk.")

    parsed = parse_output_tree(run_dir)
    return sanitize_floats_for_json(parsed.model_dump())


@router.get("/{analysis_uuid}/restart-config")
def get_restart_config(
    analysis: models.Analysis = Depends(get_analysis),
):
    """
    Retrieve restart parameter checkpoint configuration (restart.toml) for continuation runs.
    """
    from ..services.fitting.chemex_output import parse_output_tree
    from pathlib import Path

    project = analysis.project
    is_cpmg = analysis.analysis_type.upper() == "CPMG"
    is_exchange = analysis.analysis_type.upper() == "EXCHANGE"
    folder_name = "exchange_fitting" if is_exchange else ("cpmg_fitting" if is_cpmg else "cest_fitting")
    run_dir = Path(project.local_directory_path) / folder_name / analysis.analysis_uuid

    if not run_dir.exists():
        raise HTTPException(status_code=404, detail="Analysis directory not found on disk.")

    parsed = parse_output_tree(run_dir)
    content = None
    if parsed.restart_file_path and Path(parsed.restart_file_path).exists():
        try:
            content = Path(parsed.restart_file_path).read_text(encoding="utf-8")
        except Exception:
            content = None

    return {
        "analysis_uuid": analysis.analysis_uuid,
        "available": parsed.can_continue_fit,
        "restart_file_path": parsed.restart_file_path,
        "explanation": parsed.continue_explanation,
        "content": content,
    }


@router.get("/{analysis_uuid}/cest/profiles")
def get_cest_profiles(
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
):
    """
    Get CEST profile data from the data files referenced in the analysis config.
    Returns profile data for each residue for the Pick CEST interface.
    """
    project = analysis.project
    run_dir = authorized_run_dir(analysis, "cest_fitting")
    config_path = os.path.join(run_dir, "config.json")

    if not os.path.exists(config_path):
        return {"profiles": []}

    with open_project_file(analysis.project, config_path, "r") as f:
        config = json.load(f)

    data_files = config.get("data_files", {})
    grouped_profiles = {}  # residue -> list of experiment data

    for key, filepath in data_files.items():
        if ":" in key:
            residue_name, b1_label = key.split(":", 1)
        else:
            residue_name, b1_label = key, "unknown"

        if not data_file_allowed(filepath, run_dir) or not os.path.exists(filepath):
            continue

        try:
            offsets = []
            intensities = []
            uncertainties = []
            with open_project_file(project, filepath, "r") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    parts = line.split()
                    if len(parts) >= 2:
                        offsets.append(float(parts[0]))
                        intensities.append(float(parts[1]))
                        if len(parts) >= 3:
                            uncertainties.append(float(parts[2]))
                        else:
                            uncertainties.append(0.0)

            if residue_name not in grouped_profiles:
                grouped_profiles[residue_name] = []

            # Find metadata for this b1 (b0 and carrier) with safe defaults
            metadata = config.get("metadata", {}).get(b1_label, {})

            grouped_profiles[residue_name].append({
                "b1": b1_label,
                "b1_actual": metadata.get("b1") or 0.0,
                "b0": metadata.get("b0") or 600.0,
                "carrier": metadata.get("carrier") or 0.0,
                "offsets": offsets,
                "intensities": intensities,
                "uncertainties": uncertainties,
                "filepath": filepath,
            })
        except Exception:
            logger.warning("Unreadable CEST profile %s", filepath, exc_info=True)
            if residue_name not in grouped_profiles:
                grouped_profiles[residue_name] = []
            grouped_profiles[residue_name].append({
                "b1": b1_label,
                "error": "Could not read this profile",
                "filepath": filepath,
            })

    # Convert dictionary to sorted list of profiles
    profiles = []
    residue_mapping = config.get("residue_mapping", {})
    hsqc_shifts = config.get("hsqc_shifts", {})
    for res in sorted(grouped_profiles.keys()):
        profiles.append({
            "residue": res,
            "full_residue": residue_mapping.get(res, res),
            "cs_hsqc": hsqc_shifts.get(res),
            "experiments": grouped_profiles[res]
        })

    return {"profiles": profiles}


# 15N gyromagnetic ratio relative to 1H
GAMMA_N15_RATIO = 0.10136  # γ(15N) / γ(1H)


@router.post("/{analysis_uuid}/cest/generate")
def generate_cest_files(
    request: dict,
    analysis: models.Analysis = Depends(get_analysis),
    db: Session = Depends(database.get_db),
    current_user: models.User = Depends(security.get_current_user),
):
    if analysis.analysis_type != "15N-CEST":
        raise HTTPException(status_code=400, detail="Only for 15N-CEST analyses")

    spectrum_ids = request.get("spectrum_ids", [])
    if not spectrum_ids:
        raise HTTPException(status_code=400, detail="No spectra selected")

    project = analysis.project
    ctx = getattr(analysis, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.WRITE, db=db)

    spectra = get_project_spectra_or_400(db, analysis.project_id, spectrum_ids)
    if not spectra:
        raise HTTPException(status_code=404, detail="No spectra found")

    if ctx is not None:
        for spec in spectra:
            for f in ("file_path", "results_json_path", "f3list_path"):
                val = getattr(spec, f, None)
                if val:
                    authorize_or_http(ctx, val, PathCapability.READ, base_dir=project.local_directory_path, db=db)

    run_dir = authorized_run_dir(analysis, "cest_fitting", PathCapability.WRITE)
    data_dir = os.path.join(run_dir, "data")
    experiments_dir = os.path.join(run_dir, "experiments")
    os.makedirs(data_dir, exist_ok=True)
    os.makedirs(experiments_dir, exist_ok=True)

    generated_data_files = {}
    experiment_tomls = []
    metadata = {}
    skipped_reasons = []
    hsqc_shifts: dict = {}

    config_path = os.path.join(run_dir, "config.json")
    existing_cfg_temp = {}
    if os.path.exists(config_path):
        try:
            with open_project_file(analysis.project, config_path, "r") as f:
                existing_cfg_temp = json.load(f)
        except Exception:
            pass

    module_name = request.get("selected_module") or request.get("module_name") or existing_cfg_temp.get("selected_module") or "cest_15n"
    
    param_cfg_temp = existing_cfg_temp.get("parameter_config") or {}
    excluded_residues = list(set(
        request.get("excluded_residues", [])
        or param_cfg_temp.get("excludedResidues", [])
        or existing_cfg_temp.get("excluded_residues", [])
        or []
    ))

    base_block_settings = dict(request)
    base_block_settings.update({
        "module_name": module_name,
    })

    for spectrum in spectra:
        b1 = getattr(spectrum, "b1", None)
        b0 = getattr(spectrum, "b0", None)
        if b1 is None or b0 is None:
            skipped_reasons.append(f"Spectrum '{spectrum.name}': missing B1 or B0")
            continue

        b1_label = f"{b0:.0f}MHz_{b1:.0f}hz"
        b1_dir = os.path.join(data_dir, b1_label)
        
        offsets_by_spec = request.get("filter_offsets_by_spectrum") or existing_cfg_temp.get("filter_offsets_by_spectrum")
        raw_filter_offsets = request.get("filter_offsets") or existing_cfg_temp.get("filter_offsets")
        spec_offsets = None
        if isinstance(offsets_by_spec, dict):
            spec_offsets = offsets_by_spec.get(spectrum.id) or offsets_by_spec.get(str(spectrum.id))
        if spec_offsets is None and isinstance(raw_filter_offsets, dict):
            spec_offsets = (
                raw_filter_offsets.get(spectrum.id) or raw_filter_offsets.get(str(spectrum.id)) or
                raw_filter_offsets.get(b1_label) or raw_filter_offsets.get(str(b1)) or
                raw_filter_offsets.get(f"{b1:.0f}hz")
            )
        
        filter_offsets = None
        if spec_offsets is not None and isinstance(spec_offsets, list):
            filter_offsets = spec_offsets
        elif isinstance(raw_filter_offsets, list) and raw_filter_offsets:
            adapted = []
            has_carrier = False
            for pair in raw_filter_offsets:
                if isinstance(pair, (list, tuple)) and len(pair) == 2:
                    if float(pair[0]) == 0.0:
                        adapted.append([0.0, float(b1)])
                        has_carrier = True
                    else:
                        adapted.append([float(pair[0]), float(pair[1])])
            if not has_carrier:
                adapted.insert(0, [0.0, float(b1)])
            filter_offsets = adapted
        
        block_settings = dict(base_block_settings)
        if filter_offsets is not None:
            block_settings["filter_offsets"] = filter_offsets
        else:
            block_settings["filter_offsets"] = [[0.0, float(b1)]]

        exp_filename = validate_clean_child_name(f"{module_name}_{b1_label}.toml")
        exp_path = os.path.join(experiments_dir, exp_filename)
        
        try:
            gen_exp = build_cest_experiment(
                block_settings=block_settings,
                spectrum=spectrum,
                out_data_dir=b1_dir,
                toml_path=exp_path,
                include=[],
                exclude=excluded_residues
            )
            
            experiment_tomls.append({
                "b1": b1,
                "b1_label": b1_label,
                "filename": exp_filename,
                "path": exp_path,
                "toml_content": gen_exp.toml_content,
                "residue_count": len(gen_exp.written_data_files),
            })
            
            for res_label, fp in gen_exp.written_data_files.items():
                generated_data_files[f"{res_label}:{b1_label}"] = fp
            for ip in gen_exp.inspection_profiles:
                if ip.get("cs_hsqc") is not None and ip.get("residue") not in hsqc_shifts:
                    hsqc_shifts[ip["residue"]] = ip["cs_hsqc"]
                
            metadata[b1_label] = {
                "b1": b1,
                "b0": b0,
                "carrier": getattr(spectrum, "carrier", 0.0),
            }
        except ValueError as e:
            skipped_reasons.append(str(e))

    if not experiment_tomls or not generated_data_files:
        error_detail = "Failed to generate CEST data files. " + " ".join(skipped_reasons)
        raise HTTPException(status_code=400, detail=error_detail)

    existing_config = {}
    if os.path.exists(config_path):
        with open_project_file(analysis.project, config_path, "r") as f:
            existing_config = json.load(f)

    existing_config["data_files"] = generated_data_files
    existing_config["experiments_dir"] = experiments_dir
    existing_config["data_dir"] = data_dir
    existing_config["spectrum_ids"] = spectrum_ids
    existing_config["generatedExperiments"] = experiment_tomls
    existing_config["metadata"] = metadata
    existing_config["hsqc_shifts"] = hsqc_shifts
    existing_config["use_height"] = bool(request.get("use_height", False))
    write_experiment_tomls(sync_masks_into_experiments(existing_config), run_dir)

    with open_project_file(analysis.project, config_path, "w") as f:
        json.dump(existing_config, f, indent=2)


    # Update analysis parameters for frontend
    params = json.loads(analysis.parameters) if analysis.parameters else {}
    params["experiments_dir"] = experiments_dir
    params["data_dir"] = data_dir
    params["config_path"] = config_path
    analysis.parameters = json.dumps(params)
    db.commit()

    return {
        "message": "CEST data files and experiment TOMLs generated",
        "experiments": experiment_tomls,
        "total_residues": sum([e.get("residue_count", 0) for e in experiment_tomls]),
        "total_data_files": len(generated_data_files),
        "run_dir": run_dir,
    }
