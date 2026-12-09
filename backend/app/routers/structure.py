"""
Structure Viewer API endpoints.

Provides endpoints for managing protein structure files, mapping NMR data onto
structures, and exporting publication-ready PyMOL/ChimeraX scripts.
"""

from __future__ import annotations

import os
import json
import logging
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from .. import models, database, security
from ..features import structure_viewer_enabled
from ..services.path_utils import resolve_existing_path
from .deps import get_project, get_analysis
from ..schemas import (
    StructureFileInfo,
    StructureFileListResponse,
    FetchStructureRequest,
    StructureSourcesResponse,
    StructureSourceInfo,
    StepInfo,
    MetricsRequest,
    MetricsResponse,
    MetricInfo,
    MappingRequest,
    MappingResponse,
    MappedResidue,
    MatchReport,
    AutoOffsetRequest,
    AutoOffsetResponse,
    ExportRequest,
    ViewerSettings,
    ViewerSettingsResponse,
    ViewerSettingsUpdate,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/projects/{project_uuid}/structure", tags=["structure"])

# Feature flag guard
def _check_feature_enabled():
    if not structure_viewer_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Structure viewer is not enabled. Set RESOFLOW_ENABLE_STRUCTURE_VIEWER=true to enable."
        )

# --- Structure file management ---

@router.get("/files", response_model=StructureFileListResponse)
def list_structure_files(
    project: models.Project = Depends(get_project),
):
    """List structure files in the project's structures/ directory."""
    _check_feature_enabled()
    
    structures_dir = os.path.join(project.local_directory_path, "structures")
    if not os.path.exists(structures_dir):
        return StructureFileListResponse(files=[])
    
    files = []
    for fname in sorted(os.listdir(structures_dir)):
        fpath = os.path.join(structures_dir, fname)
        if not os.path.isfile(fpath):
            continue
        
        # Determine format from extension
        ext = fname.lower().split('.')[-1]
        fmt_map = {
            "pdb": "pdb", "ent": "pdb",
            "cif": "cif", "mmcif": "mmcif", "bcif": "bcif",
        }
        fmt = fmt_map.get(ext, "unknown")
        
        stat = os.stat(fpath)
        files.append(StructureFileInfo(
            filename=fname,
            path=os.path.join("structures", fname),
            format=fmt,
            size=stat.st_size,
            uploaded_at=datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            source="upload",
            source_id=None,
        ))
    
    return StructureFileListResponse(files=files)


@router.post("/files", response_model=StructureFileInfo)
async def upload_structure_file(
    file: UploadFile = File(...),
    project: models.Project = Depends(get_project),
):
    """Upload a PDB/mmCIF structure file."""
    _check_feature_enabled()
    
    # Validate extension
    fname = file.filename or ""
    ext = fname.lower().split('.')[-1] if '.' in fname else ""
    allowed_ext = {"pdb", "ent", "cif", "mmcif", "bcif"}
    if ext not in allowed_ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file extension. Allowed: {', '.join(allowed_ext)}"
        )
    
    # Validate file size (100 MB default limit)
    max_size = 100 * 1024 * 1024
    content = await file.read()
    if len(content) > max_size:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File too large (max {max_size // (1024*1024)} MB)"
        )
    
    # Save to project structures/ directory
    structures_dir = os.path.join(project.local_directory_path, "structures")
    os.makedirs(structures_dir, exist_ok=True)
    
    fpath = os.path.join(structures_dir, fname)
    with open(fpath, "wb") as f:
        f.write(content)
    
    stat = os.stat(fpath)
    fmt_map = {"pdb": "pdb", "ent": "pdb", "cif": "cif", "mmcif": "mmcif", "bcif": "bcif"}
    
    return StructureFileInfo(
        filename=fname,
        path=os.path.join("structures", fname),
        format=fmt_map.get(ext, "unknown"),
        size=stat.st_size,
        uploaded_at=datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        source="upload",
        source_id=None,
    )


@router.post("/files/fetch", response_model=StructureFileInfo)
def fetch_structure_file(
    request: FetchStructureRequest,
    project: models.Project = Depends(get_project),
):
    """Fetch a structure from RCSB (PDB ID) or AlphaFold DB (UniProt ID)."""
    _check_feature_enabled()
    
    # This is a stub - actual implementation will use httpx to fetch from RCSB/AlphaFold
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Structure fetching from RCSB/AlphaFold not yet implemented"
    )


@router.delete("/files/{filename}", status_code=status.HTTP_204_NO_CONTENT)
def delete_structure_file(
    filename: str,
    project: models.Project = Depends(get_project),
):
    """Delete a structure file."""
    _check_feature_enabled()
    
    structures_dir = os.path.join(project.local_directory_path, "structures")
    fpath = os.path.join(structures_dir, filename)
    
    if not os.path.exists(fpath):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Structure file not found"
        )
    
    os.remove(fpath)
    return None


# --- Source analysis listing ---

@router.get("/sources", response_model=StructureSourcesResponse)
def list_structure_sources(
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """List completed analyses in the project that can be used as structure mapping sources."""
    _check_feature_enabled()
    
    analyses = db.query(models.Analysis).filter(
        models.Analysis.project_id == project.id,
        models.Analysis.status == "COMPLETED",
        models.Analysis.analysis_type.in_(["15N-CEST", "CEST", "CPMG", "EXCHANGE", "R1", "R2", "HETNOE", "SDM"])
    ).order_by(models.Analysis.created_at.desc()).all()
    
    sources = []
    for analysis in analyses:
        # Get steps from results bundle
        from ..services.results_bundle import store, is_bundle_valid
        run_dir = _get_analysis_run_dir(analysis)
        steps = []
        fit_mode = "global"
        
        if run_dir and os.path.exists(run_dir) and is_bundle_valid(run_dir):
            try:
                summary = store.get_summary(run_dir)
                step_order = summary.get("step_order", [])
                primary_step = summary.get("primary_step", "")
                is_multi_step = summary.get("is_multi_step", False)
                fit_mode = summary.get("fit_mode", "global")
                
                for sname in step_order:
                    step_summary = summary.get("steps", {}).get(sname, {})
                    residue_count = len(step_summary.get("residues", {}))
                    steps.append(StepInfo(
                        name=sname,
                        is_primary=(sname == primary_step),
                        residue_count=residue_count
                    ))
            except Exception as e:
                logger.warning(f"Could not read steps for analysis {analysis.analysis_uuid}: {e}")
        
        if not steps:
            # Fallback: single step
            steps.append(StepInfo(name="STEP1", is_primary=True, residue_count=0))
        
        sources.append(StructureSourceInfo(
            analysis_uuid=analysis.analysis_uuid,
            name=analysis.name,
            analysis_type=analysis.analysis_type,
            status=analysis.status,
            steps=steps,
            fit_mode=fit_mode,
        ))
    
    return StructureSourcesResponse(sources=sources)


def _get_analysis_run_dir(analysis: models.Analysis) -> str:
    """Resolve the directory containing fitting results for an analysis."""
    project = analysis.project
    atype = (analysis.analysis_type or "").upper()
    if atype == "CPMG":
        folder_name = "cpmg_fitting"
    elif atype == "EXCHANGE":
        folder_name = "exchange_fitting"
    elif atype == "SDM":
        folder_name = "sdm_fitting"
    elif atype in ("R1", "R2", "HETNOE"):
        folder_name = f"{analysis.analysis_type.lower()}_fitting"
    else:
        folder_name = "cest_fitting"
    
    if analysis.results_path and os.path.exists(analysis.results_path):
        if os.path.isdir(analysis.results_path):
            return analysis.results_path
        return os.path.dirname(analysis.results_path)
    
    return os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid)


# --- Metric catalogue ---

@router.get("/metrics", response_model=MetricsResponse)
def get_available_metrics(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Get available metrics for a source analysis and step."""
    _check_feature_enabled()
    
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid,
        models.Analysis.project_id == project.id
    ).first()
    
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    
    # This is a stub - actual implementation will read from results bundle
    # and build metric catalogue based on analysis type and step data
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Metric catalogue not yet implemented"
    )


# --- Residue mapping ---

@router.get("/mapping", response_model=MappingResponse)
def get_residue_mapping(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Get per-residue metric values mapped onto structure residues."""
    _check_feature_enabled()
    
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid,
        models.Analysis.project_id == project.id
    ).first()
    
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    
    # This is a stub - actual implementation will:
    # 1. Read metric values from results bundle (store.get_summary / store.get_residue)
    # 2. Parse structure file (BioPython)
    # 3. Map NMR residue numbers to structure residue numbers
    # 4. Return mapped residues with match report
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Residue mapping not yet implemented"
    )


@router.post("/auto-offset", response_model=AutoOffsetResponse)
def auto_detect_offset(
    request: AutoOffsetRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Auto-detect residue number offset by matching residue types."""
    _check_feature_enabled()
    
    # This is a stub - actual implementation will:
    # 1. Get NMR residue keys from analysis
    # 2. Parse structure file for residue names
    # 3. Slide offset to maximize 1-letter type matches
    # 4. Return best offset with match report
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Auto-offset detection not yet implemented"
    )


# --- Export scripts ---

@router.get("/export/pymol")
def export_pymol_script(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    scale: str = Query("linear"),
    range_mode: str = Query("auto"),
    manual_min: Optional[float] = Query(None),
    manual_max: Optional[float] = Query(None),
    palette: str = Query("viridis"),
    no_data_style: str = Query("thin_grey"),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate PyMOL script (.pml) for the current view."""
    _check_feature_enabled()
    
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="PyMOL export not yet implemented"
    )


@router.get("/export/chimerax")
def export_chimerax_script(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    scale: str = Query("linear"),
    range_mode: str = Query("auto"),
    manual_min: Optional[float] = Query(None),
    manual_max: Optional[float] = Query(None),
    palette: str = Query("viridis"),
    no_data_style: str = Query("thin_grey"),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate ChimeraX .defattr + .cxc scripts (as ZIP)."""
    _check_feature_enabled()
    
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="ChimeraX export not yet implemented"
    )


@router.get("/export/csv")
def export_mapping_csv(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Export residue mapping as CSV."""
    _check_feature_enabled()
    
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="CSV export not yet implemented"
    )


@router.get("/export/png")
def export_png_snapshot(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    scale: str = Query("linear"),
    range_mode: str = Query("auto"),
    manual_min: Optional[float] = Query(None),
    manual_max: Optional[float] = Query(None),
    palette: str = Query("viridis"),
    no_data_style: str = Query("thin_grey"),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Export PNG snapshot of the viewer."""
    _check_feature_enabled()
    
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="PNG export not yet implemented"
    )


# --- Viewer settings persistence ---

@router.get("/settings", response_model=ViewerSettingsResponse)
def get_viewer_settings(
    project: models.Project = Depends(get_project),
):
    """Get saved viewer settings for the project."""
    _check_feature_enabled()
    
    # Settings stored in project.settings JSON column
    raw = project.settings or {}
    structure_settings = raw.get("structure_viewer", {})
    
    settings = ViewerSettings(
        structure_file=structure_settings.get("structure_file"),
        analysis_uuid=structure_settings.get("analysis_uuid"),
        step=structure_settings.get("step"),
        metric_key=structure_settings.get("metric_key"),
        chain=structure_settings.get("chain", "A"),
        offset=structure_settings.get("offset", 0),
        all_chains=structure_settings.get("all_chains", False),
        scale=structure_settings.get("scale", "linear"),
        range_mode=structure_settings.get("range_mode", "auto"),
        manual_min=structure_settings.get("manual_min"),
        manual_max=structure_settings.get("manual_max"),
        palette=structure_settings.get("palette", "viridis"),
        no_data_style=structure_settings.get("no_data_style", "thin_grey"),
        use_abs_for_thickness=structure_settings.get("use_abs_for_thickness", True),
        color_by_signed_value=structure_settings.get("color_by_signed_value", True),
    )
    
    return ViewerSettingsResponse(settings=settings)


@router.patch("/settings", response_model=ViewerSettingsResponse)
def update_viewer_settings(
    update: ViewerSettingsUpdate,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Update viewer settings (partial update)."""
    _check_feature_enabled()
    
    raw = project.settings or {}
    structure_settings = raw.get("structure_viewer", {})
    
    # Apply partial update
    update_dict = update.model_dump(exclude_unset=True, exclude_none=True)
    structure_settings.update(update_dict)
    
    raw["structure_viewer"] = structure_settings
    project.settings = raw
    
    db.commit()
    db.refresh(project)
    
    # Return updated settings
    settings = ViewerSettings(
        structure_file=structure_settings.get("structure_file"),
        analysis_uuid=structure_settings.get("analysis_uuid"),
        step=structure_settings.get("step"),
        metric_key=structure_settings.get("metric_key"),
        chain=structure_settings.get("chain", "A"),
        offset=structure_settings.get("offset", 0),
        all_chains=structure_settings.get("all_chains", False),
        scale=structure_settings.get("scale", "linear"),
        range_mode=structure_settings.get("range_mode", "auto"),
        manual_min=structure_settings.get("manual_min"),
        manual_max=structure_settings.get("manual_max"),
        palette=structure_settings.get("palette", "viridis"),
        no_data_style=structure_settings.get("no_data_style", "thin_grey"),
        use_abs_for_thickness=structure_settings.get("use_abs_for_thickness", True),
        color_by_signed_value=structure_settings.get("color_by_signed_value", True),
    )
    
    return ViewerSettingsResponse(settings=settings)