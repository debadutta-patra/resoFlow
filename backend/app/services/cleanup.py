import os
import shutil
import logging
from typing import Optional

from .path_auth import (
    PathAuthContext,
    PathAuthError,
    safe_delete_file,
    safe_delete_tree,
)

logger = logging.getLogger("uvicorn.error")


def delete_file_safely(
    filepath: str,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
    within_dir: Optional[str] = None,
):
    """Delete a file if it exists, enforcing path authorization when provided."""
    if not filepath:
        return

    try:
        if auth_ctx is not None:
            if safe_delete_file(auth_ctx, filepath, within_dir=within_dir):
                logger.info(f"Deleted file: {filepath}")
            return
        if os.path.exists(filepath) and os.path.isfile(filepath):
            os.remove(filepath)
            logger.info(f"Deleted file: {filepath}")
    except PathAuthError:
        raise
    except Exception as e:
        logger.error(f"Failed to delete file {filepath}: {str(e)}")


def delete_directory_safely(
    dirpath: str,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
    within_dir: Optional[str] = None,
):
    """Recursively delete a directory if it exists, enforcing path authorization."""
    if not dirpath:
        return

    try:
        if auth_ctx is not None:
            if safe_delete_tree(auth_ctx, dirpath, within_dir=within_dir):
                logger.info(f"Deleted directory: {dirpath}")
            return
        if os.path.exists(dirpath) and os.path.isdir(dirpath):
            shutil.rmtree(dirpath)
            logger.info(f"Deleted directory: {dirpath}")
    except PathAuthError:
        raise
    except Exception as e:
        logger.error(f"Failed to delete directory {dirpath}: {str(e)}")


def cleanup_spectrum_files(
    spectrum,
    project_root: str,
    *,
    auth_ctx: Optional[PathAuthContext] = None,
):
    """Clean up JSON metadata and fitting results for a spectrum strictly within project_root."""
    s_uuid = spectrum.spectrum_uuid or f"legacy_{spectrum.id}"
    spectrum_json = os.path.join(project_root, f"spectrum_{s_uuid}.json")
    delete_file_safely(spectrum_json, auth_ctx=auth_ctx, within_dir=project_root)

    if spectrum.results_json_path:
        fit_path = spectrum.results_json_path
        # Only delete results files inside the project directory; never follow
        # arbitrary results_json_path pointers outside the project tree.
        try:
            delete_file_safely(fit_path, auth_ctx=auth_ctx, within_dir=project_root)
        except PathAuthError:
            logger.warning(
                "Skipped deleting spectrum results_json_path outside project boundary: %s",
                fit_path,
            )
            return

        run_dir = os.path.dirname(fit_path)
        if "peak_fitting/run_" in run_dir:
            try:
                if os.path.exists(run_dir) and not os.listdir(run_dir):
                    os.rmdir(run_dir)
                    logger.info(f"Deleted empty run directory: {run_dir}")
            except Exception:
                pass
