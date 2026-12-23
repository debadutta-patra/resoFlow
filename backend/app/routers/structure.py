"""
Structure Viewer API endpoints.

Provides endpoints for managing protein structure files, mapping NMR data onto
structures, and exporting publication-ready PyMOL/ChimeraX scripts.
"""

from __future__ import annotations

import io
import os
import re
import zipfile
import logging
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from fastapi.responses import FileResponse, StreamingResponse, Response
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from .. import models, database, security
from ..features import structure_viewer_enabled
from ..services.path_auth import (
    open_project_file,
    PathAuthError,
    PathCapability,
    authorize_child_path,
    safe_delete_file,
    safe_open_write,
    validate_clean_child_name,
)
from ..services.path_utils import resolve_existing_path
from ..services.structure.metrics import build_metric_catalogue
from ..services.structure.mapping import (
    parse_structure_file,
    get_nmr_residues_from_analysis,
    get_metric_values,
    map_nmr_to_structure,
    auto_detect_offset as mapping_auto_detect_offset,
    has_label_numbering,
    list_structure_models,
)
from ..services.structure.view_spec import (
    VIEW_SPEC_VERSION,
    format_view_spec_dict,
    load_saved_views,
    load_view_spec,
    migrate_legacy_settings,
    to_legacy_settings,
)
from ..services.structure.exporters import get_exporter, resolve_export_payload
from .deps import get_project, get_analysis, raise_for_path_error, require_project_dir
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
    StructureModelInfo,
    ViewerSettingsEnvelope,
    ViewSpecExportRequest,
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


def _project_sequence(project: models.Project) -> tuple:
    """The project sequence (letters only, upper case) and its numbering offset.

    ``sequence_offset`` lives in project settings: letter *i* is residue
    ``i + 1 + offset``. Both the mapping and the auto-offset search need it, and
    ignoring it mis-reads every residue type in a project that sets it.
    """
    from ..services.project_settings import load_project_settings

    sequence = project.protein_sequence
    if sequence:
        sequence = "".join(c for c in sequence if c.isalpha()).upper()
    offset = load_project_settings(project.settings).sequence_offset
    return sequence, offset


def _settings_envelope(spec, saved_views) -> ViewerSettingsEnvelope:
    """Build the transition response: canonical spec + flattened legacy view."""
    return ViewerSettingsEnvelope(
        settings=ViewerSettings(**to_legacy_settings(spec)),
        view_spec=spec,
        saved_views=saved_views,
    )


#: A 4-character RCSB identifier, e.g. 9jmt or 1abc.
_PDB_ID_RE = re.compile(r"^(?P<id>[0-9][A-Za-z0-9]{3})$")


def pdb_id_from_filename(filename: str) -> Optional[str]:
    """Return an RCSB id if the file is named after one, e.g. ``9jmt.cif``."""
    stem = os.path.splitext(os.path.basename(filename))[0]
    match = _PDB_ID_RE.match(stem)
    return match.group("id").upper() if match else None


def _resolve_structure_path(project: models.Project, relative: str) -> str:
    """Resolve a project-relative structure path strictly inside <project>/structures/."""
    ctx = getattr(project, "_path_auth_ctx", None)
    if not relative or not relative.strip() or os.path.isabs(relative):
        raise HTTPException(status_code=400, detail="Invalid structure file path")
    # Accept either "structures/<name>" or "<name>"
    norm = relative.strip().replace("\\", "/")
    if norm.startswith("structures/"):
        fname = norm[len("structures/"):]
    else:
        fname = norm
    try:
        clean_name = validate_clean_child_name(fname)
    except PathAuthError as exc:
        raise_for_path_error(exc)

    structures_dir = os.path.join(project.local_directory_path, "structures")
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.READ)
        try:
            auth = authorize_child_path(
                ctx,
                structures_dir,
                clean_name,
                PathCapability.READ,
                single_component=True,
            )
            resolved = auth.str_path
        except PathAuthError as exc:
            raise_for_path_error(exc)
    else:
        path = os.path.join(structures_dir, clean_name)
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
    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.READ)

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
        # A file named after an RCSB entry (9jmt.cif) still knows its PDB id,
        # which the UI offers as the default for a re-fetch.
        pdb_id = pdb_id_from_filename(fname)
        files.append(StructureFileInfo(
            filename=fname,
            path=os.path.join("structures", fname),
            format=fmt,
            size=stat.st_size,
            uploaded_at=datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            source="rcsb" if pdb_id else "upload",
            source_id=pdb_id,
        ))
    
    return StructureFileListResponse(files=files)


@router.post("/files", response_model=StructureFileInfo)
async def upload_structure_file(
    file: UploadFile = File(...),
    project: models.Project = Depends(get_project),
):
    """Upload a PDB/mmCIF structure file."""
    _check_feature_enabled()
    
    # Validate filename and extension
    try:
        fname = validate_clean_child_name(file.filename or "")
    except PathAuthError as exc:
        raise_for_path_error(exc)
    ext = fname.lower().split('.')[-1] if '.' in fname else ""
    allowed_ext = {"pdb", "ent", "cif", "mmcif", "bcif"}
    if ext not in allowed_ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file extension. Allowed: {', '.join(allowed_ext)}"
        )

    # Validate file size (100 MB default limit) using bounded chunk reads
    # so oversized uploads cannot exhaust container RAM.
    max_size = 100 * 1024 * 1024
    chunk_size = 1024 * 1024
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_size:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File too large (max {max_size // (1024*1024)} MB)",
            )
        chunks.append(chunk)
    content = b"".join(chunks)

    # Authorize WRITE and save to project structures/ directory
    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.WRITE)
    structures_dir = os.path.join(project.local_directory_path, "structures")
    os.makedirs(structures_dir, exist_ok=True)

    fpath = os.path.join(structures_dir, fname)
    if ctx is not None:
        try:
            with safe_open_write(ctx, fpath, binary=True) as f:
                f.write(content)
        except PathAuthError as exc:
            raise_for_path_error(exc)
    else:
        with open_project_file(project, fpath, "wb") as f:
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


#: Download URLs per source. RCSB entry ids are 4 characters; AlphaFold takes
#: a UniProt accession.
STRUCTURE_SOURCES = {
    "rcsb": "https://files.rcsb.org/download/{id}.cif",
    "alphafold": "https://alphafold.ebi.ac.uk/files/AF-{id}-F1-model_v4.cif",
}


def _download_structure(source: str, entry_id: str) -> bytes:
    """Download a structure file, mapping upstream failures to clear errors."""
    import httpx

    url = STRUCTURE_SOURCES[source].format(id=entry_id)
    try:
        with httpx.Client(timeout=45.0, follow_redirects=True) as client:
            response = client.get(url)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not reach {source}: {exc}",
        )

    if response.status_code == 404:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{entry_id} was not found in {source}",
        )
    if response.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"{source} returned HTTP {response.status_code} for {entry_id}",
        )
    return response.content


@router.post("/files/fetch", response_model=StructureFileInfo)
def fetch_structure_file(
    request: FetchStructureRequest,
    project: models.Project = Depends(get_project),
):
    """Fetch a structure from RCSB (PDB ID) or AlphaFold DB (UniProt ID).

    The file lands in the project's ``structures/`` folder and is named after
    its entry id, so the id stays recoverable from the file listing (and the
    viewer can offer a re-fetch later).
    """
    _check_feature_enabled()

    source = (request.source or "rcsb").lower()
    if source not in STRUCTURE_SOURCES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown source. Allowed: {', '.join(STRUCTURE_SOURCES)}",
        )

    entry_id = (request.id or "").strip()
    pattern = r"[A-Za-z0-9]{4}" if source == "rcsb" else r"[A-Za-z0-9]{6,10}"
    if not re.fullmatch(pattern, entry_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "A PDB ID is four characters, e.g. 9jmt"
                if source == "rcsb"
                else "A UniProt accession looks like P12345"
            ),
        )
    entry_id = entry_id.upper()

    content = _download_structure(source, entry_id)
    if len(content) > 100 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Downloaded structure is larger than 100 MB",
        )

    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.WRITE)

    structures_dir = os.path.join(project.local_directory_path, "structures")
    os.makedirs(structures_dir, exist_ok=True)
    filename = f"{entry_id}.cif"
    fpath = os.path.join(structures_dir, filename)
    if ctx is not None:
        try:
            with safe_open_write(ctx, fpath, binary=True) as handle:
                handle.write(content)
        except PathAuthError as exc:
            raise_for_path_error(exc)
    else:
        with open_project_file(project, fpath, "wb") as handle:
            handle.write(content)

    stat = os.stat(fpath)
    return StructureFileInfo(
        filename=filename,
        path=os.path.join("structures", filename),
        format="cif",
        size=stat.st_size,
        uploaded_at=datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        source=source,
        source_id=entry_id,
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
    fpath = _resolve_structure_path(project, f"structures/{filename}")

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

    models = [
        StructureModelInfo(**entry)
        for entry in list_structure_models(structure_path)
    ]

    return StructureChainsResponse(
        chains=infos,
        has_label_numbering=has_label_numbering(structure_chains),
        models=models,
    )


@router.delete("/files/{filename}", status_code=status.HTTP_204_NO_CONTENT)
def delete_structure_file(
    filename: str,
    project: models.Project = Depends(get_project),
):
    """Delete a structure file."""
    _check_feature_enabled()
    try:
        clean_name = validate_clean_child_name(filename)
    except PathAuthError as exc:
        raise_for_path_error(exc)

    structures_dir = os.path.join(project.local_directory_path, "structures")
    fpath = os.path.join(structures_dir, clean_name)

    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        require_project_dir(project, ctx, PathCapability.DELETE)
        try:
            deleted = safe_delete_file(ctx, fpath, within_dir=structures_dir)
        except PathAuthError as exc:
            raise_for_path_error(exc)
        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Structure file not found",
            )
        return None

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
        from ..services.analysis_paths import get_analysis_run_dir
        run_dir = get_analysis_run_dir(analysis)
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
        logger.error(f"Error building metric catalogue: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to build metric catalogue. Please check server logs.")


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
    model: int = Query(0, ge=0),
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
    
    # Determine structure file to use (strictly inside <project>/structures/)
    if structure_file:
        structure_path = _resolve_structure_path(project, structure_file)
    else:
        ctx = getattr(project, "_path_auth_ctx", None)
        if ctx is not None:
            require_project_dir(project, ctx, PathCapability.READ)
        structures_dir = os.path.join(project.local_directory_path, "structures")
        if not os.path.exists(structures_dir):
            raise HTTPException(status_code=404, detail="No structure files in project")
        files = [f for f in os.listdir(structures_dir) if os.path.isfile(os.path.join(structures_dir, f))]
        if not files:
            raise HTTPException(status_code=404, detail="No structure files in project")
        structure_path = _resolve_structure_path(project, files[0])
    
    try:
        # Parse the selected model of the structure file
        structure_chains = parse_structure_file(structure_path, model_index=model)
        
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
        project_sequence, sequence_offset = _project_sequence(project)
        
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
            sequence_offset=sequence_offset,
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
        raise HTTPException(status_code=500, detail="Residue mapping failed. Please check server logs.")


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
    
    # Determine structure file: explicit request wins, then first file on disk.
    if request.structure_file:
        structure_path = _resolve_structure_path(project, request.structure_file)
    else:
        ctx = getattr(project, "_path_auth_ctx", None)
        if ctx is not None:
            require_project_dir(project, ctx, PathCapability.READ)
        structures_dir = os.path.join(project.local_directory_path, "structures")
        files = (
            [
                f
                for f in sorted(os.listdir(structures_dir))
                if os.path.isfile(os.path.join(structures_dir, f))
            ]
            if os.path.exists(structures_dir)
            else []
        )
        if not files:
            raise HTTPException(status_code=404, detail="No structure files in project")
        structure_path = _resolve_structure_path(project, files[0])
    
    try:
        structure_chains = parse_structure_file(
            structure_path, model_index=request.model
        )
        nmr_residues = get_nmr_residues_from_analysis(analysis, request.step)
        
        stored_sequence, sequence_offset = _project_sequence(project)
        project_sequence = request.sequence or stored_sequence
        
        # A protein sequence improves the match (residue-type check), but is
        # not required: without one we fall back to residue-number overlap.
        best_offset, report = mapping_auto_detect_offset(
            nmr_residues=nmr_residues,
            structure_chains=structure_chains,
            chain=request.chain,
            project_sequence=project_sequence or "",
            numbering=request.numbering,
            sequence_offset=sequence_offset,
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
        raise HTTPException(status_code=500, detail="Auto-offset detection failed. Please check server logs.")


# --- Export scripts ---

def _spec_from_export_query(
    analysis_uuid: str,
    step: str,
    metric_key: str,
    chain: str,
    offset: int,
    all_chains: bool,
    structure_file: Optional[str],
    scale: str = "linear",
    range_mode: str = "auto",
    manual_min: Optional[float] = None,
    manual_max: Optional[float] = None,
    palette: str = "viridis",
    reverse: bool = False,
    no_data_style: str = "thin_grey",
    transform: Optional[str] = None,
) -> ViewSpec:
    """Build a ViewSpec from legacy query parameters, for the GET shims."""
    return migrate_legacy_settings({
        "analysis_uuid": analysis_uuid,
        "step": step,
        "metric_key": metric_key,
        "chain": chain,
        "offset": offset,
        "all_chains": all_chains,
        "structure_file": structure_file,
        "scale": scale,
        "range_mode": range_mode,
        "manual_min": manual_min,
        "manual_max": manual_max,
        "palette": palette,
        "reverse": reverse,
        "no_data_style": no_data_style,
        "transform": transform,
    })


def _export_files(spec: ViewSpec, exporter_key: str, project, db) -> tuple:
    """Resolve the payload and run one exporter. Returns (files, filename_stem)."""
    resolved = resolve_export_payload(spec, project, db)
    files = get_exporter(exporter_key).build(resolved)
    analysis = resolved.analysis_name.replace(" ", "_")
    stem = f"resoflow_{analysis}_{resolved.analysis_uuid[:8]}_{resolved.step}_{resolved.metric_key}"
    stem = "".join(c if c.isalnum() or c in "._-" else "_" for c in stem)
    return files, stem


def _single_file_response(spec: ViewSpec, exporter_key: str, project, db):
    """Common response for the one-file exporters (PyMOL, CSV)."""
    exporter = get_exporter(exporter_key)
    files, stem = _export_files(spec, exporter_key, project, db)
    filename, content = next(iter(files.items()))
    media_type = "text/csv" if filename.endswith(".csv") else "text/plain"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{stem}{filename[-4:] if filename.endswith(".csv") else ".pml"}"'},
    )


def _zip_response(spec: ViewSpec, exporter_key: str, project, db, suffix: str):
    files, stem = _export_files(spec, exporter_key, project, db)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{stem}{suffix}"'},
    )


@router.post("/export/pymol")
def export_pymol_script_post(
    request: ViewSpecExportRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate a PyMOL script from a ViewSpec."""
    _check_feature_enabled()
    try:
        return _single_file_response(request.view_spec, "pymol", project, db)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"PyMOL export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="PyMOL export failed. Please check server logs.")


@router.post("/export/chimerax")
def export_chimerax_script_post(
    request: ViewSpecExportRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Generate ChimeraX .defattr + .cxc files (as ZIP) from a ViewSpec."""
    _check_feature_enabled()
    try:
        return _zip_response(request.view_spec, "chimerax", project, db, "_chimerax.zip")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"ChimeraX export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="ChimeraX export failed. Please check server logs.")


@router.post("/export/csv")
def export_mapping_csv_post(
    request: ViewSpecExportRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Export the residue mapping as CSV from a ViewSpec."""
    _check_feature_enabled()
    try:
        return _single_file_response(request.view_spec, "csv", project, db)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"CSV export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="CSV export failed. Please check server logs.")


@router.post("/export/bfactor")
def export_bfactor_structure_post(
    request: ViewSpecExportRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """The structure file with the metric written into the B-factor column."""
    _check_feature_enabled()
    try:
        resolved = resolve_export_payload(request.view_spec, project, db)
        files = get_exporter("bfactor").build(resolved)
        filename, content = next(iter(files.items()))
        media_type = (
            "chemical/x-mmcif" if filename.endswith(".cif") else "chemical/x-pdb"
        )
        analysis = resolved.analysis_name.replace(" ", "_")
        stem = f"resoflow_{analysis}_{resolved.analysis_uuid[:8]}_{resolved.step}"
        stem = "".join(c if c.isalnum() or c in "._-" else "_" for c in stem)
        return Response(
            content=content,
            media_type=media_type,
            headers={
                "Content-Disposition": f'attachment; filename="{stem}_{filename}"'
            },
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"B-factor export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="B-factor export failed. Please check server logs.")


@router.post("/export/bundle")
def export_bundle_post(
    request: ViewSpecExportRequest,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Everything needed to reproduce the view elsewhere, as one ZIP.

    Contains the structure file, both scripts, the .defattr, the values CSV, the
    colour-bar legend and a README.
    """
    _check_feature_enabled()
    try:
        return _zip_response(request.view_spec, "bundle", project, db, "_bundle.zip")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Bundle export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Bundle export failed. Please check server logs.")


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
    """Legacy query-parameter form of POST /export/pymol."""
    _check_feature_enabled()
    spec = _spec_from_export_query(
        analysis_uuid, step, metric_key, chain, offset, all_chains, structure_file,
        scale, range_mode, manual_min, manual_max, palette, reverse, no_data_style, transform,
    )
    return export_pymol_script_post(ViewSpecExportRequest(view_spec=spec), project, db)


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
    """Legacy query-parameter form of POST /export/chimerax."""
    _check_feature_enabled()
    spec = _spec_from_export_query(
        analysis_uuid, step, metric_key, chain, offset, all_chains, structure_file,
        scale, range_mode, manual_min, manual_max, palette, reverse, no_data_style, transform,
    )
    return export_chimerax_script_post(ViewSpecExportRequest(view_spec=spec), project, db)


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
    """Legacy query-parameter form of POST /export/csv."""
    _check_feature_enabled()
    spec = _spec_from_export_query(
        analysis_uuid, step, metric_key, chain, offset, all_chains, structure_file,
    )
    return export_mapping_csv_post(ViewSpecExportRequest(view_spec=spec), project, db)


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

@router.get("/settings", response_model=ViewerSettingsEnvelope)
def get_viewer_settings(
    project: models.Project = Depends(get_project),
):
    """Get the saved view for the project.

    Returns the canonical ``view_spec`` plus the flattened legacy ``settings``
    shape (kept for one release) and any named saved views. A project that
    still holds only the flat pre-ViewSpec keys is migrated on read.
    """
    _check_feature_enabled()

    stored = (project.settings or {}).get("structure_viewer", {})
    spec = load_view_spec(stored)
    return _settings_envelope(spec, load_saved_views(stored))


@router.patch("/settings", response_model=ViewerSettingsEnvelope)
def update_viewer_settings(
    update: ViewerSettingsUpdate,
    project: models.Project = Depends(get_project),
    db: Session = Depends(database.get_db),
):
    """Update the saved view.

    A ``view_spec`` in the body replaces the stored spec outright (the client
    always sends a complete spec). Legacy flat fields are still accepted and are
    converted, so an older client keeps working for one release.
    """
    _check_feature_enabled()

    # Copy: mutating the loaded dict in place and assigning the same object back
    # is invisible to SQLAlchemy's attribute history, so the UPDATE is skipped
    # and the change silently disappears (only for projects that already have
    # settings, which is every real one).
    raw = dict(project.settings or {})
    stored = raw.get("structure_viewer", {})
    if not isinstance(stored, dict):
        stored = {}

    if update.view_spec is not None:
        spec = update.view_spec
        spec.version = VIEW_SPEC_VERSION
    else:
        # Legacy partial update: merge the flat keys, then migrate.
        legacy = {
            k: v for k, v in stored.items() if k not in ("view_spec", "saved_views")
        }
        legacy.update(
            update.model_dump(exclude_unset=True, exclude_none=True, exclude={"view_spec", "saved_views"})
        )
        spec = migrate_legacy_settings(legacy)

    saved_views = (
        update.saved_views
        if update.saved_views is not None
        else load_saved_views(stored)
    )

    # Store the ViewSpec only; the legacy flat keys are derived on read, so the
    # two shapes cannot drift apart.
    raw["structure_viewer"] = {
        "view_spec": format_view_spec_dict(spec),
        "saved_views": [v.model_dump(mode="json") for v in saved_views],
    }
    project.settings = raw
    db.add(project)
    # Belt and braces: JSON columns are not mutation-tracked by default.
    flag_modified(project, "settings")

    db.commit()
    db.refresh(project)

    return _settings_envelope(spec, saved_views)
