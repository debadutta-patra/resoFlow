"""Relaxation: plane and residue exclusions, and the automatic contour level."""

from __future__ import annotations

import numpy as np
import pytest

from app.services.fitting.relaxation_tasks import apply_plane_exclusions
from app.services.fitting.residue_exclusion import (
    filter_excluded_peaks,
    is_residue_excluded,
    normalize_excluded_residues,
)
from app.services.spectrum.plotting import AUTO_BASE_LEVEL_SIGMA, auto_base_level


class TestResidueExclusion:
    def test_empty_list_excludes_nothing(self):
        assert not is_residue_excluded([], res_num=23, assignment="23N-H")

    def test_number_matches_assignment_with_nucleus_suffix(self):
        assert is_residue_excluded(["23"], res_num=23, assignment="23N-H")

    def test_name_matches_its_residue(self):
        assert is_residue_excluded(["G23"], res_name="G23", assignment="G23N-H")

    def test_same_number_different_name_does_not_match(self):
        assert not is_residue_excluded(["G23"], res_name="A23", assignment="A23N-H")

    def test_string_input_is_accepted(self):
        assert is_residue_excluded("10", res_num=10)

    def test_normalize_trims_dedupes_and_uppercases(self):
        assert normalize_excluded_residues([" 10n", "10N", "", None, " G23 "]) == ["10N", "G23"]


class TestPlaneExclusions:
    TIMES = np.array([0.0, 0.04, 0.08, 0.16])
    INTS = np.array([1.0, 0.7, 0.5, 0.25])

    def test_no_exclusions_keeps_every_points(self):
        times, ints, errs, skipped = apply_plane_exclusions(self.TIMES, self.INTS)
        assert skipped == []
        np.testing.assert_allclose(times, self.TIMES)
        np.testing.assert_allclose(ints, self.INTS)
        assert errs is None

    def test_exclusion_drops_time_and_intensity_together(self):
        times, ints, _, skipped = apply_plane_exclusions(self.TIMES, self.INTS, excluded=[1, 3])
        assert skipped == [1, 3]
        np.testing.assert_allclose(times, [0.0, 0.08])
        np.testing.assert_allclose(ints, [1.0, 0.5])

    def test_errors_follow_the_same_mask(self):
        errs = np.array([0.01, 0.02, 0.03, 0.04])
        _, _, kept, _ = apply_plane_exclusions(self.TIMES, self.INTS, errs, excluded=[0])
        np.testing.assert_allclose(kept, [0.02, 0.03, 0.04])

    def test_out_of_range_indices_are_ignored(self):
        _, ints, _, skipped = apply_plane_exclusions(self.TIMES, self.INTS, excluded=[9, -1])
        assert skipped == []
        assert len(ints) == 4

    def test_excluding_every_plane_yields_empty(self):
        times, ints, _, skipped = apply_plane_exclusions(self.TIMES, self.INTS, excluded=[0, 1, 2, 3])
        assert skipped == [0, 1, 2, 3]
        assert len(times) == 0 and len(ints) == 0


class TestAutoBaseLevel:
    def test_auto_level_is_eight_sigma(self):
        assert AUTO_BASE_LEVEL_SIGMA == 8.0

    def test_auto_base_level_scales_the_noise(self):
        assert auto_base_level(2.5e-4) == pytest.approx(2.0e-3)


class TestPeakFiltering:
    PEAKS = [
        {"RES_NUM": 23, "RES_NAME": "ILE", "ASS": "23ILE"},
        {"RES_NUM": 40, "RES_NAME": "ASN", "ASS": "40ASN"},
        {"RES_NUM": 23, "ASS": "23ILE"},
        {"res_num": 41, "assignment": "G41N"},
    ]

    def test_no_exclusions_keeps_every_peak(self):
        kept, dropped = filter_excluded_peaks(self.PEAKS, [])
        assert kept == self.PEAKS and dropped == []

    def test_number_excludes_every_peak_of_that_residue(self):
        kept, dropped = filter_excluded_peaks(self.PEAKS, ["23"])
        assert {p.get("RES_NUM", p.get("res_num")) for p in kept} == {40, 41}
        assert len(dropped) == 2

    def test_bare_name_matches_the_residue_name(self):
        kept, dropped = filter_excluded_peaks(self.PEAKS, ["ASN"])
        assert [p.get("RES_NUM") for p in dropped] == [40]
        assert len(kept) == 3

    def test_lowercase_keys_are_understood(self):
        _, dropped = filter_excluded_peaks(self.PEAKS, ["G41"])
        assert dropped and dropped[0]["res_num"] == 41
