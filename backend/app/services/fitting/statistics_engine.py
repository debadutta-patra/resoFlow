"""
Core Statistical Calculation Engine for resoFlow.
Handles replicate array persistence (.npz), dynamic statistical derivation
(mean, std, median, 95% percentiles, skewness, SEM), Freedman-Diaconis histogram binning,
2D joint distributions, and per-replicate derived quantity propagation.
"""

from __future__ import annotations

import json
import logging
import os
import struct
import uuid
import zipfile
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, Iterator, List, NamedTuple, Optional, Tuple, Union

import numpy as np

from app.services.fitting.param_canonicalizer import canonicalize, find_parameter, unique_names

logger = logging.getLogger(__name__)


def clean_param_name(name: str) -> str:
    """Strip brackets, quotes, and whitespace from parameter names and return its canonical string representation."""
    return str(canonicalize(name))


def find_deterministic_value(raw_name: str, values: Dict[str, float]) -> Optional[float]:
    """The fitted value of a sampled parameter at the conditions of the samples.

    The files give the residue apart, so its place in a name differs from that in the
    samples: "DW_AB, T->25.0C, NUC->14N" and "[DW_AB, NUC->14N, T->25.0C]".
    """
    clean = clean_param_name(raw_name)
    for name in (clean, raw_name, clean.lower()):
        if values.get(name) is not None:
            return values[name]
    wanted = canonicalize(raw_name)
    return next((value for name, value in values.items() if canonicalize(name) == wanted), None)


@dataclass
class _SharedReplicates:
    """What ``shared_replicates`` keeps for the time of its block."""

    #: Whether to write compressed sample files again without compression
    uncompress: bool = False
    #: Loaded samples, by folder and method
    loaded: Dict[Tuple[str, str], Dict[str, Any]] = field(default_factory=dict)
    #: Percentiles by array, column and interval; the array is kept too, so that its id stays its own
    intervals: Dict[Tuple[int, int, float], Tuple[np.ndarray, Optional["SampleIntervals"]]] = field(default_factory=dict)


_SHARED: ContextVar[Optional[_SharedReplicates]] = ContextVar("shared_replicates", default=None)


class SampleIntervals(NamedTuple):
    """Median and percentile intervals of the samples of one parameter."""

    count: int
    median: float
    low: float
    high: float
    low_68: float
    high_68: float


def sample_intervals(replicates: np.ndarray, col_idx: int, interval_pct: float = 95.0) -> Optional[SampleIntervals]:
    """Intervals of one column without its NaNs; None if it has no samples."""
    shared = _SHARED.get()
    key = (id(replicates), col_idx, interval_pct)
    if shared is not None and key in shared.intervals:
        return shared.intervals[key][1]

    col = replicates[:, col_idx]
    valid = col[~np.isnan(col)]
    result = None
    if len(valid):
        alpha = (100.0 - interval_pct) / 2.0
        # In one call: each call partitions all samples again
        limits = np.percentile(valid, [alpha, 100.0 - alpha, 15.8655, 84.1345])
        result = SampleIntervals(len(valid), float(np.median(valid)), *(float(v) for v in limits))
    if shared is not None:
        shared.intervals[key] = (replicates, result)
    return result


def compute_parameter_summary(
    replicates: np.ndarray,
    parameter_names: List[str],
    deterministic_values: Optional[Dict[str, float]] = None,
    interval_pct: float = 95.0,
) -> Dict[str, Dict[str, Any]]:
    """
    Derive all summary statistics for a parameter matrix (shape: n_samples, n_params).
    All statistics are derived purely from this single replicate array at read time.
    """
    if deterministic_values is None:
        deterministic_values = {}

    summary: Dict[str, Dict[str, Any]] = {}
    n_samples, n_params = replicates.shape

    for col_idx, (raw_name, param_name) in enumerate(zip(parameter_names, unique_names(parameter_names))):
        det_val = find_deterministic_value(raw_name, deterministic_values)
        col = replicates[:, col_idx]

        # Filter out NaNs if any
        valid_mask = ~np.isnan(col)
        valid_col = col[valid_mask]
        n_valid = len(valid_col)
        intervals = sample_intervals(replicates, col_idx, interval_pct)

        if intervals is None:
            summary[param_name] = {
                "parameter_name": param_name,
                "interval": f"{interval_pct:.0f}% percentile",
                "sample_count": 0,
                "mean": None,
                "standard_deviation": None,
                "std_dev": None,
                "std": None,
                "sem": None,
                "median": None,
                "percentile_95_lower": None,
                "percentile_95_upper": None,
                "interval_95_lower": None,
                "interval_95_upper": None,
                "lower_1sigma": None,
                "upper_1sigma": None,
                "stderr": None,
                "skew": None,
                "asymmetric_lower": None,
                "asymmetric_upper": None,
                "is_skewed": False,
                "deterministic_value": det_val,
                "bias": None,
            }
            continue

        _, median_val, p_low, p_high, sig1_low, sig1_high = intervals
        mean_val = float(np.mean(valid_col))
        std_val = float(np.std(valid_col, ddof=1)) if n_valid > 1 else 0.0
        sem_val = float(std_val / np.sqrt(n_valid)) if n_valid > 0 else 0.0

        # Fisher-Pearson Skewness
        if n_valid >= 3 and std_val > 1e-15:
            centred = valid_col - mean_val
            m3 = float(np.mean(centred * centred * centred))  # ** 3 is many times slower
            skew_val = float((m3 / (std_val ** 3)) * (np.sqrt(n_valid * (n_valid - 1)) / (n_valid - 2)))
        elif std_val > 1e-15:
            skew_val = float(3.0 * (mean_val - median_val) / std_val)
        else:
            skew_val = 0.0

        asym_lower = float(median_val - p_low)
        asym_upper = float(p_high - median_val)

        # Flag skewed distributions where asymmetric intervals represent reality better than +/- SD
        is_skewed = bool(
            abs(skew_val) > 0.45
            or (
                asym_lower > 1e-9
                and asym_upper > 1e-9
                and (asym_lower / asym_upper > 1.35 or asym_upper / asym_lower > 1.35)
            )
        )

        bias = float((det_val - median_val) / std_val) if (det_val is not None and std_val > 1e-15) else None

        summary[param_name] = {
            "parameter_name": param_name,
            "interval": f"{interval_pct:.0f}% percentile",
            "sample_count": n_valid,
            "mean": mean_val,
            "standard_deviation": std_val,
            "std_dev": std_val,
            "std": std_val,
            "sem": sem_val,
            "median": median_val,
            "percentile_95_lower": p_low,
            "percentile_95_upper": p_high,
            "interval_95_lower": p_low,
            "interval_95_upper": p_high,
            "eti_95_lower": p_low,
            "eti_95_upper": p_high,
            "lower_1sigma": sig1_low,
            "upper_1sigma": sig1_high,
            "percentile_68_lower": sig1_low,
            "percentile_68_upper": sig1_high,
            "half_percentile_68_width": float((sig1_high - sig1_low) / 2.0),
            "credible_interval_68_lower": sig1_low,
            "credible_interval_68_upper": sig1_high,
            "half_credible_interval_68_width": float((sig1_high - sig1_low) / 2.0),
            "stderr": std_val,  # For ChemEx resampling, stderr was replicate SD
            "skew": skew_val,
            "asymmetric_lower": asym_lower,
            "asymmetric_upper": asym_upper,
            "is_skewed": is_skewed,
            "deterministic_value": det_val,
            "bias": bias,
        }

    return summary


def compute_freedman_diaconis_bins(data: np.ndarray) -> int:
    """Calculate optimal number of histogram bins using Freedman-Diaconis rule."""
    valid = data[~np.isnan(data)]
    n = len(valid)
    if n < 2:
        return 10

    q75, q25 = np.percentile(valid, [75, 25])
    iqr = q75 - q25
    val_range = float(np.max(valid) - np.min(valid))

    if iqr > 1e-12 and val_range > 1e-12:
        bin_width = 2.0 * iqr * (n ** (-1.0 / 3.0))
        if bin_width > 0:
            num_bins = int(np.ceil(val_range / bin_width))
            return int(np.clip(num_bins, 15, 80))

    # Fallback to Scott's rule
    std = float(np.std(valid, ddof=1))
    if std > 1e-12 and val_range > 1e-12:
        bin_width = 3.49 * std * (n ** (-1.0 / 3.0))
        if bin_width > 0:
            num_bins = int(np.ceil(val_range / bin_width))
            return int(np.clip(num_bins, 15, 80))

    # Fallback to square-root rule
    return int(np.clip(int(np.ceil(np.sqrt(n))), 10, 50))


def compute_parameter_histogram(
    replicates: np.ndarray,
    parameter_names: List[str],
    target_param: str,
    bins: Optional[int] = None,
    deterministic_value: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """
    Compute 1D server-side histogram binning with Freedman-Diaconis rule.
    Returns bin edges, bin centers, counts, and statistical markers.
    """
    col_idx = find_parameter(target_param, parameter_names)
    if col_idx is None:
        return None

    col = replicates[:, col_idx]
    valid = col[~np.isnan(col)]
    n = len(valid)
    if n == 0:
        return None

    if bins is None or bins <= 0:
        num_bins = compute_freedman_diaconis_bins(valid)
    else:
        num_bins = int(np.clip(bins, 5, 200))

    counts, bin_edges = np.histogram(valid, bins=num_bins)
    bin_centers = (bin_edges[:-1] + bin_edges[1:]) / 2.0

    median_val = float(np.median(valid))
    mean_val = float(np.mean(valid))
    std_val = float(np.std(valid, ddof=1)) if n > 1 else 0.0
    p_low = float(np.percentile(valid, 2.5))
    p_high = float(np.percentile(valid, 97.5))
    p68_low = float(np.percentile(valid, 16.0))
    p68_high = float(np.percentile(valid, 84.0))
    p68_half_width = float((p68_high - p68_low) / 2.0)

    # Compute skew
    if n >= 3 and std_val > 1e-15:
        m3 = float(np.mean((valid - mean_val) ** 3))
        skew_val = float((m3 / (std_val ** 3)) * (np.sqrt(n * (n - 1)) / (n - 2)))
    else:
        skew_val = 0.0

    return {
        "parameter_name": parameter_names[col_idx],
        "sample_count": n,
        "bin_edges": bin_edges.tolist(),
        "bin_centers": bin_centers.tolist(),
        "counts": counts.tolist(),
        "median": median_val,
        "mean": mean_val,
        "std_dev": std_val,
        "percentile_95_lower": p_low,
        "percentile_95_upper": p_high,
        "percentile_68_lower": p68_low,
        "percentile_68_upper": p68_high,
        "half_percentile_68_width": p68_half_width,
        "credible_interval_68_lower": p68_low,
        "credible_interval_68_upper": p68_high,
        "half_credible_interval_68_width": p68_half_width,
        "lower_1sigma": p68_low,
        "upper_1sigma": p68_high,
        "stderr": p68_half_width,
        "deterministic_value": deterministic_value,
        "skew": skew_val,
        "is_skewed": bool(abs(skew_val) > 0.45 or abs((median_val - p_low) - (p_high - median_val)) / max(std_val, 1e-6) > 0.3),
    }


def compute_joint_2d_distribution(
    replicates: np.ndarray,
    parameter_names: List[str],
    param_x: str,
    param_y: str,
    bins: int = 25,
    x_deterministic: Optional[float] = None,
    y_deterministic: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """
    Compute 2D joint histogram / density grid and correlation for a parameter pair.
    """
    idx_x = find_parameter(param_x, parameter_names)
    idx_y = find_parameter(param_y, parameter_names)

    if idx_x is None or idx_y is None:
        return None

    x_col = replicates[:, idx_x]
    y_col = replicates[:, idx_y]

    mask = ~np.isnan(x_col) & ~np.isnan(y_col)
    x_valid = x_col[mask]
    y_valid = y_col[mask]

    n = len(x_valid)
    if n == 0:
        return None

    # Correlation coefficient
    if np.std(x_valid) > 1e-12 and np.std(y_valid) > 1e-12:
        r_matrix = np.corrcoef(x_valid, y_valid)
        r_val = float(r_matrix[0, 1]) if not np.isnan(r_matrix[0, 1]) else 0.0
    else:
        r_val = 0.0

    num_bins = int(np.clip(bins, 10, 60))
    counts_2d, x_edges, y_edges = np.histogram2d(x_valid, y_valid, bins=num_bins)
    x_centers = ((x_edges[:-1] + x_edges[1:]) / 2.0).tolist()
    y_centers = ((y_edges[:-1] + y_edges[1:]) / 2.0).tolist()

    return {
        "param_x": parameter_names[idx_x],
        "param_y": parameter_names[idx_y],
        "sample_count": n,
        "correlation_r": r_val,
        "x_edges": x_edges.tolist(),
        "y_edges": y_edges.tolist(),
        "x_bins": x_centers,
        "y_bins": y_centers,
        "x_centers": x_centers,
        "y_centers": y_centers,
        "counts_2d": counts_2d.T.tolist(),  # Transpose so rows are Y and columns are X
        "x_deterministic": x_deterministic,
        "y_deterministic": y_deterministic,
        "x_median": float(np.median(x_valid)),
        "y_median": float(np.median(y_valid)),
        "x_percentiles_95": [float(np.percentile(x_valid, 2.5)), float(np.percentile(x_valid, 97.5))],
        "y_percentiles_95": [float(np.percentile(y_valid, 2.5)), float(np.percentile(y_valid, 97.5))],
    }


def compute_correlation_matrix(
    replicates: np.ndarray,
    parameter_names: List[str],
) -> Dict[str, Any]:
    """Compute pairwise Pearson correlation matrix from replicate array."""
    n_params = len(parameter_names)
    matrix = [[0.0] * n_params for _ in range(n_params)]

    for i in range(n_params):
        matrix[i][i] = 1.0
        for j in range(i + 1, n_params):
            xi = replicates[:, i]
            xj = replicates[:, j]
            mask = ~np.isnan(xi) & ~np.isnan(xj)
            if np.sum(mask) > 1:
                std_i = np.std(xi[mask])
                std_j = np.std(xj[mask])
                if std_i > 1e-12 and std_j > 1e-12:
                    r = np.corrcoef(xi[mask], xj[mask])[0, 1]
                    val = float(r) if not np.isnan(r) else 0.0
                else:
                    val = 0.0
            else:
                val = 0.0
            matrix[i][j] = val
            matrix[j][i] = val

    return {
        "parameters": unique_names(parameter_names),
        "matrix": matrix,
    }


def propagate_derived_quantities(
    replicates: np.ndarray,
    parameter_names: List[str],
) -> Dict[str, np.ndarray]:
    """
    Evaluate derived quantities per replicate sample to preserve exact parameter correlations.
    Calculates k_AB = k_ex * p_B, k_BA = k_ex * (1 - p_B), tau_B = 1 / k_BA (in seconds & ms).
    """
    kex_idx = find_parameter("KEX_AB", parameter_names)
    pb_idx = find_parameter("PB", parameter_names)

    derived: Dict[str, np.ndarray] = {}

    if kex_idx is not None and pb_idx is not None:
        kex_samples = replicates[:, kex_idx]
        pb_samples = replicates[:, pb_idx]

        kab_samples = kex_samples * pb_samples
        kba_samples = kex_samples * (1.0 - pb_samples)

        # Avoid division by zero
        with np.errstate(divide="ignore", invalid="ignore"):
            tau_b_sec = np.where(kba_samples > 0, 1.0 / kba_samples, np.nan)
            tau_b_ms = tau_b_sec * 1000.0

        derived["KAB"] = kab_samples
        derived["KBA"] = kba_samples
        derived["PA"] = 1.0 - pb_samples
        derived["TAU_B_SEC"] = tau_b_sec
        derived["TAU_B_MS"] = tau_b_ms

    return derived


# --- Persistence Layer (.npz) & Fallback Reader ---


def _write_npz(npz_path: Path, arrays: Dict[str, Any]) -> None:
    """Write an .npz without compression, and replace the file only once it is complete.

    Samples are nearly random digits: compression saved a third of the space, but took many
    times as long to write, and all parameters had to be unpacked to read one.
    """
    npz_path.parent.mkdir(parents=True, exist_ok=True)
    # The suffix .tmp keeps an unfinished file out of the fingerprint of the run
    tmp_path = npz_path.with_name(f".{npz_path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with tmp_path.open("xb") as f:
            np.savez(f, **arrays)
        os.replace(tmp_path, npz_path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def _is_compressed(npz_path: Path) -> bool:
    with zipfile.ZipFile(npz_path) as archive:
        return any(info.compress_type != zipfile.ZIP_STORED for info in archive.infolist())


def _map_npz_array(npz_path: Path, name: str) -> Optional[np.ndarray]:
    """An array of an .npz without reading it: only the parts that are used come from the disk.

    None if it is compressed, or not a plain array in C order.
    """
    with zipfile.ZipFile(npz_path) as archive:
        info = next((i for i in archive.infolist() if i.filename == f"{name}.npy"), None)
    if info is None or info.compress_type != zipfile.ZIP_STORED:
        return None
    with npz_path.open("rb") as f:
        # The header before the data repeats the name, and its extra field can differ from the directory's
        f.seek(info.header_offset)
        header = f.read(30)
        if len(header) != 30 or header[:4] != b"PK\x03\x04":
            return None
        f.seek(sum(struct.unpack("<HH", header[26:30])), os.SEEK_CUR)
        version = np.lib.format.read_magic(f)
        if version not in ((1, 0), (2, 0)):
            return None
        read_header = (
            np.lib.format.read_array_header_1_0 if version == (1, 0) else np.lib.format.read_array_header_2_0
        )
        shape, fortran_order, dtype = read_header(f)
        if fortran_order or dtype.hasobject or 0 in shape:
            return None
        return np.asarray(np.memmap(f, dtype=dtype, mode="r", offset=f.tell(), shape=shape))


def save_replicates_npz(
    npz_path: Union[str, Path],
    replicates: np.ndarray,
    parameter_names: List[str],
    chisqr: Optional[np.ndarray] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    """Save replicate matrix and parameter list to an .npz archive."""
    npz_path = Path(npz_path)

    arrays: Dict[str, Any] = {
        "replicates": replicates.astype(np.float64),
        "parameter_names": np.array(parameter_names, dtype=str),
    }
    if chisqr is not None:
        arrays["chisqr"] = chisqr.astype(np.float64)

    if metadata is not None:
        arrays["metadata_json"] = np.array([json.dumps(metadata)], dtype=str)

    _write_npz(npz_path, arrays)
    logger.info("Saved replicate archive to %s", npz_path)


def _chain_metadata(chains: np.ndarray, discarded_steps: int = 0, thin: int = 1) -> Dict[str, int]:
    """What is stored with chains, and given for chains that were just read from samples.tsv."""
    walkers, steps = chains.shape[:2] if chains.ndim == 3 else (1, chains.shape[0])
    return {"discarded_steps": discarded_steps, "thin": thin, "walkers": walkers, "steps": steps}


def save_mcmc_chains_npz(
    npz_path: Union[str, Path],
    chains: np.ndarray,
    parameter_names: List[str],
    discarded_steps: int = 0,
    thin: int = 1,
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    """
    Save MCMC posterior chains to .npz preserving walker and step dimensions.
    Shape: (n_walkers, n_steps, n_parameters)
    """
    npz_path = Path(npz_path)

    meta = {**(metadata or {}), **_chain_metadata(chains, discarded_steps, thin)}

    _write_npz(npz_path, {
        "chains": chains.astype(np.float64),
        "parameter_names": np.array(parameter_names, dtype=str),
        "metadata_json": np.array([json.dumps(meta)], dtype=str),
    })
    logger.info("Saved MCMC chains archive to %s", npz_path)


def _read_regular_samples(samples_file: Path, n_columns: int) -> Optional[np.ndarray]:
    """All rows by numpy's reader, or None if a value is missing or not a number."""
    try:
        table = np.loadtxt(samples_file, delimiter="\t", skiprows=1, ndmin=2, comments=None, encoding="utf-8")
    except ValueError:
        return None
    return table if table.shape[1] == n_columns else None


def parse_tsv_samples_matrix(samples_file: Path) -> Tuple[List[str], np.ndarray, Optional[np.ndarray]]:
    """Parse ChemEx samples.tsv into (parameter_names, replicates_array, chisqr_array)."""
    if not samples_file.is_file():
        return [], np.empty((0, 0)), None

    try:
        with samples_file.open(encoding="utf-8") as f:
            header_line, has_rows = f.readline(), bool(f.readline().strip())
    except Exception as exc:
        logger.warning("Could not read samples.tsv at %s: %s", samples_file, exc)
        return [], np.empty((0, 0)), None

    if not header_line:
        return [], np.empty((0, 0)), None

    raw_headers = [h.strip() for h in header_line.split("\t") if h.strip()]
    headers = [clean_param_name(h) for h in raw_headers]

    chisqr_col = None
    param_indices = []
    param_names = []

    for idx, h in enumerate(headers):
        if h.lower() in ("chisqr", "chi2", "chisq"):
            chisqr_col = idx
        else:
            param_indices.append(idx)
            param_names.append(raw_headers[idx])

    # The loop below takes any file, but is several times slower, which counts for a long MCMC run
    table = _read_regular_samples(samples_file, len(headers)) if has_rows else None
    if table is not None:
        if chisqr_col is None:
            return param_names, table, None
        return param_names, np.take(table, param_indices, axis=1), table[:, chisqr_col].copy()

    try:
        lines = samples_file.read_text(encoding="utf-8").splitlines()
    except Exception as exc:
        logger.warning("Could not read samples.tsv at %s: %s", samples_file, exc)
        return [], np.empty((0, 0)), None

    rows: List[List[float]] = []
    chisqr_vals: List[float] = []

    for line in lines[1:]:
        s_line = line.strip()
        if not s_line:
            continue
        tokens = s_line.split("\t")
        row: List[float] = []
        for p_idx in param_indices:
            if p_idx < len(tokens):
                tok = tokens[p_idx].strip()
                if tok.lower() == "nan" or not tok:
                    row.append(np.nan)
                else:
                    try:
                        row.append(float(tok))
                    except ValueError:
                        row.append(np.nan)
            else:
                row.append(np.nan)
        rows.append(row)

        if chisqr_col is not None and chisqr_col < len(tokens):
            c_tok = tokens[chisqr_col].strip()
            try:
                chisqr_vals.append(float(c_tok))
            except ValueError:
                chisqr_vals.append(np.nan)

    replicates = np.array(rows, dtype=np.float64)
    chisqr = np.array(chisqr_vals, dtype=np.float64) if chisqr_vals else None

    return param_names, replicates, chisqr


@contextmanager
def shared_replicates(uncompress: bool = False) -> Iterator[None]:
    """Load the samples of each folder, and take their percentiles, once for all the work in this block.

    Building the results of a run needs them in the parser and in the uncertainties of each
    step, and those of a long MCMC run take seconds to load. They are released at the end of
    the block, as they take hundreds of megabytes. The arrays are shared: do not change them.

    With ``uncompress``, sample files of older versions are written again without compression,
    so that a request can read one parameter without unpacking all of them.
    """
    if _SHARED.get() is not None:  # an outer block shares them already
        yield
        return
    token = _SHARED.set(_SharedReplicates(uncompress=uncompress))
    try:
        yield
    finally:
        _SHARED.reset(token)


def load_replicates_or_fallback(
    method_dir: Union[str, Path],
    method_type: str = "MonteCarlo",
    *,
    mapped: bool = False,
) -> Optional[Dict[str, Any]]:
    """The samples in a folder, see ``_load_replicates``; read once within ``shared_replicates``.

    ``mapped`` is for a request that needs a few parameters: the samples stay in the file, and
    only the columns that are used are read. Do not keep them after the request.
    """
    shared = _SHARED.get()
    if shared is None or mapped:
        return _load_replicates(method_dir, method_type, mapped)
    key = (str(Path(method_dir).resolve()), method_type.lower())
    if key not in shared.loaded:
        loaded = _load_replicates(method_dir, method_type)
        if loaded is None:
            return None
        shared.loaded[key] = loaded
    return dict(shared.loaded[key])  # callers add keys of their own


def _load_replicates(
    method_dir: Union[str, Path],
    method_type: str = "MonteCarlo",
    mapped: bool = False,
) -> Optional[Dict[str, Any]]:
    """
    Load replicates array with automatic backfill and fallback.
    1. Looks for replicates.npz (or mcmc_chains.npz).
    2. If missing, checks for samples.tsv, parses and caches as .npz.
    3. Returns dict containing 'replicates', 'parameter_names', 'chisqr', 'is_mcmc', 'chains'.
    """
    method_dir = Path(method_dir)
    if not method_dir.is_dir():
        return None

    is_mcmc = method_type.lower() in ("mcmc", "mcmc posterior sampling")
    npz_file = method_dir / ("mcmc_chains.npz" if is_mcmc else "replicates.npz")
    samples_file = method_dir / "samples.tsv"

    # 1. Try loading existing .npz
    if npz_file.is_file():
        try:
            samples_key = "chains" if is_mcmc else "replicates"
            in_file = _map_npz_array(npz_file, samples_key) if mapped else None
            with np.load(npz_file, allow_pickle=False) as archive:
                data = {key: archive[key] for key in archive.files if in_file is None or key != samples_key}
            if in_file is not None:
                data[samples_key] = in_file
            shared = _SHARED.get()
            if shared is not None and shared.uncompress and _is_compressed(npz_file):
                try:
                    _write_npz(npz_file, data)
                except OSError as exc:
                    logger.warning("Could not write %s without compression: %s", npz_file, exc)
            if is_mcmc and "chains" in data:
                chains = data["chains"]
                p_names = [str(x) for x in data["parameter_names"]]
                meta = json.loads(str(data["metadata_json"][0])) if "metadata_json" in data else {}
                # Flatten chains for summary statistics (n_walkers * n_steps, n_params)
                if chains.ndim == 3:
                    w, s, p = chains.shape
                    flat_replicates = chains.reshape(w * s, p)
                else:
                    flat_replicates = chains
                return {
                    "replicates": flat_replicates,
                    "chains": chains,
                    "parameter_names": p_names,
                    "chisqr": data.get("chisqr"),
                    "metadata": meta,
                    "is_mcmc": True,
                }
            elif "replicates" in data:
                p_names = [str(x) for x in data["parameter_names"]]
                return {
                    "replicates": data["replicates"],
                    "parameter_names": p_names,
                    "chisqr": data.get("chisqr"),
                    "metadata": json.loads(str(data["metadata_json"][0])) if "metadata_json" in data else {},
                    "is_mcmc": False,
                }
        except Exception as exc:
            logger.warning("Failed to load .npz at %s: %s; attempting fallback", npz_file, exc)

    # 2. Backfill from samples.tsv
    if samples_file.is_file():
        p_names, replicates, chisqr = parse_tsv_samples_matrix(samples_file)
        if len(p_names) > 0 and replicates.shape[0] > 0:
            if is_mcmc:
                # Check diagnostics for walker structure
                diag_file = method_dir / "diagnostics.toml"
                walkers = 1
                discarded_steps = 0
                thin = 1
                if diag_file.is_file():
                    try:
                        import tomllib
                        diag_data = tomllib.loads(diag_file.read_text(encoding="utf-8"))
                        walkers = int(diag_data.get("walkers", 1))
                        discarded_steps = int(diag_data.get("discarded_steps", 0))
                        thin = int(diag_data.get("thin", 1))
                    except Exception:
                        pass

                total_samples = replicates.shape[0]
                if walkers > 1 and total_samples % walkers == 0:
                    steps = total_samples // walkers
                    chains = replicates.reshape((walkers, steps, replicates.shape[1]))
                else:
                    chains = replicates[np.newaxis, ...]

                try:
                    save_mcmc_chains_npz(
                        npz_file,
                        chains,
                        p_names,
                        discarded_steps=discarded_steps,
                        thin=thin,
                    )
                except Exception as save_exc:
                    logger.warning("Could not cache MCMC npz: %s", save_exc)

                return {
                    "replicates": replicates,
                    "chains": chains,
                    "parameter_names": p_names,
                    "chisqr": chisqr,
                    "metadata": _chain_metadata(chains, discarded_steps, thin),
                    "is_mcmc": True,
                }
            else:
                try:
                    save_replicates_npz(npz_file, replicates, p_names, chisqr=chisqr)
                except Exception as save_exc:
                    logger.warning("Could not cache resampling npz: %s", save_exc)

                return {
                    "replicates": replicates,
                    "parameter_names": p_names,
                    "chisqr": chisqr,
                    "metadata": {},
                    "is_mcmc": False,
                }

    # 3. Check group directories (e.g. Groups/*/Statistics/{dir_name})
    from .chemex_output import locate
    all_stat_dirs = locate.all_statistics_dirs(method_dir.parent.parent, method_dir.name)
    group_dirs_to_check = [d for d in all_stat_dirs if d != method_dir and "Groups" in d.parts]
    if group_dirs_to_check:
        all_p_names: list[str] = []
        all_reps: list[np.ndarray] = []
        all_chisqr: list[np.ndarray] = []
        for g_method_dir in group_dirs_to_check:
            g_rep = load_replicates_or_fallback(g_method_dir, method_type)
            if g_rep is not None and g_rep.get("replicates") is not None and len(g_rep["parameter_names"]) > 0:
                all_p_names.extend(g_rep["parameter_names"])
                all_reps.append(g_rep["replicates"])
                if g_rep.get("chisqr") is not None:
                    all_chisqr.append(g_rep["chisqr"])

        if all_reps and all_p_names:
                min_rows = min(r.shape[0] for r in all_reps)
                trimmed_reps = [r[:min_rows] for r in all_reps]
                combined_reps = np.hstack(trimmed_reps)
                combined_chisqr = np.sum([c[:min_rows] for c in all_chisqr], axis=0) if all_chisqr else None
                method_dir.mkdir(parents=True, exist_ok=True)
                if is_mcmc:
                    try:
                        save_mcmc_chains_npz(npz_file, combined_reps[np.newaxis, ...], all_p_names)
                    except Exception as save_exc:
                        logger.warning("Could not cache MCMC npz from groups: %s", save_exc)
                    return {
                        "replicates": combined_reps,
                        "chains": combined_reps[np.newaxis, ...],
                        "parameter_names": all_p_names,
                        "chisqr": combined_chisqr,
                        "metadata": _chain_metadata(combined_reps[np.newaxis, ...]),
                        "is_mcmc": True,
                    }
                else:
                    try:
                        save_replicates_npz(npz_file, combined_reps, all_p_names, chisqr=combined_chisqr)
                    except Exception as save_exc:
                        logger.warning("Could not cache resampling npz from groups: %s", save_exc)
                    return {
                        "replicates": combined_reps,
                        "parameter_names": all_p_names,
                        "chisqr": combined_chisqr,
                        "metadata": {},
                        "is_mcmc": False,
                    }

    return None
