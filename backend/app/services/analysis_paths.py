"""Filesystem paths associated with a persisted analysis."""

import os
from pathlib import Path

from .. import models


def get_analysis_run_dir(analysis: models.Analysis) -> str:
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
        if os.path.isdir(analysis.results_path):
            return analysis.results_path
        return os.path.dirname(analysis.results_path)
    return os.path.join(project.local_directory_path, folder_name, analysis.analysis_uuid)


def locate_analysis_run_dir(analysis: models.Analysis) -> Path:
    """Return Path object for the analysis run directory."""
    return Path(get_analysis_run_dir(analysis))
