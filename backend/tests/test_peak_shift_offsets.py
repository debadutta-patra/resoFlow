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
