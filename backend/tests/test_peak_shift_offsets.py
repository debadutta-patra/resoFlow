"""Referencing offsets are added to peaklist positions in ppm, once."""

from __future__ import annotations

import pandas as pd

from app.services.fitting.service import _apply_shift_offsets


def _df():
    return pd.DataFrame({"X_PPM": [8.5, 9.0], "Y_PPM": [120.0, 121.5], "ASS": ["G23N", "A24N"]})


def test_offset_is_added_to_both_axes():
    out = _apply_shift_offsets(_df(), 0.12, -0.35)
    assert list(out["X_PPM"]) == [8.62, 9.12]
    assert list(out["Y_PPM"]) == [119.65, 121.15]
    assert list(out["ASS"]) == ["G23N", "A24N"]


def test_zero_offset_returns_the_same_values():
    out = _apply_shift_offsets(_df(), 0.0, 0.0)
    assert list(out["X_PPM"]) == [8.5, 9.0]


def test_missing_axis_column_is_ignored():
    df = pd.DataFrame({"X_PPM": [8.5]})
    out = _apply_shift_offsets(df, 0.1, 0.2)
    assert list(out["X_PPM"]) == [8.6]


def test_offset_applies_in_place_on_the_dataframe_used_for_fitting():
    df = _df()
    _apply_shift_offsets(df, 0.1, 0.0)
    assert df["X_PPM"].iloc[0] == 8.6


class TestCcpnAssignmentParsing:
    def test_dotted_ccpn_tokens_parse(self):
        from app.services.fitting.io import _parse_assignment
        assert _parse_assignment("A.3.LYS.H_A.3.LYS.N", "csv") == (3, "LYS", "3LYS")
        assert _parse_assignment("A.40.ASN.H", "csv") == (40, "ASN", "40ASN")

    def test_spin_system_label_is_not_a_residue(self):
        from app.services.fitting.io import _parse_assignment
        assert _parse_assignment("138.83.E.H_138.83.E.N", "csv") == (None, "", "138.83.E.H_138.83.E.N")

    def test_other_formats_unchanged(self):
        from app.services.fitting.io import _parse_assignment
        assert _parse_assignment("23ILE", "pipe") == (23, "ILE", "23ILE")
        assert _parse_assignment("G4N-H", "sparky") == (4, "GLY", "4GLY")
        # a2/a3 treat the second dotted token as the residue number
        assert _parse_assignment("138.83.E.H", "a3") == (83, "GLU", "83GLU")


def test_negative_offset_shifts_down():
    out = _apply_shift_offsets(_df(), -0.15, -0.2)
    assert list(out["X_PPM"]) == [8.35, 8.85]
    assert list(out["Y_PPM"]) == [119.8, 121.3]
