"""
Deterministic streamed ZIP export module for resoFlow (Phase 10).
Produces a structured, self-contained, reproducible archive of a completed analysis:
- report.pdf with embedded parameter metadata
- fitted_parameters.csv & fitted_parameters.json (machine-readable)
- derived_kinetics.csv (Phase 7 quantities with propagation method)
- inputs/ (verbatim copy of original configurations)
- chemex_output/ (unmodified ChemEx output tree)
- statistics/ (replicate samples, diagnostics, grids)
- data/ (raw input data profiles if requested)
- README.txt & MANIFEST.json (provenance + cryptographic SHA-256 for every entry)

Uses a chunked streaming generator to stream direct to disk with flat memory RSS.
Deterministic: Sorted entry order and fixed mtime (2026-01-01 00:00:00).
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import logging
import os
import re
import secrets
import shutil
import threading
import time
import zipfile
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Generator, List, Optional, Sequence, Set, Tuple, Union

from ..fitting.config_paths import check_run_inputs, project_root_of
from ..path_auth import open_beneath
from ..reporting.formatting import format_with_error
from ..reporting.model import resolve_kinetics
from ..processing import CITATION
from ..reporting.provenance import RESOFLOW_VERSION, extract_report_provenance
from ..reporting.report_generator import generate_modern_pdf_report
from ..reporting.uncertainty import UncertaintyResolver, UncertaintySource, ParameterStatus
from ..results_bundle.artifacts import get_or_render_artifact
from ..results_bundle.fingerprint import invalidate_fingerprint_cache
from ...security import SECRET_KEY

logger = logging.getLogger(__name__)

# Fixed deterministic timestamp for archive reproducibility
DETERMINISTIC_DATETIME: Tuple[int, int, int, int, int, int] = (2026, 1, 1, 0, 0, 0)

# Deflating these takes long and saves little: they are compressed, or hold the digits of samples.
STORED_SUFFIXES = (".npz", ".pdf", ".png")

# Expiration-indexed single-use token registry (jti/token -> exp epoch).
# Only expired entries are pruned so active tokens cannot be replayed by flooding.
_CONSUMED_LOCK = threading.Lock()
_CONSUMED_TOKENS: Dict[str, int] = {}
_EXPORT_KEY_PURPOSE = b"resoflow:export-token:v1"


def _export_signing_key() -> bytes:
    """Derive a domain-separated HMAC key from SECRET_KEY for export tokens."""
    return hmac.new(
        SECRET_KEY.encode("utf-8"),
        _EXPORT_KEY_PURPOSE,
        hashlib.sha256,
    ).digest()


def _prune_expired_consumed_locked(now: int) -> None:
    expired = [k for k, exp in _CONSUMED_TOKENS.items() if exp < now]
    for k in expired:
        _CONSUMED_TOKENS.pop(k, None)


def generate_export_token(
    project_uuid: str,
    analysis_uuid: str,
    user_id: int,
    options: Optional[Dict[str, Any]] = None,
    validity_seconds: int = 60,
) -> str:
    """
    Generate a short-lived HMAC-signed single-use download token.
    """
    expires_at = int(time.time()) + validity_seconds
    payload_dict = {
        "p": project_uuid,
        "a": analysis_uuid,
        "u": user_id,
        "exp": expires_at,
        "jti": secrets.token_hex(16),
        "opt": options or {},
    }
    payload_str = json.dumps(payload_dict, sort_keys=True)
    sig = hmac.new(
        _export_signing_key(),
        payload_str.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    # Combine payload (hex-encoded) with signature
    token = f"{payload_str.encode('utf-8').hex()}.{sig}"
    return token


def verify_export_token_with_user(
    token: str,
    project_uuid: str,
    analysis_uuid: str,
    expected_type: Optional[str] = None,
) -> Tuple[bool, Optional[Dict[str, Any]], Optional[int], str]:
    """
    Verify signature, expiration, optional token type, and single-use state of an export token.
    Returns (is_valid, options_dict, user_id, error_message).
    """
    if not token or "." not in token:
        return False, None, None, "Invalid token format"

    try:
        hex_payload, sig = token.split(".", 1)
        payload_str = bytes.fromhex(hex_payload).decode("utf-8")
        expected_sig = hmac.new(
            _export_signing_key(),
            payload_str.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(sig, expected_sig):
            return False, None, None, "Invalid token signature"

        payload = json.loads(payload_str)
        if payload.get("p") != project_uuid or payload.get("a") != analysis_uuid:
            return False, None, None, "Token does not match requested project/analysis"

        now = int(time.time())
        exp = int(payload.get("exp", 0))
        if exp < now:
            return False, None, None, "Token has expired"

        opts = payload.get("opt") or {}
        if expected_type is not None:
            token_type = opts.get("type")
            if token_type is not None and token_type != expected_type:
                return False, None, None, "Token is not valid for this export type"

        token_id = str(payload.get("jti") or token)
        with _CONSUMED_LOCK:
            _prune_expired_consumed_locked(now)
            if token_id in _CONSUMED_TOKENS:
                return False, None, None, "Token already used (single-use)"
            _CONSUMED_TOKENS[token_id] = exp

        raw_uid = payload.get("u")
        user_id = int(raw_uid) if raw_uid is not None else None
        return True, opts, user_id, ""
    except Exception:
        return False, None, None, "Token verification failed"


def verify_export_token(
    token: str,
    project_uuid: str,
    analysis_uuid: str,
) -> Tuple[bool, Optional[Dict[str, Any]], str]:
    """
    Verify signature, expiration, and single-use state of an export token.
    Returns (is_valid, options_dict, error_message).
    """
    valid, opts, _, err = verify_export_token_with_user(token, project_uuid, analysis_uuid)
    return valid, opts, err


class ChunkedZipStreamer:
    """Non-seeking file-like adapter for streaming ZIP archives in chunks."""

    def __init__(self):
        self._pos = 0
        self._buffer = bytearray()

    def write(self, b: bytes) -> int:
        self._buffer.extend(b)
        self._pos += len(b)
        return len(b)

    def tell(self) -> int:
        return self._pos

    def flush(self) -> None:
        pass

    def pull(self) -> bytes:
        if self._buffer:
            res = bytes(self._buffer)
            self._buffer.clear()
            return res
        return b""


def _sets_or_none(resolver: UncertaintyResolver, name: str) -> List[Optional[str]]:
    """The sets of conditions of a global, or [None] if it has one value only."""
    sets = resolver.condition_sets(name)
    return list(sets) if len(sets) > 1 else [None]


def _plain(result: Any) -> Dict[str, Any]:
    """A resolved or derived value for the JSON file, with its conditions only if there are several sets."""
    return {k: v for k, v in asdict(result).items() if k != "conditions" or v}


def build_parameters_csv(resolver: UncertaintyResolver) -> str:
    """Generate CSV of all fitted, fixed, derived, and bounded parameters."""
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "parameter", "scope", "value", "err_low", "err_high",
        "err_low_95", "err_high_95", "unit", "status", "uncertainty_source", "flag_reason",
    ])

    # Globals
    for g_param, conditions in [
        (name, conditions)
        for name in ("kex_ab", "pb", "tauc_a", "chi2", "chi2_red")
        for conditions in _sets_or_none(resolver, name)
    ]:
        res = resolver.resolve(g_param, "global", conditions=conditions)
        if res.status != ParameterStatus.NOT_IN_MODEL:
            writer.writerow([
                res.name, "global", res.value, res.err_low, res.err_high,
                res.err_low_95, res.err_high_95, res.unit or "", res.status.value,
                res.source.value, res.flag_reason or "",
            ])

    # Residues
    if resolver.primary_step:
        for res_name in sorted(resolver.primary_step.residues.keys()):
            res_obj = resolver.primary_step.residues[res_name]
            p_names = ["cs_a", "cs_b", "dw_ab", "r1_a", "r2_a", "r2_b"]
            if getattr(res_obj, "parameters", None):
                p_names = sorted(list(res_obj.parameters.keys()))
                
            for p_name in p_names:
                res = resolver.resolve(p_name, res_name)
                if res.status != ParameterStatus.NOT_IN_MODEL:
                    writer.writerow([
                        res.name, res_name, res.value, res.err_low, res.err_high,
                        res.err_low_95, res.err_high_95, res.unit or "", res.status.value,
                        res.source.value, res.flag_reason or "",
                    ])

    return output.getvalue()


def build_derived_kinetics_csv(derived_dict: Dict[str, Any]) -> str:
    """Generate CSV for derived kinetic quantities with propagation methods."""
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["quantity", "symbol", "value", "err_low", "err_high", "unit", "propagation_method", "expression"])

    # "kab", or "kab, T->25.0C" where the fit has several sets of conditions
    for k_key, obj in derived_dict.items():
        name, comma, conditions = k_key.partition(",")
        if name in ("kab", "kba", "tau_b", "tau_a") and obj and obj.value is not None:
            writer.writerow([
                obj.name.upper() + comma + conditions, obj.symbol, obj.value, obj.err_low, obj.err_high,
                obj.unit, obj.propagation_method, obj.expression,
            ])

    return output.getvalue()


CHECK_COMMAND = (
    'python3 -c "import hashlib, json, pathlib as p; '
    "f = json.loads(p.Path('MANIFEST.json').read_text(encoding='utf-8'))['files']; "
    "bad = [n for n, s in f.items() if not p.Path(n).is_file() "
    "or hashlib.sha256(p.Path(n).read_bytes()).hexdigest() != s]; "
    "print('\\n'.join(bad) or 'OK')\""
)


def build_readme_text(analysis_name: str, analysis_uuid: str, analysis_type: str, timestamp_str: str = "2026-01-01 00:00:00 UTC") -> str:
    """Generate README.txt guide for archive contents."""
    return f"""================================================================================
resoFlow Analysis Archive: {analysis_name}
================================================================================
Analysis Type: {analysis_type}
UUID:          {analysis_uuid}
Export Date:   {timestamp_str}
Generated by:  resoFlow {RESOFLOW_VERSION}

CONTENTS & DIRECTORY STRUCTURE:
--------------------------------------------------------------------------------
• report.pdf             : Multi-page publication-ready PDF report with complete
                           goodness-of-fit, scanning grid, residuals, and provenance.
• fitted_parameters.csv  : All fitted, fixed, and derived parameters with uncertainties.
• fitted_parameters.json : Global parameters and derived kinetics, degrees of freedom and
                           software versions, for use in programs.
• derived_kinetics.csv   : k_AB, k_BA, tau_B, and tau_A with covariance-aware error.
• spectra_processing.json: How NMRPipe made the spectra: values, scripts and versions
                           (only for spectra processed from raw data in resoFlow).
• inputs/                : Exact copies of experiment, parameter, and method TOML files.
• chemex_output/         : Unmodified ChemEx calculation tree (curves, plots, logs).
• statistics/            : Monte Carlo / Bootstrap replicates (.npz), 1D/2D grid arrays.
• data/                  : Raw input NMR profiles and error estimates (if requested).
• MANIFEST.json          : SHA-256 checksums of all files.

The command, date and software versions of the run are in
chemex_output/run_info/run.toml.

CHECKING THE FILES:
--------------------------------------------------------------------------------
Run this in the folder of this file. It lists every file that is not the one
exported, and prints OK if there is none (on Windows, use python for python3):

  {CHECK_COMMAND}

================================================================================
"""


def _report_pdf(
    run_dir: Path,
    analysis_name: str,
    analysis_type: str,
    style: str,
    chemex_image_digest: Optional[str],
    fixed_timestamp: str,
    excluded_residues: Optional[Sequence[str]],
    spectra_processing: Optional[List[Dict[str, Any]]],
) -> bytes:
    """The PDF report: the cached one of the results bundle if there is one, as it is slow to render."""
    options: Dict[str, Any] = {
        "analysis_name": analysis_name,
        "analysis_type": analysis_type,
        "style": style,
        "chemex_image_digest": chemex_image_digest,
        "excluded_residues": excluded_residues,
        "spectra_processing": spectra_processing,
    }
    if (run_dir / "results" / "manifest.json").is_file():
        # The run may have been fitted again, by a worker, since this process last looked.
        invalidate_fingerprint_cache(run_dir)
        try:
            pdf_path = get_or_render_artifact(run_dir=run_dir, kind="report", **options)
            with open_beneath(project_root_of(run_dir), pdf_path, "rb") as f:
                return f.read()
        except OSError as exc:  # e.g. a project folder mounted read-only
            logger.warning("Could not use the report cache of %s: %s", run_dir.name, exc)
    return generate_modern_pdf_report(
        analysis_dir=run_dir, fixed_timestamp=fixed_timestamp, **options
    ).getvalue()


def stream_analysis_zip(
    analysis_dir: Union[str, Path],
    analysis_name: str,
    analysis_type: str = "CEST",
    include_data: bool = False,
    include_plots: bool = True,
    include_statistics: bool = True,
    style: str = "publication",
    chemex_image_digest: Optional[str] = None,
    fixed_timestamp: Optional[str] = None,
    spectra_processing: Optional[List[Dict[str, Any]]] = None,
    excluded_residues: Optional[Sequence[str]] = None,
) -> Generator[bytes, None, None]:
    """
    Stream a deterministic ZIP archive of an analysis without buffering in memory.
    Yields byte chunks continuously as files are compressed.
    """
    # Fix environment date epoch for matplotlib PDF determinism
    os.environ["SOURCE_DATE_EPOCH"] = "1767225600"

    a_path = Path(analysis_dir).resolve()
    check_run_inputs(a_path)
    out_dir = a_path / "Output" if (a_path / "Output").is_dir() else a_path
    uuid_str = a_path.name
    short_uuid = uuid_str[:8]
    date_str = "20260101" if fixed_timestamp else datetime.now(timezone.utc).strftime("%Y%m%d")
    ts_iso = fixed_timestamp or "2026-01-01T00:00:00Z"

    clean_name = re.sub(r"[^A-Za-z0-9_-]", "_", analysis_name.strip()).lower()
    root_folder = f"resoflow_{clean_name}_{short_uuid}_{date_str}"

    streamer = ChunkedZipStreamer()
    zf = zipfile.ZipFile(streamer, mode="w", compression=zipfile.ZIP_DEFLATED)

    # 1. Prepare structured data and in-memory reports
    resolver = UncertaintyResolver(a_path)
    provenance = extract_report_provenance(
        a_path, analysis_name, analysis_type, chemex_image_digest, fixed_timestamp=ts_iso
    )

    # Derived kinetics, with the same errors as in the report
    global_params, derived_dict = resolve_kinetics(resolver)

    pdf_bytes = _report_pdf(
        a_path,
        analysis_name=analysis_name,
        analysis_type=analysis_type,
        style=style,
        chemex_image_digest=chemex_image_digest,
        fixed_timestamp=ts_iso,
        excluded_residues=excluded_residues,
        spectra_processing=spectra_processing,
    )

    csv_params_str = build_parameters_csv(resolver)
    csv_kinetics_str = build_derived_kinetics_csv(derived_dict)
    readme_str = build_readme_text(analysis_name, uuid_str, analysis_type, timestamp_str=ts_iso)

    # Machine-readable parameters JSON
    json_params_dict = {
        "analysis_name": analysis_name,
        "analysis_uuid": uuid_str,
        "analysis_type": analysis_type,
        "provenance": {
            "timestamp": provenance.timestamp_iso,
            "resoflow_version": provenance.resoflow_version,
            "chemex_version": provenance.chemex_version,
            "chemex_digest": provenance.chemex_image_digest,
            "model": provenance.model_name,
        },
        "dof_accounting": {
            "n_data": provenance.dof_accounting.n_data_global,
            "dof": provenance.dof_accounting.dof_global,
            "chi2": provenance.dof_accounting.chi2_global,
            "chi2_red": provenance.dof_accounting.chi2_red_global,
        },
        "globals": {k: _plain(v) for k, v in global_params if not k.startswith("tauc_a")},
        "derived_kinetics": {k: _plain(v) for k, v in derived_dict.items()},
    }
    json_params_str = json.dumps(json_params_dict, indent=2)

    # Collect all items to write into the archive (sorted for determinism)
    # Entry format: (archive_rel_path, source_type, content_or_path)
    # source_type: 'bytes' | 'file'
    archive_entries: List[Tuple[str, str, Union[bytes, Path]]] = []

    # In-memory generated core files
    archive_entries.append((f"{root_folder}/README.txt", "bytes", readme_str.encode("utf-8")))
    archive_entries.append((f"{root_folder}/report.pdf", "bytes", pdf_bytes))
    archive_entries.append((f"{root_folder}/fitted_parameters.csv", "bytes", csv_params_str.encode("utf-8")))
    archive_entries.append((f"{root_folder}/fitted_parameters.json", "bytes", json_params_str.encode("utf-8")))
    archive_entries.append((f"{root_folder}/derived_kinetics.csv", "bytes", csv_kinetics_str.encode("utf-8")))

    # How spectra processed in resoFlow were made: values, scripts and versions
    if spectra_processing:
        document = json.dumps({"citation": CITATION, "spectra": spectra_processing}, indent=2)
        archive_entries.append(
            (f"{root_folder}/spectra_processing.json", "bytes", document.encode("utf-8"))
        )

    # Input TOML files
    input_search_dirs = [
        a_path / "Experiments",
        a_path / "Parameters",
        a_path / "Methods",
        out_dir / "run_info" / "inputs",
        a_path / "run_info" / "inputs",
    ]
    seen_inputs = set()
    for idir in input_search_dirs:
        if idir.is_dir():
            for f in idir.rglob("*.toml"):
                if f.name not in seen_inputs:
                    seen_inputs.add(f.name)
                    archive_entries.append((f"{root_folder}/inputs/{f.name}", "file", f))

    # ChemEx output tree
    if out_dir.is_dir():
        for root_p, _, files in os.walk(out_dir):
            for f in files:
                f_path = Path(root_p) / f
                rel_to_out = f_path.relative_to(out_dir).as_posix()

                # Filter options
                if not include_plots and ("Plots" in rel_to_out or f.endswith(".pdf") or f.endswith(".png")):
                    continue
                if not include_statistics and ("Statistics" in rel_to_out or "Grid" in rel_to_out):
                    continue

                archive_entries.append((f"{root_folder}/chemex_output/{rel_to_out}", "file", f_path))

    # Statistics and Grid directories (from all root, step, and group folders)
    if include_statistics:
        from ..fitting.chemex_output import locate
        stat_search_dirs = []
        for root_dir in [out_dir, a_path]:
            if root_dir.is_dir():
                stat_search_dirs.extend(locate.all_grid_dirs(root_dir))
                if (root_dir / "Statistics").is_dir():
                    stat_search_dirs.append(root_dir / "Statistics")
                for s in locate.step_names(root_dir):
                    s_stat = root_dir / s / "Statistics"
                    if s_stat.is_dir():
                        stat_search_dirs.append(s_stat)
                for g_parent in [root_dir / "Groups", *(root_dir / s / "Groups" for s in locate.step_names(root_dir))]:
                    if g_parent.is_dir():
                        for g_child in g_parent.iterdir():
                            if (g_child / "Statistics").is_dir():
                                stat_search_dirs.append(g_child / "Statistics")

        seen_stat_files = set()
        for s_dir in stat_search_dirs:
            if s_dir.is_dir():
                rel_prefix = s_dir.name
                if s_dir.parent != out_dir and s_dir.parent != a_path:
                    rel_prefix = f"{s_dir.parent.name}/{s_dir.name}"
                for root_p, _, files in os.walk(s_dir):
                    for f in files:
                        f_path = Path(root_p) / f
                        if f_path.is_file():
                            rel_to_s = f_path.relative_to(s_dir).as_posix()
                            target_path = (
                                f"{root_folder}/statistics/{rel_prefix}/{rel_to_s}"
                                if rel_prefix != s_dir.name
                                else f"{root_folder}/statistics/{rel_to_s}"
                            )
                            if target_path not in seen_stat_files:
                                seen_stat_files.add(target_path)
                                archive_entries.append((target_path, "file", f_path))

    # Raw Data directory (if requested)
    data_dir = a_path / "Data"
    if include_data and data_dir.is_dir():
        for f in data_dir.iterdir():
            if f.is_file():
                archive_entries.append((f"{root_folder}/data/{f.name}", "file", f))

    # Sort all entries alphabetically by archive path for determinism
    archive_entries.sort(key=lambda x: x[0])

    # Compute SHA-256 manifest
    manifest_dict = {
        "archive_root": root_folder,
        "analysis_uuid": uuid_str,
        "analysis_name": analysis_name,
        "created_at_utc": "2026-01-01T00:00:00Z",  # Deterministic timestamp
        "resoflow_version": provenance.resoflow_version,
        "files": {},
    }

    for arch_path, stype, data_or_path in archive_entries:
        h = hashlib.sha256()
        if stype == "bytes":
            h.update(data_or_path)
        else:
            with open_beneath(project_root_of(a_path), data_or_path, "rb") as f_in:
                for chunk in iter(lambda: f_in.read(65536), b""):
                    h.update(chunk)
        rel_manifest_path = arch_path[len(root_folder) + 1:]
        manifest_dict["files"][rel_manifest_path] = h.hexdigest()

    manifest_bytes = json.dumps(manifest_dict, indent=2, sort_keys=True).encode("utf-8")
    archive_entries.insert(0, (f"{root_folder}/MANIFEST.json", "bytes", manifest_bytes))

    # Write each entry into the streaming ZIP and yield chunks
    for arch_path, stype, data_or_path in archive_entries:
        zinfo = zipfile.ZipInfo(filename=arch_path, date_time=DETERMINISTIC_DATETIME)
        stored = arch_path.lower().endswith(STORED_SUFFIXES)
        zinfo.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
        # Ensure standard Unix file permissions
        zinfo.external_attr = 0o644 << 16

        if stype == "bytes":
            with zf.open(zinfo, "w") as dest:
                dest.write(data_or_path)
                c = streamer.pull()
                if c:
                    yield c
        else:
            with zf.open(zinfo, "w") as dest:
                with open_beneath(project_root_of(a_path), data_or_path, "rb") as src:
                    for chunk in iter(lambda: src.read(65536), b""):
                        dest.write(chunk)
                        c = streamer.pull()
                        if c:
                            yield c

    # Close archive and yield remaining central directory chunks
    zf.close()
    final_chunk = streamer.pull()
    if final_chunk:
        yield final_chunk
