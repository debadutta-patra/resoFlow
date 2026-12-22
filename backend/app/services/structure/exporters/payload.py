"""Turn a (ViewSpec, project, analysis) into a :class:`ResolvedExport`.

This is the only place that reads the results bundle and the structure file for
export purposes. Routers call it once per request.
"""

from __future__ import annotations

import os
from typing import Tuple

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from ....models import Analysis, Project
from ...path_auth import (
    PathAuthError,
    PathCapability,
    authorize_child_path,
    authorize_path,
    validate_clean_child_name,
)
from ...path_utils import resolve_existing_path
from ..mapping import (
    get_metric_values,
    get_nmr_residues_from_analysis,
    map_nmr_to_structure,
    parse_structure_file,
)
from ..metrics import build_metric_catalogue
from ..view_spec import ViewSpec
from .camera import CameraPose
from .colors import resolve_color_range
from .model import ResolvedExport, ResolvedResidue, palette_for


def _structure_file(spec: ViewSpec, project: Project) -> Tuple[str, str]:
    """Resolve the structure path strictly inside <project>/structures/."""
    ctx = getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        try:
            authorize_path(ctx, project.local_directory_path, PathCapability.READ)
        except PathAuthError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.user_message)

    structures_dir = os.path.join(project.local_directory_path, "structures")
    structure_file = spec.structure.file
    if structure_file:
        if os.path.isabs(structure_file):
            raise HTTPException(status_code=400, detail="Invalid structure file path")
        norm = structure_file.strip().replace("\\", "/")
        fname = norm[len("structures/"):] if norm.startswith("structures/") else norm
        try:
            clean_name = validate_clean_child_name(fname)
        except PathAuthError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
        structure_file = os.path.join("structures", clean_name)
    else:
        if not os.path.isdir(structures_dir):
            raise HTTPException(status_code=404, detail="No structure files in project")
        files = [
            name
            for name in sorted(os.listdir(structures_dir))
            if os.path.isfile(os.path.join(structures_dir, name))
        ]
        if not files:
            raise HTTPException(status_code=404, detail="No structure files in project")
        clean_name = files[0]
        structure_file = os.path.join("structures", clean_name)

    if ctx is not None:
        try:
            resolved = authorize_child_path(
                ctx, structures_dir, clean_name, PathCapability.READ, single_component=True
            ).str_path
        except PathAuthError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.user_message)
    else:
        path = os.path.join(structures_dir, clean_name)
        resolved = resolve_existing_path(path) or path
    if not os.path.isfile(resolved):
        raise HTTPException(status_code=404, detail="Structure file not found on disk")
    return resolved, structure_file


def resolve_export_payload(
    spec: ViewSpec,
    project: Project,
    db: Session,
) -> ResolvedExport:
    analysis_uuid = spec.metric.analysis_uuid
    step = spec.metric.step or ""
    metric_key = spec.metric.name
    if not analysis_uuid or not metric_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select an analysis, step and metric before exporting",
        )

    analysis = (
        db.query(Analysis)
        .filter(
            Analysis.analysis_uuid == analysis_uuid,
            Analysis.project_id == project.id,
        )
        .first()
    )
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")

    metric_info = next(
        (m for m in build_metric_catalogue(analysis, step) if m["key"] == metric_key),
        None,
    )
    if not metric_info:
        raise HTTPException(
            status_code=404,
            detail=f"Metric {metric_key} not found for this analysis/step",
        )

    structure_path, structure_filename = _structure_file(spec, project)
    chain = spec.structure.chains[0] if spec.structure.chains else "A"

    from ...project_settings import load_project_settings

    project_sequence = project.protein_sequence
    if project_sequence:
        project_sequence = "".join(c for c in project_sequence if c.isalpha()).upper()
    sequence_offset = load_project_settings(project.settings).sequence_offset

    mapped, _report = map_nmr_to_structure(
        nmr_residues=get_nmr_residues_from_analysis(analysis, step),
        structure_chains=parse_structure_file(
            structure_path, model_index=spec.structure.model
        ),
        chain=chain,
        offset=spec.structure.offset,
        all_chains=spec.structure.map_all_chains,
        project_sequence=project_sequence,
        metric_values=get_metric_values(analysis, step, metric_key),
        numbering=spec.structure.numbering,
        sequence_offset=sequence_offset,
    )

    residues = [
        ResolvedResidue(
            nmr_key=r.nmr_key,
            nmr_res_num=r.nmr_res_num,
            nmr_symbol=r.nmr_symbol,
            nmr_res_name=r.nmr_res_name,
            chain=r.chain,
            struct_res_num=r.struct_res_num,
            auth_res_num=r.struct_auth_res_num,
            label_res_num=r.struct_label_res_num,
            ins_code=r.struct_ins_code,
            res_name=r.struct_res_name,
            value=r.value,
            error=r.error,
            status=r.status,
            probe=r.probe,
            scope=r.scope,
        )
        for r in mapped
    ]

    color_range = resolve_color_range(
        values=[r.value for r in residues if r.status == "ok" and r.value is not None],
        transform=spec.metric.transform or ("signed" if metric_key.startswith("dw_") else "abs"),
        scale=spec.color.scale,
        mode=spec.color.range.mode,
        manual_min=spec.color.range.min,
        manual_max=spec.color.range.max,
    )

    camera = None
    stored_camera = spec.scene.camera
    if stored_camera is not None:
        camera = CameraPose(
            position=tuple(stored_camera.position),  # type: ignore[arg-type]
            target=tuple(stored_camera.target),  # type: ignore[arg-type]
            up=tuple(stored_camera.up),  # type: ignore[arg-type]
            fov=stored_camera.fov,
            radius=stored_camera.radius,
            orthographic=spec.scene.ortho,
        )

    return ResolvedExport(
        spec=spec,
        analysis_name=analysis.name,
        analysis_uuid=analysis.analysis_uuid,
        step=step,
        metric_key=metric_key,
        metric_label=metric_info["label"],
        metric_unit=metric_info["unit"],
        structure_filename=structure_filename,
        structure_path=structure_path,
        residues=residues,
        color_range=color_range,
        palette=palette_for(spec),
        reverse=spec.color.reverse,
        numbering=spec.structure.numbering,
        camera=camera,
    )
