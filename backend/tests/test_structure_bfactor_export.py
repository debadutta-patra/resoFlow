"""B-factor structure export: the values must land on the right atoms."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.services.structure.exporters.bfactor import BfactorExporter
from app.services.structure.exporters.colors import resolve_color_range
from app.services.structure.exporters.model import ResolvedExport, ResolvedResidue
from app.services.structure.exporters.palettes import get_palette
from app.services.structure.view_spec import ViewSpec

MINI_CIF = """data_mini
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . CYS A 1 1 ? 0.000 0.000 0.000 1.00 20.00 14 A 1
ATOM 2 C CA . CYS A 1 1 ? 1.500 0.000 0.000 1.00 20.00 14 A 1
ATOM 3 N N . THR A 1 2 ? 3.000 0.000 0.000 1.00 20.00 23 A 1
ATOM 4 C CA . THR A 1 2 ? 4.500 0.000 0.000 1.00 20.00 23 A 1
ATOM 5 N N . SER A 1 3 ? 6.000 0.000 0.000 1.00 20.00 30 A 1
ATOM 6 C CA . SER A 1 3 ? 7.500 0.000 0.000 1.00 20.00 30 A 1
#
"""

MINI_PDB = """ATOM      1  N   CYS A  14       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  CYS A  14       1.500   0.000   0.000  1.00 20.00           C
ATOM      3  N   THR A  23       3.000   0.000   0.000  1.00 20.00           N
ATOM      4  CA  THR A  23       4.500   0.000   0.000  1.00 20.00           C
END
"""


def _residues():
    return [
        ResolvedResidue("14N", 14, "C", "CYS", "A", 14, 14, None, "", "CYS", 6.523, 0.041, "ok", "N", "per_residue"),
        ResolvedResidue("23N", 23, "T", "THR", "A", 23, 23, None, "", "THR", -4.232, 0.037, "ok", "N", "per_residue"),
        ResolvedResidue("30N", 30, "S", "SER", "A", 30, 30, None, "", "SER", None, None, "failed", "N", "per_residue"),
        ResolvedResidue("40N", 40, "S", "SER", "A", 40, 140, None, "", "UNK", None, None, "missing", "N", "per_residue"),
    ]


def _export(path: Path) -> ResolvedExport:
    return ResolvedExport(
        spec=ViewSpec(),
        analysis_name="CEST",
        analysis_uuid="abcdef12-0000",
        step="STEP2",
        metric_key="dw_ab",
        metric_label="dw_AB",
        metric_unit="ppm",
        structure_filename="structures/mini.cif",
        structure_path=str(path),
        residues=_residues(),
        color_range=resolve_color_range([6.523, -4.232], "signed"),
        palette=get_palette("viridis"),
        reverse=False,
        numbering="auth",
    )


def _parse_bfactors(content: str) -> dict:
    """(resnum, atom) -> (bfactor, occupancy) from a written mmCIF."""
    from Bio.PDB.MMCIF2Dict import MMCIF2Dict

    import tempfile

    with tempfile.NamedTemporaryFile("w", suffix=".cif", delete=False) as handle:
        handle.write(content)
        name = handle.name
    data = MMCIF2Dict(name)
    seq = data["_atom_site.auth_seq_id"]
    atom = data["_atom_site.label_atom_id"]
    b = data["_atom_site.B_iso_or_equiv"]
    q = data["_atom_site.occupancy"]
    return {
        (seq[i], atom[i]): (float(b[i]), float(q[i])) for i in range(len(seq))
    }


def test_mmcif_export_writes_values_and_the_data_flag(tmp_path):
    path = tmp_path / "mini.cif"
    path.write_text(MINI_CIF)

    files = BfactorExporter().build(_export(path))
    assert list(files) == ["dw_ab_bfactor.cif"]
    content = files["dw_ab_bfactor.cif"].decode()

    # Provenance travels with the file.
    assert "# Analysis: CEST" in content

    values = _parse_bfactors(content)
    assert values[("14", "CA")] == pytest.approx((6.523, 1.0))
    # A signed value keeps its sign in B.
    assert values[("23", "CA")] == pytest.approx((-4.232, 1.0))
    # Fitted but no value: zero B and Q=0, so it is not mistaken for data.
    assert values[("30", "CA")] == pytest.approx((0.0, 0.0))


def test_pdb_export_inserts_remarks_and_values(tmp_path):
    path = tmp_path / "mini.pdb"
    path.write_text(MINI_PDB)

    files = BfactorExporter().build(_export(path))
    assert list(files) == ["dw_ab_bfactor.pdb"]
    content = files["dw_ab_bfactor.pdb"].decode()

    assert "REMARK 999 Analysis: CEST" in content
    # REMARKs must come before the coordinates.
    assert content.index("REMARK 999") < content.index("ATOM")

    from Bio.PDB.PDBParser import PDBParser

    # Write what the exporter produced, then read it back with BioPython.
    (tmp_path / "out.pdb").write_text(content)
    structure = PDBParser(QUIET=True).get_structure("s", str(tmp_path / "out.pdb"))
    residues = {residue.id[1]: residue for residue in structure[0]["A"]}
    # PDB stores the B-factor with two decimals, so the value is rounded here;
    # mmCIF keeps full precision.
    assert residues[14]["CA"].get_bfactor() == pytest.approx(6.52, abs=0.01)
    assert residues[23]["CA"].get_bfactor() == pytest.approx(-4.23, abs=0.01)
    assert residues[14]["CA"].get_occupancy() == pytest.approx(1.0)


def test_unmatched_residues_keep_their_original_bfactors(tmp_path):
    path = tmp_path / "mini.cif"
    path.write_text(MINI_CIF)
    # Drop residue 30 from the mapping: nothing should touch it.
    export = _export(path)
    export.residues = [r for r in export.residues if r.struct_res_num != 30]

    values = _parse_bfactors(BfactorExporter().build(export)["dw_ab_bfactor.cif"].decode())

    assert values[("30", "CA")][0] == pytest.approx(20.0)
