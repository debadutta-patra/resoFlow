"""Filesystem paths associated with a persisted analysis."""

import os
from pathlib import Path
from typing import Optional

from .. import models
from .path_auth import PathAuthContext, PathCapability, assert_tree_confined, authorize_path


def get_analysis_run_dir(
    analysis: models.Analysis,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
    capability: PathCapability = PathCapability.READ,
) -> str:
    """Resolve the directory containing fitting results for an analysis."""
    project = analysis.project
    atype = (analysis.analysis_type or "").upper()
    if atype == "CPMG":
        folder_name = "cpmg_fitting"
    elif atype == "EXCHANGE":
        folder_name = "exchange_fitting"
    elif atype == "SDM":
        folder_name = "sdm_fitting"
    elif atype in ("R1", "R2", "HETNOE", "EXCHANGE"):
        folder_name = f"{analysis.analysis_type.lower()}_fitting"
    else:
        folder_name = "cest_fitting"

    if analysis.results_path and os.path.exists(analysis.results_path):
        candidate = (
            analysis.results_path
            if os.path.isdir(analysis.results_path)
            else os.path.dirname(analysis.results_path)
        )
    else:
        candidate = os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid)

    ctx = auth_ctx or getattr(analysis, "_path_auth_ctx", None) or getattr(project, "_path_auth_ctx", None)
    if ctx is not None:
        run_dir = authorize_path(ctx, candidate, capability).str_path
        if ctx.is_multi_user and os.path.isdir(run_dir):
            project_dir = authorize_path(ctx, project.local_directory_path, capability).canonical_path
            assert_tree_confined(run_dir, project_dir)
        return run_dir
    return candidate


def locate_analysis_run_dir(
    analysis: models.Analysis,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
    capability: PathCapability = PathCapability.READ,
) -> Path:
    """Return Path object for the analysis run directory."""
    return Path(get_analysis_run_dir(analysis, auth_ctx=auth_ctx, capability=capability))
