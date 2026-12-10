"""
Residue mapping for Structure Viewer.

Maps NMR residue keys (from ChemEx results) onto protein structure residues
(PDB/mmCIF), handling chain selection, residue number offset, and auto-offset
detection by residue type matching.
"""

from __future__ import annotations

import os
import logging
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from ..fitting.spin_system import SpinSystemKey, sort_spin_keys
from ..results_bundle import store, is_bundle_valid
from ...routers.analysis import _get_analysis_run_dir
from ...models import Analysis, Project

logger = logging.getLogger(__name__)


@dataclass
class StructureResidue:
    """A residue from a structure file."""
    chain: str
    auth_seq_id: int
    pdb_ins_code: str
    res_name: str  # 3-letter code
    res_name_1letter: str  # 1-letter code
    #: mmCIF ``label_seq_id``. ``None`` for PDB files, which carry no label
    #: numbering. The D5 rule: the offset applies to whichever numbering the
    #: user selected, and "label" falls back to auth when this is ``None``.
    label_seq_id: Optional[int] = None


@dataclass
class MappedResidue:
    """NMR residue mapped to structure residue."""
    nmr_key: str
    nmr_res_num: int
    nmr_symbol: Optional[str]
    chain: str
    #: Residue number in the numbering that was used for matching (auth or label).
    struct_res_num: int
    struct_ins_code: str
    struct_res_name: str
    nmr_res_name: Optional[str]
    value: Optional[float]
    error: Optional[float]
    has_data: bool
    #: Why the residue has (or lacks) a value. One of:
    #: ``ok``       - mapped, and the metric has a value;
    #: ``failed``   - the metric was fitted for this residue but produced no value;
    #: ``no_data``  - the metric was never computed for this residue;
    #: ``missing``  - the NMR residue has no counterpart in the structure.
    status: str
    #: True when the NMR residue type matches the structure residue type after
    #: the offset was applied (only meaningful when a project sequence exists).
    type_match: bool
    scope: str
    probe: str
    #: The other numbering scheme(s), carried so exports can always emit auth ids.
    struct_auth_res_num: Optional[int] = None
    struct_label_res_num: Optional[int] = None


@dataclass
class MatchReport:
    """Report of NMR-to-structure mapping results."""
    total_nmr: int
    total_struct: int
    matched: int
    type_matches: int
    offset_used: int
    chain: str
    all_chains: bool
    unmatched_nmr: List[str]
    unmatched_struct: List[int]
    #: Residual numbering the mapping was performed in ("auth" | "label").
    numbering: str = "auth"
    #: True when "label" was requested but the file has no label numbering, so
    #: auth numbering was used instead (PDB files).
    numbering_fallback: bool = False


def parse_structure_file(
    structure_path: str,
    model_index: int = 0,
) -> Dict[str, List[StructureResidue]]:
    """Parse PDB/mmCIF file and return residues grouped by chain.

    ``model_index`` selects the model for a multi-model file (an NMR ensemble).
    Any other model is ignored, matching what the viewer shows.
    """
    ext = structure_path.lower().split('.')[-1]

    if ext in ('pdb', 'ent'):
        return _parse_pdb(structure_path, model_index)
    elif ext in ('cif', 'mmcif'):
        return _parse_mmcif(structure_path, model_index)
    elif ext == 'bcif':
        # BCIF requires binary parsing - fallback to mmcif if available
        raise NotImplementedError("BCIF parsing not yet implemented")
    else:
        raise ValueError(f"Unsupported structure format: {ext}")


def _pick_model(structure, model_index: int):
    """The requested model of a parsed BioPython structure, or None.

    BioPython indexes models from 0; an out-of-range index (a stale saved
    choice after the file was replaced) falls back to the first model rather
    than failing the whole request.
    """
    if model_index is None:
        model_index = 0
    if 0 <= model_index < len(structure):
        return structure[model_index]
    if len(structure) > 0:
        logger.warning(
            "Model %s not present (file has %d); using model 0",
            model_index,
            len(structure),
        )
        return structure[0]
    return None


def list_structure_models(structure_path: str) -> List[Dict[str, int]]:
    """Describe every model in a structure file.

    Returns ``[{model, atom_count, residue_count}]``; a single-model file gives
    one entry, and an unparseable file gives an empty list so the UI can hide
    the selector instead of failing.
    """
    ext = structure_path.lower().split('.')[-1]
    try:
        if ext in ('pdb', 'ent'):
            from Bio.PDB import PDBParser

            structure = PDBParser(QUIET=True).get_structure("structure", structure_path)
        elif ext in ('cif', 'mmcif'):
            from Bio.PDB import MMCIFParser

            structure = MMCIFParser(QUIET=True).get_structure("structure", structure_path)
        else:
            return []
    except Exception as exc:  # malformed file: no selector
        logger.warning("Could not list models for %s: %s", structure_path, exc)
        return []

    models: List[Dict[str, int]] = []
    for index, model in enumerate(structure):
        residues = 0
        atoms = 0
        for chain in model:
            for residue in chain:
                if residue.id[0] != " ":
                    continue
                residues += 1
                atoms += len(residue)
        models.append({"model": index, "atom_count": atoms, "residue_count": residues})
    return models


def _parse_pdb(
    pdb_path: str,
    model_index: int = 0,
) -> Dict[str, List[StructureResidue]]:
    """Parse PDB file using BioPython."""
    try:
        from Bio.PDB import PDBParser
    except ImportError:
        raise RuntimeError("BioPython not installed. Install with: pip install biopython")
    
    parser = PDBParser(QUIET=True)
    structure = parser.get_structure("structure", pdb_path)
    
    chains = {}
    selected = _pick_model(structure, model_index)
    if selected is not None:
        for chain in selected:
            chain_id = chain.id
            if chain_id not in chains:
                chains[chain_id] = []
            
            for residue in chain:
                # Skip hetero residues (water, ligands) - keep only polymer
                if residue.id[0] != " ":
                    continue
                
                auth_seq_id = residue.id[1]
                ins_code = residue.id[2].strip() if residue.id[2] != " " else ""
                res_name = residue.resname
                
                # Convert 3-letter to 1-letter
                res_name_1letter = _three_to_one(res_name)
                
                chains[chain_id].append(StructureResidue(
                    chain=chain_id,
                    auth_seq_id=auth_seq_id,
                    pdb_ins_code=ins_code,
                    res_name=res_name,
                    res_name_1letter=res_name_1letter,
                ))
    
    return chains


def _parse_mmcif(
    cif_path: str,
    model_index: int = 0,
) -> Dict[str, List[StructureResidue]]:
    """Parse mmCIF file using BioPython."""
    try:
        from Bio.PDB import MMCIFParser
    except ImportError:
        raise RuntimeError("BioPython not installed. Install with: pip install biopython")
    
    parser = MMCIFParser(QUIET=True)
    structure = parser.get_structure("structure", cif_path)
    label_ids = _mmcif_label_seq_lookup(cif_path)
    
    chains = {}
    selected = _pick_model(structure, model_index)
    if selected is not None:
        for chain in selected:
            chain_id = chain.id
            if chain_id not in chains:
                chains[chain_id] = []
            
            for residue in chain:
                if residue.id[0] != " ":
                    continue
                
                auth_seq_id = residue.id[1]
                ins_code = residue.id[2].strip() if residue.id[2] != " " else ""
                res_name = residue.resname
                res_name_1letter = _three_to_one(res_name)
                
                chains[chain_id].append(StructureResidue(
                    chain=chain_id,
                    auth_seq_id=auth_seq_id,
                    pdb_ins_code=ins_code,
                    res_name=res_name,
                    res_name_1letter=res_name_1letter,
                    label_seq_id=label_ids.get((chain_id, auth_seq_id, ins_code)),
                ))
    
    return chains


def _mmcif_label_seq_lookup(cif_path: str) -> Dict[Tuple[str, int, str], int]:
    """Map (auth chain, auth seq id, insertion code) to ``label_seq_id``.

    BioPython's MMCIFParser reports auth numbering, so label ids are read
    straight from ``_atom_site``. Files without label numbering return an
    empty map, which makes the caller fall back to auth numbering.
    """
    try:
        from Bio.PDB.MMCIF2Dict import MMCIF2Dict
    except ImportError:
        return {}

    try:
        data = MMCIF2Dict(cif_path)
    except Exception as exc:  # pragma: no cover - malformed file
        logger.warning("Could not read label_seq_id from %s: %s", cif_path, exc)
        return {}

    label_seq = data.get("_atom_site.label_seq_id") or []
    if not label_seq:
        return {}

    auth_asym = (
        data.get("_atom_site.auth_asym_id")
        or data.get("_atom_site.label_asym_id")
        or []
    )
    auth_seq = (
        data.get("_atom_site.auth_seq_id")
        or data.get("_atom_site.label_seq_id")
        or []
    )
    ins_codes = data.get("_atom_site.pdbx_PDB_ins_code") or []

    lookup: Dict[Tuple[str, int, str], int] = {}
    for i, raw_label in enumerate(label_seq):
        try:
            label_id = int(raw_label)
            auth_id = int(auth_seq[i]) if i < len(auth_seq) else None
        except (TypeError, ValueError):
            # '.' / '?' appear for non-polymer atoms.
            continue
        if auth_id is None or i >= len(auth_asym):
            continue
        ins = ins_codes[i] if i < len(ins_codes) else ""
        if ins in ("?", ".", None):
            ins = ""
        lookup[(auth_asym[i], auth_id, ins)] = label_id

    return lookup


def _three_to_one(three_letter: str) -> str:
    """Convert 3-letter amino acid code to 1-letter."""
    mapping = {
        "ALA": "A", "ARG": "R", "ASN": "N", "ASP": "D", "CYS": "C",
        "GLU": "E", "GLN": "Q", "GLY": "G", "HIS": "H", "ILE": "I",
        "LEU": "L", "LYS": "K", "MET": "M", "PHE": "F", "PRO": "P",
        "SER": "S", "THR": "T", "TRP": "W", "TYR": "Y", "VAL": "V",
        "MSE": "M",  # Selenomethionine
        "SEC": "U",  # Selenocysteine
        "PYL": "O",  # Pyrrolysine
    }
    return mapping.get(three_letter.upper(), "X")


def get_nmr_residues_from_analysis(
    analysis: Analysis,
    step_name: str
) -> List[Tuple[str, int, Optional[str], str]]:
    """Get NMR residue keys from analysis results bundle.
    
    Returns list of (nmr_key, res_num, symbol, probe).
    """
    run_dir = _get_analysis_run_dir(analysis)
    if not run_dir or not os.path.exists(run_dir):
        return []
    
    if not is_bundle_valid(run_dir):
        return []
    
    summary = store.get_summary(run_dir)
    step_data = summary.get("steps", {}).get(step_name)
    if not step_data:
        return []
    
    residues = []
    for res_key in step_data.get("residues", {}).keys():
        spin_key = SpinSystemKey.parse(res_key)
        probe = "-".join(spin_key.spins) if spin_key.spins else "N"
        residues.append((res_key, spin_key.res_num, spin_key.symbol or None, probe))
    
    # Sort by residue number
    residues.sort(key=lambda x: x[1])
    return residues


def get_metric_values(
    analysis: Analysis,
    step_name: str,
    metric_key: str
) -> Dict[str, Tuple[Optional[float], Optional[float], str]]:
    """Get metric values for all residues in a step.
    
    Returns dict: nmr_key -> (value, error, scope)
    """
    run_dir = _get_analysis_run_dir(analysis)
    if not run_dir or not os.path.exists(run_dir):
        return {}
    
    if not is_bundle_valid(run_dir):
        return {}
    
    summary = store.get_summary(run_dir)
    step_data = summary.get("steps", {}).get(step_name)
    if not step_data:
        return {}
    
    # For exchange analyses, metric_key maps to section
    # For relaxation/SDM, different logic
    atype = (analysis.analysis_type or "").upper()
    values = {}
    
    if atype in ("15N-CEST", "CEST", "CPMG", "EXCHANGE"):
        values = _get_exchange_metric_values(step_data, metric_key)
    elif atype in ("R1", "R2", "HETNOE"):
        values = _get_relaxation_metric_values(summary, metric_key)
    elif atype == "SDM":
        values = _get_sdm_metric_values(summary, metric_key)
    
    return values


def _get_exchange_metric_values(
    step_data: Dict[str, Any],
    metric_key: str
) -> Dict[str, Tuple[Optional[float], Optional[float], str]]:
    """Extract metric values from exchange analysis step data."""
    values = {}
    residues = step_data.get("residues", {})
    
    # Map metric_key to section
    section_map = {
        "dw_ab": "DW_AB",
        "dw_ac": "DW_AC",
        "kex_ab": "kex_ab",  # global
        "pb": "pb",  # global
        "kab": "kab",  # global (derived)
        "kba": "kba",  # global (derived)
        "tau_b": "tau_b",  # global (derived)
        "cs_a": "CS_A",
        "cs_b": "CS_B",
        "r1_a": "R1_A",
        "r2_a": "R2_A",
        "r2_b": "R2_B",
    }
    
    # Handle B0-specific metrics (r2_a_800, etc.)
    if metric_key.startswith("r2_a_"):
        b0 = metric_key.replace("r2_a_", "")
        section = f"R2_A, B0->{b0}MHZ"
    elif metric_key.startswith("r1_a_"):
        b0 = metric_key.replace("r1_a_", "")
        section = f"R1_A, B0->{b0}MHZ"
    elif metric_key.startswith("r2_b_"):
        b0 = metric_key.replace("r2_b_", "")
        section = f"R2_B, B0->{b0}MHZ"
    else:
        section = section_map.get(metric_key)
    
    if not section:
        return values
    
    # Check if global
    if section in ("kex_ab", "pb", "kab", "kba", "tau_b"):
        globals_dict = step_data.get("globals", {})
        if section in globals_dict:
            g = globals_dict[section]
            # Apply to all residues
            for res_key in residues:
                values[res_key] = (g.get("value"), g.get("stderr"), "global_shared")
        return values
    
    # Per-residue
    for res_key, res_data in residues.items():
        params = res_data.get("parameters", {})
        if section in params:
            p = params[section]
            values[res_key] = (p.get("value"), p.get("stderr"), "per_residue")
        # Also check flat parameters dict (legacy)
        elif section.lower() in params:
            p = params[section.lower()]
            values[res_key] = (p.get("value"), p.get("stderr"), "per_residue")
    
    return values


def _get_relaxation_metric_values(
    summary: Dict[str, Any],
    metric_key: str
) -> Dict[str, Tuple[Optional[float], Optional[float], str]]:
    """Extract metric values from relaxation analysis."""
    values = {}
    peak_results = summary.get("peak_results", [])
    
    for peak in peak_results:
        assignment = peak.get("assignment", "")
        if not assignment:
            continue
        # Parse assignment to get residue key
        spin_key = SpinSystemKey.parse(assignment)
        nmr_key = spin_key.canonical
        
        if metric_key == "rate":
            rate = peak.get("rate")
            rate_err = peak.get("rate_err")
            values[nmr_key] = (rate, rate_err, "per_residue")
    
    return values


def _get_sdm_metric_values(
    summary: Dict[str, Any],
    metric_key: str
) -> Dict[str, Tuple[Optional[float], Optional[float], str]]:
    """Extract metric values from SDM analysis."""
    values = {}
    residues = summary.get("residues", [])
    
    for res in residues:
        assignment = res.get("assignment", "")
        if not assignment:
            continue
        spin_key = SpinSystemKey.parse(assignment)
        nmr_key = spin_key.canonical
        
        value = res.get(metric_key)
        error = res.get(f"{metric_key}_err")
        if value is not None:
            values[nmr_key] = (value, error, "per_residue")
    
    return values


def sequence_residue_type(
    project_sequence: Optional[str],
    res_num: int,
    sequence_offset: int = 0,
    fallback: Optional[str] = None,
) -> Optional[str]:
    """Expected 1-letter residue type for an NMR residue number.

    The project sequence is stored with its own numbering (see
    ``ProjectSettings.sequence_offset``): letter *i* (0-based) is residue
    ``i + 1 + offset``. Indexing by ``res_num - 1`` alone silently mis-reads
    every residue when a project uses a sequence offset, which then poisons both
    type checks and the auto-offset search.
    """
    if not project_sequence:
        return fallback
    index = res_num - 1 - sequence_offset
    if 0 <= index < len(project_sequence):
        return project_sequence[index]
    return fallback


def residue_number(
    residue: StructureResidue,
    numbering: str = "auth",
) -> Optional[int]:
    """Residue number of ``residue`` in the requested numbering scheme."""
    if numbering == "label":
        return residue.label_seq_id
    return residue.auth_seq_id


def has_label_numbering(structure_chains: Dict[str, List[StructureResidue]]) -> bool:
    """True when the parsed structure carries usable ``label_seq_id`` values."""
    for residues in structure_chains.values():
        for residue in residues:
            if residue.label_seq_id is not None:
                return True
    return False


def map_nmr_to_structure(
    nmr_residues: List[Tuple[str, int, Optional[str], str]],
    structure_chains: Dict[str, List[StructureResidue]],
    chain: str,
    offset: int,
    all_chains: bool,
    project_sequence: Optional[str] = None,
    metric_values: Optional[Dict[str, Tuple[Optional[float], Optional[float], str]]] = None,
    numbering: str = "auth",
    sequence_offset: int = 0,
) -> Tuple[List[MappedResidue], MatchReport]:
    """Map NMR residues to structure residues.

    ``offset`` is applied in the selected numbering scheme (D5): with
    ``numbering="label"`` the NMR residue number is compared against
    ``label_seq_id``, otherwise against ``auth_seq_id``.
    """
    numbering_fallback = numbering == "label" and not has_label_numbering(structure_chains)
    if numbering_fallback:
        numbering = "auth"

    # Select chains to map to
    if all_chains:
        target_chains = list(structure_chains.keys())
    else:
        target_chains = [chain] if chain in structure_chains else []
    
    if not target_chains:
        # No matching chain
        return [], MatchReport(
            total_nmr=len(nmr_residues),
            total_struct=sum(len(c) for c in structure_chains.values()),
            matched=0,
            type_matches=0,
            offset_used=offset,
            chain=chain,
            all_chains=all_chains,
            unmatched_nmr=[r[0] for r in nmr_residues],
            unmatched_struct=[],
            numbering=numbering,
            numbering_fallback=numbering_fallback,
        )
    
    # Build structure residue lookup: (chain, residue number) -> StructureResidue
    struct_lookup = {}
    for ch in target_chains:
        for sr in structure_chains[ch]:
            key = residue_number(sr, numbering)
            if key is None:
                continue
            struct_lookup[(ch, key)] = sr
    
    # Map each NMR residue
    mapped = []
    matched = 0
    type_matches = 0
    unmatched_nmr = []
    matched_struct_keys = set()
    
    for nmr_key, nmr_res_num, nmr_symbol, probe in nmr_residues:
        struct_res_num = nmr_res_num + offset
        
        # Try to find matching structure residue
        found = False
        for ch in target_chains:
            struct_key = (ch, struct_res_num)
            if struct_key in struct_lookup:
                sr = struct_lookup[struct_key]
                # A key present in the metric map means the metric *was* fitted
                # for this residue; a null value then means the fit produced
                # nothing, which is different from "metric never computed".
                has_metric = bool(metric_values) and nmr_key in metric_values
                value, error, scope = (
                    metric_values[nmr_key] if has_metric else (None, None, "per_residue")
                )
                has_data = value is not None
                status = "ok" if has_data else ("failed" if has_metric else "no_data")
                
                # Check type match (sequence numbering accounted for)
                nmr_type = sequence_residue_type(
                    project_sequence, nmr_res_num, sequence_offset, nmr_symbol
                )
                type_match = bool(nmr_type and nmr_type.upper() == sr.res_name_1letter.upper())
                if type_match:
                    type_matches += 1
                
                mapped.append(MappedResidue(
                    nmr_key=nmr_key,
                    nmr_res_num=nmr_res_num,
                    nmr_symbol=nmr_symbol,
                    chain=ch,
                    struct_res_num=residue_number(sr, numbering) or sr.auth_seq_id,
                    struct_ins_code=sr.pdb_ins_code,
                    struct_res_name=sr.res_name,
                    nmr_res_name=nmr_type,
                    value=value,
                    error=error,
                    has_data=has_data,
                    status=status,
                    type_match=type_match,
                    scope=scope,
                    probe=probe,
                    struct_auth_res_num=sr.auth_seq_id,
                    struct_label_res_num=sr.label_seq_id,
                ))
                matched += 1
                matched_struct_keys.add(struct_key)
                found = True
                break
        
        if not found:
            unmatched_nmr.append(nmr_key)
            # Still add to mapped for display: the table and chart show where the
            # residue *would* have landed, flagged as missing from the structure.
            value, error, scope = (None, None, "per_residue")
            if metric_values and nmr_key in metric_values:
                value, error, scope = metric_values[nmr_key]
            
            mapped.append(MappedResidue(
                nmr_key=nmr_key,
                nmr_res_num=nmr_res_num,
                nmr_symbol=nmr_symbol,
                chain=target_chains[0],
                struct_res_num=struct_res_num,
                struct_ins_code="",
                struct_res_name="UNK",
                nmr_res_name=sequence_residue_type(
                    project_sequence, nmr_res_num, sequence_offset, nmr_symbol
                ),
                value=value,
                error=error,
                has_data=False,
                status="missing",
                type_match=False,
                scope=scope,
                probe=probe,
            ))
    
    # Find unmatched structure residues
    all_struct_keys = set()
    for ch in target_chains:
        for sr in structure_chains[ch]:
            all_struct_keys.add((ch, sr.auth_seq_id))
    
    unmatched_struct = [
        seq_id for (ch, seq_id) in all_struct_keys
        if (ch, seq_id) not in matched_struct_keys
    ]
    
    report = MatchReport(
        total_nmr=len(nmr_residues),
        total_struct=len(all_struct_keys),
        matched=matched,
        type_matches=type_matches,
        offset_used=offset,
        chain=chain,
        all_chains=all_chains,
        unmatched_nmr=unmatched_nmr,
        unmatched_struct=sorted(unmatched_struct),
        numbering=numbering,
        numbering_fallback=numbering_fallback,
    )
    
    return mapped, report


def _offset_search_range(
    nmr_numbers: List[int],
    struct_numbers: List[int],
    span: int = 50,
    limit: int = 5000,
) -> Tuple[int, int]:
    """Offsets that could possibly align the two numbering schemes.

    A fixed +/-100 window fails outright on structures numbered in the
    thousands (1001..1200 against an assignment starting at 14 needs ~987), so
    the window is derived from the actual numbers with a margin either side.
    """
    if not nmr_numbers or not struct_numbers:
        return (-200, 200)
    low = min(struct_numbers) - max(nmr_numbers) - span
    high = max(struct_numbers) - min(nmr_numbers) + span
    return (max(low, -limit), min(high, limit))


def auto_detect_offset(
    nmr_residues: List[Tuple[str, int, Optional[str], str]],
    structure_chains: Dict[str, List[StructureResidue]],
    chain: str,
    project_sequence: str,
    search_range: Optional[Tuple[int, int]] = None,
    numbering: str = "auth",
    sequence_offset: int = 0,
) -> Tuple[int, MatchReport]:
    """Auto-detect the best residue number offset.

    Scoring, in order: residue-type matches (when a project sequence exists),
    then the number of NMR residues that land on an existing structure residue,
    then proximity to the offset that aligns the first residues, then |offset|.

    Ranking by type matches alone is not enough: a wrong offset can still match
    a handful of types by chance, and when the structure sequence differs from
    the construct the true offset often has the most *mapped* residues.

    The search runs in ``numbering`` (D5): the offset it returns is meant to be
    applied to the same numbering scheme.
    """
    nmr_numbers = [r[1] for r in nmr_residues]
    struct_numbers = [
        number
        for residues in structure_chains.values()
        for residue in residues
        if (number := residue_number(residue, numbering)) is not None
    ]

    if search_range is None:
        search_range = _offset_search_range(nmr_numbers, struct_numbers)

    # Offset that aligns the first NMR residue with the first structure
    # residue, used as the tie-break so a shift that only happens to land on
    # existing numbers does not win.
    start_aligned_offset = 0
    if nmr_numbers and struct_numbers:
        start_aligned_offset = min(struct_numbers) - min(nmr_numbers)

    best_offset = 0
    best_score: Tuple[int, int, int, int] = (-1, -1, -10**9, -10**9)
    best_report = None

    for offset in range(search_range[0], search_range[1] + 1):
        _, report = map_nmr_to_structure(
            nmr_residues, structure_chains, chain, offset,
            all_chains=False, project_sequence=project_sequence or "",
            numbering=numbering, sequence_offset=sequence_offset,
        )
        score = (
            report.type_matches if project_sequence else 0,
            report.matched,
            -abs(offset - start_aligned_offset),
            -abs(offset),
        )
        if score > best_score:
            best_score = score
            best_offset = offset
            best_report = report

    return best_offset, best_report or MatchReport(
        total_nmr=0, total_struct=0, matched=0, type_matches=0,
        offset_used=best_offset, chain=chain, all_chains=False,
        unmatched_nmr=[], unmatched_struct=[], numbering=numbering,
    )