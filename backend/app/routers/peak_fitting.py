"""Peak fitting API endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session
import json
import os
import io
import tempfile
import logging
import traceback

from .. import models, schemas, database
from ..services.fitting.service import (
    run_peak_fitting, 
    preview_clusters, 
    fit_single_cluster,
    export_clusters_pdf,
    dispatch_fitting_job
)
from ..services.fitting import cluster_surfaces
from ..services.fitting.fit_check import mark_problems
from ..services.fitting.plane_axis import plane_axis
from .. services.json_sync import save_fitting_to_json, sync_project_to_json
from ..services.path_auth import PathCapability, open_project_file
from .deps import (
    authorize_existing_or_http,
    authorize_or_http,
    get_spectrum,
    require_project_dir,
)

router = APIRouter(
    prefix="/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting",
    tags=["peak-fitting"],
)


def _authorize_spectrum_inputs(
    spectrum: models.Spectrum,
    db: Session,
    *,
    require_project_write: bool = False,
) -> None:
    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is None:
        return
    base_dir = spectrum.project.local_directory_path if spectrum.project else None
    if require_project_write and spectrum.project:
        require_project_dir(spectrum.project, ctx, PathCapability.WRITE, db=db)
    if spectrum.file_path:
        authorize_or_http(ctx, spectrum.file_path, PathCapability.READ, must_exist=True, db=db)
    if spectrum.peaklist_path:
        authorize_or_http(
            ctx, spectrum.peaklist_path, PathCapability.READ, must_exist=True, base_dir=base_dir, db=db
        )


# Removed local _get_spectrum in favor of deps.get_spectrum


@router.post("/run", response_model=schemas.JobStatus)
def run_fitting(
    request: schemas.PeakFittingRequest,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Execute peak fitting on a spectrum as a background job."""

    _authorize_spectrum_inputs(spectrum, db, require_project_write=True)

    # Validate file paths exist
    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(
            status_code=400,
            detail="Spectrum .ft2 file not found on disk.",
        )
    if not spectrum.peaklist_path or not os.path.exists(spectrum.peaklist_path):
        raise HTTPException(
            status_code=400,
            detail="Peaklist file not found on disk.",
        )

    try:
        params = request.model_dump()
        # Referencing correction saved on the spectrum, so a fit started without a
        # fresh preview still reads the peak list at the corrected positions.
        params["x_shift_offset"] = spectrum.x_shift_offset or 0.0
        params["y_shift_offset"] = spectrum.y_shift_offset or 0.0
        # Exclusions saved on the spectrum apply to every fit, whichever client
        # asked for it. Matched by residue number, so "23" drops "23N" and "G23".
        from ..services.fitting.residue_exclusion import filter_excluded_peaks

        if params.get("peaks"):
            kept, dropped = filter_excluded_peaks(params["peaks"], spectrum.excluded_residues)
            if dropped:
                logging.info(
                    "Peak fit on %s: %d peak(s) skipped as excluded residues",
                    spectrum.name,
                    len(dropped),
                )
            params["peaks"] = kept

        job = dispatch_fitting_job(
            spectrum_id=spectrum.id,
            project_id=spectrum.project_id,
            request_params=params,
            db=db
        )
        return job
    except Exception as e:
        logging.error(f"Dispatch failed: {str(e)}\n{traceback.format_exc()}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to start background job: {str(e)}",
        )

@router.get("/jobs/{job_id}", response_model=schemas.JobStatus)
def get_job_status(
    job_id: int,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Get the status of a specific background job."""
    job = db.query(models.Job).filter(models.Job.id == job_id, models.Job.spectrum_id == spectrum.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found in this spectrum")
    return job

@router.get("/jobs/{job_id}/logs")
def get_job_logs(
    job_id: int,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Retrieve logs for a specific background job."""
    job = db.query(models.Job).filter(models.Job.id == job_id, models.Job.spectrum_id == spectrum.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found in this spectrum")
    
    if not job.log_path:
        return {"logs": "No logs found for this job yet."}
    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is not None:
        authorize_or_http(ctx, job.log_path, PathCapability.READ, db=db)
    if not os.path.exists(job.log_path):
        return {"logs": "No logs found for this job yet."}
        
    try:
        with open_project_file(spectrum.project, job.log_path, 'r') as f:
            logs = f.read()
        return {"logs": logs}
    except Exception as e:
        return {"logs": f"Error reading logs: {str(e)}"}


@router.get("/latest-job", response_model=schemas.JobStatus)
def get_latest_job(
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Retrieve the latest job for this spectrum."""
    job = (
        db.query(models.Job)
        .filter(models.Job.spectrum_id == spectrum.id)
        .order_by(models.Job.id.desc())
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="No jobs found for this spectrum")
    return job


@router.post("/preview-clusters", response_model=schemas.ClusterPreviewResponse)
def cluster_preview(
    request: schemas.ClusterPreviewRequest,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Run clustering only (no fitting) for preview."""

    _authorize_spectrum_inputs(spectrum, db)

    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(
            status_code=400, 
            detail="Spectrum .ft2 file not found on disk. Check the file_path in General Information."
        )
    if not spectrum.peaklist_path or not os.path.exists(spectrum.peaklist_path):
        raise HTTPException(
            status_code=400, 
            detail="Peaklist file not found on disk. Set the peaklist_path in General Information first."
        )

    try:
        result = preview_clusters(
            spectrum_path=spectrum.file_path,
            peaklist_path=spectrum.peaklist_path,
            peaklist_format=request.peaklist_format,
            dims=request.dims,
            x_radius_ppm=request.x_radius_ppm,
            y_radius_ppm=request.y_radius_ppm,
            clustering_method=request.clustering_method,
            struc_el=request.struc_el,
            struc_size=request.struc_size,
            noise=request.noise,
            use_persistent_peaktable=request.use_persistent_peaktable,
            x_shift_offset=spectrum.x_shift_offset or 0.0,
            y_shift_offset=spectrum.y_shift_offset or 0.0,
        )
        # Attempt to create the response manually to catch Pydantic validation errors inside our try block
        validated_response = schemas.ClusterPreviewResponse(**result)
        return validated_response
    except Exception:
        logging.exception("Cluster preview failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(
            status_code=500,
            detail="Cluster preview failed. Please check server logs.",
        )


@router.post("/recluster", response_model=schemas.ClusterPreviewResponse)
def recluster(
    request: schemas.ReclusterRequest,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Recluster peaks using specific frontend-provided peaks (preserves custom individual radii)."""

    _authorize_spectrum_inputs(spectrum, db)

    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(status_code=400, detail="Spectrum file not found on disk.")
    if not spectrum.peaklist_path or not os.path.exists(spectrum.peaklist_path):
        raise HTTPException(status_code=400, detail="Peaklist file not found on disk.")

    from ..services.fitting.service import recluster_peaks
    try:
        result = recluster_peaks(
            spectrum_path=spectrum.file_path,
            peaklist_path=spectrum.peaklist_path,
            peaks=request.peaks,
            peaklist_format=request.peaklist_format,
            dims=request.dims,
            clustering_method=request.clustering_method,
            struc_el=request.struc_el,
            struc_size=request.struc_size,
            noise=request.noise,
            use_persistent_peaktable=request.use_persistent_peaktable,
        )
        validated_response = schemas.ClusterPreviewResponse(**result)
        return validated_response
    except Exception:
        logging.exception("Reclustering failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(status_code=500, detail="Reclustering failed. Please check server logs.")


@router.post("/fit-cluster", response_model=schemas.SingleClusterFitResponse)
def fit_cluster(
    request: schemas.SingleClusterFitRequest,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Fit a single cluster on the first plane and return 3D surface data."""

    _authorize_spectrum_inputs(spectrum, db)

    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(status_code=400, detail="Spectrum file not found on disk.")
    if not spectrum.peaklist_path or not os.path.exists(spectrum.peaklist_path):
        raise HTTPException(status_code=400, detail="Peaklist file not found on disk.")

    try:
        result = fit_single_cluster(
            spectrum_path=spectrum.file_path,
            peaklist_path=spectrum.peaklist_path,
            cluster_id=request.cluster_id,
            peaks=request.peaks,
            peaklist_format=request.peaklist_format,
            dims=request.dims,
            x_radius_ppm=request.x_radius_ppm,
            y_radius_ppm=request.y_radius_ppm,
            lineshape=request.lineshape,
            fit_method=request.fit_method,
            clustering_method=request.clustering_method,
            struc_el=request.struc_el,
            struc_size=request.struc_size,
            noise=request.noise,
            to_fix=request.to_fix,
            use_persistent_peaktable=request.use_persistent_peaktable,
        )
        mark_problems(result.get("fit_params") or [])
        return result
    except Exception:
        logging.exception("Cluster fitting failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(
            status_code=500,
            detail="Cluster fitting failed. Please check server logs.",
        )

def _load_saved_fit(spectrum: models.Spectrum, db: Session) -> dict:
    """Read the saved fit of a spectrum, following a results file that has moved."""
    if not spectrum.is_fitted or not spectrum.results_json_path:
        raise HTTPException(status_code=404, detail="Fitting results not found for this spectrum")

    ctx = getattr(spectrum, "_path_auth_ctx", None)
    base_dir = spectrum.project.local_directory_path if spectrum.project else None
    if ctx is not None:
        auth = authorize_existing_or_http(
            ctx, spectrum.results_json_path, PathCapability.READ, base_dir=base_dir, db=db
        )
        resolved = auth.str_path if auth else None
    else:
        from ..services.path_utils import find_existing_path
        resolved = find_existing_path(spectrum.results_json_path, base_dir)
    if resolved and os.path.exists(resolved):
        if resolved != spectrum.results_json_path:
            spectrum.results_json_path = resolved
            db.commit()
            sync_project_to_json(db, spectrum.project, auth_ctx=ctx)
    else:
        raise HTTPException(
            status_code=404,
            detail=f"Fitting results JSON file not found on disk: {spectrum.results_json_path}"
        )
        
    try:
        with open_project_file(spectrum.project, spectrum.results_json_path, 'r') as f:
            return json.load(f)
    except Exception:
        logging.exception("Failed to load fitting results for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(status_code=500, detail="Failed to load fitting results. Please check server logs.")


@router.get("/results", response_model=schemas.PeakFittingResponse)
def get_fitting_results(
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Load previously saved fitting results; a plane in which a peak was lost has a `problem`."""
    saved = _load_saved_fit(spectrum, db)
    mark_problems(saved.get("results", []))
    return saved


def _open_fitted_spectrum(spectrum: models.Spectrum, db: Session):
    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is not None and spectrum.file_path:
        authorize_or_http(ctx, spectrum.file_path, PathCapability.READ, db=db)
    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise cluster_surfaces.SurfaceError("Spectrum file not found on disk.")
    return cluster_surfaces.read_planes(spectrum.file_path)


@router.get("/results/planes", response_model=schemas.FittedPlanesResponse)
def get_fitted_planes(
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """What each plane was recorded with, and how well every cluster was fitted in it."""
    clusters = cluster_surfaces.group_by_cluster(
        cluster_surfaces.flatten_results(_load_saved_fit(spectrum, db).get("results", []))
    )
    n_planes = 1 + max((plane for planes in clusters.values() for plane in planes), default=-1)

    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is not None:
        base_dir = spectrum.project.local_directory_path if spectrum.project else None
        for path in (spectrum.f3list_path, spectrum.vclist_path, spectrum.vdlist_path):
            if path:
                authorize_or_http(ctx, path, PathCapability.READ, base_dir=base_dir, db=db)

    # The table and the profiles stay useful without the spectrum, so its absence is no error.
    misfits, message = {}, None
    try:
        misfits = cluster_surfaces.cluster_misfits(_open_fitted_spectrum(spectrum, db), clusters)
    except cluster_surfaces.SurfaceError as exc:
        message = str(exc)
    except HTTPException:
        raise
    except Exception:
        logging.exception("Misfit calculation failed for spectrum %s", spectrum.spectrum_uuid)
        message = "The spectrum could not be read. Please check server logs."
    return {
        "n_planes": n_planes,
        "axis": plane_axis(spectrum, n_planes),
        "misfits": misfits,
        "message": message,
    }


@router.get(
    "/results/clusters/{cluster_id}/planes/{plane}",
    response_model=schemas.ClusterSurfaceResponse,
)
def get_cluster_surface(
    cluster_id: int,
    plane: int,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Data, fitted model and residual of one cluster in one plane."""
    clusters = cluster_surfaces.group_by_cluster(
        cluster_surfaces.flatten_results(_load_saved_fit(spectrum, db).get("results", []))
    )
    if plane not in clusters.get(cluster_id, {}):
        raise HTTPException(status_code=404, detail="This cluster was not fitted in this plane.")
    try:
        return cluster_surfaces.cluster_surface(
            _open_fitted_spectrum(spectrum, db), clusters[cluster_id], cluster_id, plane
        )
    except cluster_surfaces.SurfaceError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except HTTPException:
        raise
    except Exception:
        logging.exception("Cluster surface failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(status_code=500, detail="The cluster could not be drawn. Please check server logs.")


@router.post("/export-pdf")
def export_pdf_report(
    request: schemas.ExportPDFRequest,
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Export all fitted clusters as a multi-page PDF report."""

    _authorize_spectrum_inputs(spectrum, db)

    if not spectrum.file_path or not os.path.exists(spectrum.file_path):
        raise HTTPException(status_code=400, detail="Spectrum file not found on disk.")
    if not spectrum.peaklist_path or not os.path.exists(spectrum.peaklist_path):
        raise HTTPException(status_code=400, detail="Peaklist file not found on disk.")

    try:
        pdf_buffer = export_clusters_pdf(
            spectrum_path=spectrum.file_path,
            peaklist_path=spectrum.peaklist_path,
            results=request.results,
            peaklist_format=request.peaklist_format,
            dims=request.dims,
            lineshape=request.lineshape,
        )
        return StreamingResponse(
            pdf_buffer,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"attachment; filename=spectrum_{spectrum.spectrum_uuid}_report.pdf"
            }
        )
    except Exception:
        logging.exception("PDF export failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(
            status_code=500,
            detail="PDF export failed. Please check server logs.",
        )


@router.post("/restore", response_model=schemas.PeakFittingResponse)
def restore_fitting(
    spectrum: models.Spectrum = Depends(get_spectrum),
    db: Session = Depends(database.get_db),
):
    """Restore the previous fitting result from backup."""
    
    if not spectrum.results_json_path:
        raise HTTPException(status_code=400, detail="No fitting results path defined for this spectrum")

    ctx = getattr(spectrum, "_path_auth_ctx", None)
    if ctx is not None:
        authorize_or_http(ctx, spectrum.results_json_path, PathCapability.WRITE, db=db)

    bak_path = spectrum.results_json_path.replace(".json", "_bak.json")
    if ctx is not None:
        authorize_or_http(ctx, bak_path, PathCapability.WRITE, db=db)
    if not os.path.exists(bak_path):
        raise HTTPException(status_code=404, detail="Backup file not found")
        
    import shutil
    try:
        # Swap current and backup
        if os.path.exists(spectrum.results_json_path):
            temp_path = spectrum.results_json_path.replace(".json", "_tmp.json")
            shutil.move(spectrum.results_json_path, temp_path)
            shutil.move(bak_path, spectrum.results_json_path)
            shutil.move(temp_path, bak_path)
            
            # Swap logs too
            fitting_dir = os.path.dirname(spectrum.results_json_path)
            log_path = os.path.join(fitting_dir, "fitting.log")
            if os.path.exists(log_path):
                bak_log = log_path.replace(".log", "_bak.log")
                if os.path.exists(bak_log):
                    tmp_log = log_path.replace(".log", "_tmp.log")
                    shutil.move(log_path, tmp_log)
                    shutil.move(bak_log, log_path)
                    shutil.move(tmp_log, bak_log)
        else:
            shutil.move(bak_path, spectrum.results_json_path)
            fitting_dir = os.path.dirname(spectrum.results_json_path)
            bak_log = os.path.join(fitting_dir, "fitting_bak.log")
            if os.path.exists(bak_log):
                shutil.move(bak_log, os.path.join(fitting_dir, "fitting.log"))
                
        spectrum.is_fitted = True
        db.commit()
        
        # Load and return the restored results
        with open_project_file(spectrum.project, spectrum.results_json_path, 'r') as f:
            data = json.load(f)
        mark_problems(data.get("results", []))
        return data
    except Exception:
        logging.exception("Restore failed for spectrum %s", spectrum.spectrum_uuid)
        raise HTTPException(status_code=500, detail="Restore failed. Please check server logs.")
