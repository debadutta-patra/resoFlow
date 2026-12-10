"""Structure file with the metric written into the B-factor column.

The point is portability: the coloured structure opens in any viewer, without a
script. ``B`` carries the value (signed when the metric is signed) and ``Q``
carries the data flag, so a program can colour by B and still tell a residue
with no value from one whose value happens to be zero.
"""

from __future__ import annotations

import io
from pathlib import Path
from typing import Dict, Optional

from .base import ScriptExporter
from .model import ResolvedExport, ResolvedResidue


def _residue_lookup(resolved: ResolvedExport) -> Dict[tuple, ResolvedResidue]:
    """Key by (chain, auth number, insertion code) — the structure's own ids."""
    lookup: Dict[tuple, ResolvedResidue] = {}
    for residue in resolved.residues:
        if residue.status == "missing" or residue.auth_res_num is None:
            continue
        lookup[(residue.chain, residue.auth_res_num, residue.ins_code or "")] = residue
    return lookup


def _apply_values(structure, resolved: ResolvedExport) -> int:
    """Write B/Q for every matched residue. Returns the number of atoms touched."""
    lookup = _residue_lookup(resolved)
    touched = 0

    for model in structure:
        for chain in model:
            for residue in chain:
                if residue.id[0] != " ":
                    continue  # hetero/water
                ins_code = residue.id[2].strip() if residue.id[2] != " " else ""
                match = lookup.get((chain.id, residue.id[1], ins_code))
                if match is None:
                    continue

                if match.has_data and match.value is not None:
                    bfactor = float(match.value)
                    occupancy = 1.0
                else:
                    bfactor = 0.0
                    occupancy = 0.0

                for atom in residue:
                    atom.set_bfactor(bfactor)
                    atom.set_occupancy(occupancy)
                    touched += 1
        break  # first model only, as the viewer does

    return touched


def _provenance_lines(resolved: ResolvedExport, comment: str) -> list[str]:
    return [f"{comment} {line}" for line in resolved.provenance.splitlines()]


class BfactorExporter(ScriptExporter):
    key = "bfactor"
    label = "B-factor structure"

    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        if not resolved.structure_path:
            raise ValueError("No structure file to write")

        path = Path(resolved.structure_path)
        suffix = path.suffix.lower()
        is_cif = suffix in (".cif", ".mmcif")

        # BioPython exposes these as modules with the same name as the class.
        if is_cif:
            from Bio.PDB.MMCIFParser import MMCIFParser

            parser = MMCIFParser(QUIET=True)
        else:
            from Bio.PDB.PDBParser import PDBParser

            parser = PDBParser(QUIET=True)
        structure = parser.get_structure("structure", str(path))

        _apply_values(structure, resolved)

        buffer = io.StringIO()
        if is_cif:
            from Bio.PDB.mmcifio import MMCIFIO

            writer = MMCIFIO()
            writer.set_structure(structure)
            writer.save(buffer)
            # A comment block before the data block is valid mmCIF.
            body = buffer.getvalue()
            header = "\n".join(_provenance_lines(resolved, "#"))
            content = f"{header}\n{body}"
            filename = f"{resolved.metric_key}_bfactor.cif"
        else:
            from Bio.PDB.PDBIO import PDBIO

            writer = PDBIO()
            writer.set_structure(structure)
            writer.save(buffer)
            body = buffer.getvalue()
            # PDB: insert REMARKs before the first coordinate record so the
            # header ordering stays legal.
            remarks = "\n".join(_provenance_lines(resolved, "REMARK 999")) + "\n"
            lines = body.splitlines(keepends=True)
            index = next(
                (i for i, line in enumerate(lines) if line.startswith(("ATOM", "HETATM"))),
                len(lines),
            )
            content = "".join(lines[:index]) + remarks + "".join(lines[index:])
            filename = f"{resolved.metric_key}_bfactor.pdb"

        return {filename: content.encode("utf-8")}


def bfactor_filename(resolved: ResolvedExport) -> Optional[str]:
    """The name the exporter will use, for content-type selection."""
    if not resolved.structure_path:
        return None
    suffix = Path(resolved.structure_path).suffix.lower()
    return f"{resolved.metric_key}_bfactor{'.cif' if suffix in ('.cif', '.mmcif') else '.pdb'}"
