"""The numbers that lists of analyses show, without reading the whole results of each run."""

from __future__ import annotations

import json
import logging
import os
from typing import Any, Optional

from ... import models
from ..path_auth import open_project_file
from .schema import HeadlineModel

logger = logging.getLogger(__name__)

# Bundles from before the headline can have a results.json with all MCMC samples in it.
# Parsing gigabytes holds up every other request, so above this size it is not read.
MAX_RESULTS_BYTES = 64 * 1024 * 1024


def _from_results(data: dict[str, Any]) -> HeadlineModel:
    chi2_red = (data.get("global") or {}).get("chi2_red")
    if chi2_red is None:
        chi2_red = (data.get("summary") or {}).get("avg_redchi")
    if chi2_red is None:
        values = [p["redchi"] for p in data.get("peak_results") or [] if p.get("redchi") is not None]
        chi2_red = sum(values) / len(values) if values else None
    return HeadlineModel(
        chi2_red=chi2_red,
        n_residues=len(data.get("residues") or {}),
        fit_mode=data.get("fit_mode"),
    )


def read_headline(analysis: models.Analysis) -> Optional[HeadlineModel]:
    """Reduced chi-squared, number of residues and fit mode of a finished run.

    The caller has checked that the user may read ``analysis.results_path``. The manifest
    comes first: it is small, and moves with the run when a previous one is restored,
    unlike the columns of the analysis.
    """
    path = analysis.results_path
    if not path:
        return None
    try:
        with open_project_file(analysis.project, os.path.join(os.path.dirname(path), "results", "manifest.json"), "r") as f:
            headline = json.load(f).get("headline")
        if headline:
            return HeadlineModel(**headline)
    except (OSError, ValueError, AttributeError):
        pass
    except Exception as exc:  # e.g. a refused path: fall back to results.json, which has its own check
        logger.debug("No manifest for %s: %s", analysis.analysis_uuid, exc)

    try:
        with open_project_file(analysis.project, path, "r") as f:
            if os.fstat(f.fileno()).st_size > MAX_RESULTS_BYTES:
                return HeadlineModel(
                    chi2_red=analysis.summary_redchi,
                    n_residues=analysis.summary_n_residues or 0,
                )
            return _from_results(json.load(f))
    except Exception:
        return None
