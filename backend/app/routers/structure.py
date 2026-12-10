"""
Structure Viewer API endpoints.

Provides endpoints for managing protein structure files, mapping NMR data onto
structures, and exporting publication-ready PyMOL/ChimeraX scripts.
"""

from __future__ import annotations

import os
import logging
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from fastapi.responses import FileResponse, StreamingResponse, Response
from sqlalchemy.orm import Session

from .. import models, database, security
from ..features import structure_viewer_enabled
from ..services.path_utils import resolve_existing_path
from ..services.structure.metrics import build_metric_catalogue
from ..services.structure.mapping import (
    parse_structure_file,
    get_nmr_residues_from_analysis,
    get_metric_values,
    map_nmr_to_structure,
    auto_detect_offset as mapping_auto_detect_offset,
    has_label_numbering,
)
from ..services.structure.export_scripts import (
    build_pymol_script,
    build_chimerax_files,
    build_csv_export,
    build_chimerax_zip,
)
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
    StructureChainInfo,
    StructureChainsResponse,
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


def _resolve_structure_path(project: models.Project, relative: str) -> str:
    """Resolve a project-relative structure path (host or container) to a file."""
    path = os.path.join(project.local_directory_path, relative)
    resolved = resolve_existing_path(path) or path
    if not os.path.isfile(resolved):
        raise HTTPException(status_code=404, detail="Structure file not found on disk")
    return resolved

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


@router.get("/files/{filename}")
def download_structure_file(
    filename: str,
    project: models.Project = Depends(get_project),
):
    """Serve a structure file from the project's structures/ directory.

    Exists because the generic ``/api/fs/read`` endpoint is confined to the
    configured browse roots, while Mol* needs the raw coordinates. Ownership is
    enforced by ``get_project``; the basename check blocks path traversal.
    """
    _check_feature_enabled()

    if os.path.basename(filename) != filename or filename in ("", ".", ".."):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid structure file name",
        )

    structures_dir = os.path.join(project.local_directory_path, "structures")
    fpath = os.path.join(structures_dir, filename)

    if not os.path.isfile(fpath):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Structure file not found",
        )

    ext = filename.lower().rsplit(".", 1)[-1]
    media_type = {
        "pdb": "chemical/x-pdb",
        "ent": "chemical/x-pdb",
        "cif": "chemical/x-mmcif",
        "mmcif": "chemical/x-mmcif",
        "bcif": "application/octet-stream",
    }.get(ext, "application/octet-stream")

    return FileResponse(fpath, media_type=media_type, filename=filename)


@router.get("/files/{filename}/chains", response_model=StructureChainsResponse)
def get_structure_chains(
    filename: str,
    project: models.Project = Depends(get_project),
):
    """Chains present in a structure file, in both numbering schemes.

    The viewer uses this to populate the chain picker from real data and to
    disable the auth/label toggle for files that have no label numbering.
    """
    _check_feature_enabled()

    if os.path.basename(filename) != filename or filename in ("", ".", ".."):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid structure file name",
        )

    structure_path = _resolve_structure_path(project, f"structures/{filename}")
    structure_chains = parse_structure_file(structure_path)

    infos = []
    for chain_id, residues in structure_chains.items():
        auth_numbers = [r.auth_seq_id for r in residues]
        label_numbers = [r.label_seq_id for r in residues if r.label_seq_id is not None]
        infos.append(StructureChainInfo(
            id=chain_id,
            residue_count=len(residues),
            auth_range=[min(auth_numbers), max(auth_numbers)] if auth_numbers else [],
            label_range=[min(label_numbers), max(label_numbers)] if label_numbers else [],
            has_label_numbering=bool(label_numbers),
        ))

    return StructureChainsResponse(
        chains=infos,
        has_label_numbering=has_label_numbering(structure_chains),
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
        from ..routers.analysis import _get_analysis_run_dir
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
    
    try:
        metrics = build_metric_catalogue(analysis, step)
        return MetricsResponse(metrics=[MetricInfo(**m) for m in metrics])
    except Exception as e:
        logger.error(f"Error building metric catalogue: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to build metric catalogue: {e}")


# --- Residue mapping ---

@router.get("/mapping", response_model=MappingResponse)
def get_residue_mapping(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    numbering: str = Query("auth", pattern="^(auth|label)$"),
    structure_file: Optional[str] = Query(None),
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
    
    # Determine structure file to use
    if structure_file:
        structure_path = os.path.join(project.local_directory_path, structure_file)
    else:
        # Use first available structure file
        structures_dir = os.path.join(project.local_directory_path, "structures")
        if not os.path.exists(structures_dir):
            raise HTTPException(status_code=404, detail="No structure files in project")
        files = [f for f in os.listdir(structures_dir) if os.path.isfile(os.path.join(structures_dir, f))]
        if not files:
            raise HTTPException(status_code=404, detail="No structure files in project")
        structure_file = files[0]
        structure_path = os.path.join(structures_dir, structure_file)
    
    # Resolve actual path (handle container/host mapping)
    structure_path = resolve_existing_path(structure_path) or structure_path
    
    if not os.path.exists(structure_path):
        raise HTTPException(status_code=404, detail="Structure file not found on disk")
    
    try:
        # Parse structure file
        structure_chains = parse_structure_file(structure_path)
        
        # Get NMR residues from analysis
        nmr_residues = get_nmr_residues_from_analysis(analysis, step)
        
        if not nmr_residues:
            return MappingResponse(
                residues=[],
                match_report=MatchReport(
                    total_nmr=0,
                    total_struct=0,
                    matched=0,
                    type_matches=0,
                    offset_used=offset,
                    chain=chain,
                    all_chains=all_chains,
                    unmatched_nmr=[],
                    unmatched_struct=[],
                )
            )
        
        # Get metric values
        metric_values = get_metric_values(analysis, step, metric_key)
        
        # Get project sequence for type matching
        project_sequence = project.protein_sequence
        if project_sequence:
            # Clean sequence (remove non-letters)
            project_sequence = ''.join(c for c in project_sequence if c.isalpha()).upper()
        
        # Map NMR to structure
        mapped_residues, match_report = map_nmr_to_structure(
            nmr_residues=nmr_residues,
            structure_chains=structure_chains,
            chain=chain,
            offset=offset,
            all_chains=all_chains,
            project_sequence=project_sequence,
            metric_values=metric_values,
            numbering=numbering,
        )
        
        # Convert to response format
        response_residues = [
            MappedResidue(
                nmr_key=r.nmr_key,
                nmr_res_num=r.nmr_res_num,
                nmr_symbol=r.nmr_symbol,
                chain=r.chain,
                struct_res_num=r.struct_res_num,
                struct_ins_code=r.struct_ins_code,
                struct_res_name=r.struct_res_name,
                nmr_res_name=r.nmr_res_name,
                value=r.value,
                error=r.error,
                has_data=r.has_data,
                status=r.status,
                type_match=r.type_match,
                scope=r.scope,
                probe=r.probe,
                struct_auth_res_num=r.struct_auth_res_num,
                struct_label_res_num=r.struct_label_res_num,
            )
            for r in mapped_residues
        ]
        
        return MappingResponse(
            residues=response_residues,
            match_report=MatchReport(
                total_nmr=match_report.total_nmr,
                total_struct=match_report.total_struct,
                matched=match_report.matched,
                type_matches=match_report.type_matches,
                offset_used=match_report.offset_used,
                chain=match_report.chain,
                all_chains=match_report.all_chains,
                unmatched_nmr=match_report.unmatched_nmr,
                unmatched_struct=match_report.unmatched_struct,
                numbering=match_report.numbering,
                numbering_fallback=match_report.numbering_fallback,
            )
        )
    except Exception as e:
        logger.error(f"Error in residue mapping: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Residue mapping failed: {e}")


@router.post("/auto-offset", response_model=AutoOffsetResponse)
def auto_detect_offset(
    request: AutoOffsetRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Auto-detect residue number offset by matching residue types."""
    _check_feature_enabled()
    
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == request.analysis_uuid,
        models.Analysis.project_id == project.id
    ).first()
    
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    
    # Determine structure file
    # Determine structure file: explicit request wins, then first file on disk.
    structure_path = None
    if request.structure_file:
        structure_path = os.path.join(
            project.local_directory_path, request.structure_file
        )
    else:
        structures_dir = os.path.join(project.local_directory_path, "structures")
        if os.path.exists(structures_dir):
            files = [
                f
                for f in sorted(os.listdir(structures_dir))
                if os.path.isfile(os.path.join(structures_dir, f))
            ]
            if files:
                structure_path = os.path.join(structures_dir, files[0])

    if not structure_path:
        raise HTTPException(status_code=404, detail="No structure files in project")

    structure_path = resolve_existing_path(structure_path) or structure_path
    
    if not os.path.exists(structure_path):
        raise HTTPException(status_code=404, detail="Structure file not found on disk")
    
    try:
        structure_chains = parse_structure_file(structure_path)
        nmr_residues = get_nmr_residues_from_analysis(analysis, request.step)
        
        project_sequence = request.sequence
        if not project_sequence and project.protein_sequence:
            project_sequence = ''.join(c for c in project.protein_sequence if c.isalpha()).upper()
        
        # A protein sequence improves the match (residue-type check), but is
        # not required: without one we fall back to residue-number overlap.
        best_offset, report = mapping_auto_detect_offset(
            nmr_residues=nmr_residues,
            structure_chains=structure_chains,
            chain=request.chain,
            project_sequence=project_sequence or "",
            numbering=request.numbering,
        )
        
        return AutoOffsetResponse(
            offset=best_offset,
            matches=report.type_matches,
            total=report.total_nmr,
            report=MatchReport(
                total_nmr=report.total_nmr,
                total_struct=report.total_struct,
                matched=report.matched,
                type_matches=report.type_matches,
                offset_used=report.offset_used,
                chain=report.chain,
                all_chains=report.all_chains,
                unmatched_nmr=report.unmatched_nmr,
                unmatched_struct=report.unmatched_struct,
                numbering=report.numbering,
                numbering_fallback=report.numbering_fallback,
            )
        )
    except Exception as e:
        logger.error(f"Error in auto-offset detection: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Auto-offset detection failed: {e}")


# --- Export scripts ---

def _get_common_export_data(
    analysis_uuid: str,
    step: str,
    metric_key: str,
    chain: str,
    offset: int,
    all_chains: bool,
    scale: str,
    range_mode: str,
    manual_min: Optional[float],
    manual_max: Optional[float],
    palette: str,
    no_data_style: str,
    structure_file: Optional[str],
    project: models.Project,
    db: Session,
) -> tuple:
    """Common data preparation for all export endpoints."""
    analysis = db.query(models.Analysis).filter(
        models.Analysis.analysis_uuid == analysis_uuid,
        models.Analysis.project_id == project.id
    ).first()
    
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    
    # Find metric info
    metrics = build_metric_catalogue(analysis, step)
    metric_info = next((m for m in metrics if m["key"] == metric_key), None)
    if not metric_info:
        raise HTTPException(status_code=404, detail=f"Metric {metric_key} not found for this analysis/step")
    
    # Determine structure file
    if structure_file:
        structure_path = os.path.join(project.local_directory_path, structure_file)
    else:
        structures_dir = os.path.join(project.local_directory_path, "structures")
        if not os.path.exists(structures_dir):
            raise HTTPException(status_code=404, detail="No structure files in project")
        files = [f for f in os.listdir(structures_dir) if os.path.isfile(os.path.join(structures_dir, f))]
        if not files:
            raise HTTPException(status_code=404, detail="No structure files in project")
        structure_file = files[0]
        structure_path = os.path.join(structures_dir, structure_file)
    
    structure_path = resolve_existing_path(structure_path) or structure_path
    
    if not os.path.exists(structure_path):
        raise HTTPException(status_code=404, detail="Structure file not found on disk")
    
    # Parse structure and map residues
    structure_chains = parse_structure_file(structure_path)
    nmr_residues = get_nmr_residues_from_analysis(analysis, step)
    metric_values = get_metric_values(analysis, step, metric_key)
    
    project_sequence = project.protein_sequence
    if project_sequence:
        project_sequence = ''.join(c for c in project_sequence if c.isalpha()).upper()
    
    mapped_residues, match_report = map_nmr_to_structure(
        nmr_residues=nmr_residues,
        structure_chains=structure_chains,
        chain=chain,
        offset=offset,
        all_chains=all_chains,
        project_sequence=project_sequence,
        metric_values=metric_values,
    )
    
    # Convert mapped residues to dict format for export scripts
    mapped_dicts = [
        {
            "nmr_key": r.nmr_key,
            "nmr_res_num": r.nmr_res_num,
            "nmr_symbol": r.nmr_symbol,
            "chain": r.chain,
            "struct_res_num": r.struct_res_num,
            "struct_ins_code": r.struct_ins_code,
            "struct_res_name": r.struct_res_name,
            "nmr_res_name": r.nmr_res_name,
            "value": r.value,
            "error": r.error,
            "has_data": r.has_data,
            "status": r.status,
            "type_match": r.type_match,
            "scope": r.scope,
            "probe": r.probe,
        }
        for r in mapped_residues
    ]
    
    return analysis, metric_info, structure_path, structure_file, mapped_dicts, match_report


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
    reverse: bool = Query(False),
    no_data_style: str = Query("thin_grey"),
    transform: Optional[str] = Query(None),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate PyMOL script (.pml) for the current view."""
    _check_feature_enabled()
    
    try:
        analysis, metric_info, structure_path, structure_filename, mapped_residues, match_report = _get_common_export_data(
            analysis_uuid, step, metric_key, chain, offset, all_chains,
            scale, range_mode, manual_min, manual_max, palette, no_data_style,
            structure_file, project, db
        )
        
        script = build_pymol_script(
            analysis=analysis,
            step=step,
            metric_key=metric_key,
            metric_label=metric_info["label"],
            metric_unit=metric_info["unit"],
            structure_path=structure_path,
            structure_filename=structure_filename,
            chain=chain,
            offset=offset,
            all_chains=all_chains,
            mapped_residues=mapped_residues,
            match_report=match_report,
            scale=scale,
            range_mode=range_mode,
            manual_min=manual_min,
            manual_max=manual_max,
            palette=palette,
            reverse=reverse,
            no_data_style=no_data_style,
            transform=transform,
            color_by_signed_value=True,
            use_abs_for_thickness=True,
        )
        
        filename = f"resoflow_{analysis.name}_{analysis.analysis_uuid[:8]}_{step}_{metric_key}.pml"
        filename = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
        
        return Response(
            content=script,
            media_type="text/plain",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"PyMOL export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"PyMOL export failed: {e}")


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
    reverse: bool = Query(False),
    no_data_style: str = Query("thin_grey"),
    transform: Optional[str] = Query(None),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate ChimeraX .defattr + .cxc scripts (as ZIP)."""
    _check_feature_enabled()
    
    try:
        analysis, metric_info, structure_path, structure_filename, mapped_residues, match_report = _get_common_export_data(
            analysis_uuid, step, metric_key, chain, offset, all_chains,
            scale, range_mode, manual_min, manual_max, palette, no_data_style,
            structure_file, project, db
        )
        
        defattr_content, cxc_content = build_chimerax_files(
            analysis=analysis,
            step=step,
            metric_key=metric_key,
            metric_label=metric_info["label"],
            metric_unit=metric_info["unit"],
            structure_path=structure_path,
            structure_filename=structure_filename,
            chain=chain,
            offset=offset,
            all_chains=all_chains,
            mapped_residues=mapped_residues,
            match_report=match_report,
            scale=scale,
            range_mode=range_mode,
            manual_min=manual_min,
            manual_max=manual_max,
            palette=palette,
            reverse=reverse,
            no_data_style=no_data_style,
            transform=transform,
            color_by_signed_value=True,
            use_abs_for_thickness=True,
        )
        
        zip_content = build_chimerax_zip(defattr_content, cxc_content)
        
        filename = f"resoflow_{analysis.name}_{analysis.analysis_uuid[:8]}_{step}_{metric_key}_chimerax.zip"
        filename = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
        
        return Response(
            content=zip_content,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"ChimeraX export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"ChimeraX export failed: {e}")


@router.get("/export/csv")
def export_mapping_csv(
    analysis_uuid: str = Query(...),
    step: str = Query(...),
    metric_key: str = Query(...),
    chain: str = Query("A"),
    offset: int = Query(0),
    all_chains: bool = Query(False),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Export residue mapping as CSV."""
    _check_feature_enabled()
    
    try:
        analysis, metric_info, structure_path, structure_filename, mapped_residues, match_report = _get_common_export_data(
            analysis_uuid, step, metric_key, chain, offset, all_chains,
            "linear", "auto", None, None, "viridis", "thin_grey",
            structure_file, project, db
        )
        
        csv_content = build_csv_export(
            mapped_residues=mapped_residues,
            analysis=analysis,
            step=step,
            metric_key=metric_key,
            metric_label=metric_info["label"],
            metric_unit=metric_info["unit"],
        )
        
        filename = f"resoflow_{analysis.name}_{analysis.analysis_uuid[:8]}_{step}_{metric_key}.csv"
        filename = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
        
        return Response(
            content=csv_content,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"CSV export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"CSV export failed: {e}")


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
    reverse: bool = Query(False),
    no_data_style: str = Query("thin_grey"),
    transform: Optional[str] = Query(None),
    structure_file: Optional[str] = Query(None),
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Export PNG snapshot of the viewer.
    
    Note: This endpoint returns a placeholder. Actual PNG generation
    requires a headless browser or Mol* offscreen rendering.
    """
    _check_feature_enabled()
    
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="PNG export requires headless rendering (Mol* offscreen or Playwright). Not yet implemented."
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
        numbering=structure_settings.get("numbering", "auth"),
        offset=structure_settings.get("offset", 0),
        all_chains=structure_settings.get("all_chains", False),
        scale=structure_settings.get("scale", "linear"),
        range_mode=structure_settings.get("range_mode", "auto"),
        manual_min=structure_settings.get("manual_min"),
        manual_max=structure_settings.get("manual_max"),
        palette=structure_settings.get("palette", "viridis"),
        reverse=structure_settings.get("reverse", False),
        no_data_style=structure_settings.get("no_data_style", "thin_grey"),
        use_abs_for_thickness=structure_settings.get("use_abs_for_thickness", True),
        color_by_signed_value=structure_settings.get("color_by_signed_value", True),
        transform=structure_settings.get("transform"),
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
        numbering=structure_settings.get("numbering", "auth"),
        offset=structure_settings.get("offset", 0),
        all_chains=structure_settings.get("all_chains", False),
        scale=structure_settings.get("scale", "linear"),
        range_mode=structure_settings.get("range_mode", "auto"),
        manual_min=structure_settings.get("manual_min"),
        manual_max=structure_settings.get("manual_max"),
        palette=structure_settings.get("palette", "viridis"),
        reverse=structure_settings.get("reverse", False),
        no_data_style=structure_settings.get("no_data_style", "thin_grey"),
        use_abs_for_thickness=structure_settings.get("use_abs_for_thickness", True),
        color_by_signed_value=structure_settings.get("color_by_signed_value", True),
        transform=structure_settings.get("transform"),
    )
    
    return ViewerSettingsResponse(settings=settings)