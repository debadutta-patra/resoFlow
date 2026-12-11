# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Match a residue against the user's exclusion list.

Residues are compared by meaning, not by text: ``23``, ``23N`` and ``G23N``
all name residue 23, the way the SpinSystemKey rule in CLAUDE.md requires.
The frontend mirrors this in ``lib/residueExclusion.ts``; keep the two in step.
"""

from __future__ import annotations

import re

_DIGITS = re.compile(r"\d+")
_LETTERS = re.compile(r"[A-Za-z]+")


def _digits(value: str) -> str:
    match = _DIGITS.search(value)
    return match.group(0) if match else ""


def _letters(value: str) -> str:
    return "".join(_LETTERS.findall(value)).upper()


def normalize_excluded_residues(values) -> list[str]:
    """Trim, upper-case and drop empties from a user-supplied exclusion list."""
    if not values:
        return []
    if isinstance(values, str):
        values = [values]
    out: list[str] = []
    for value in values:
        if value is None:
            continue
        token = str(value).strip().upper()
        if token and token not in out:
            out.append(token)
    return out


def is_residue_excluded(
    excluded_residues,
    *,
    res_num=None,
    res_name=None,
    assignment=None,
) -> bool:
    """Whether this residue is in the exclusion list.

    A token with only digits matches that residue number. A token with letters
    matches a residue name, or a number whose letters agree, so ``G23`` does
    not exclude ``A23``.
    """
    excluded = normalize_excluded_residues(excluded_residues)
    if not excluded:
        return False

    candidates = [
        str(value).strip().upper()
        for value in (res_num, res_name, assignment)
        if value not in (None, "")
    ]
    if not candidates:
        return False

    for token in excluded:
        if token in candidates:
            return True

        token_digits = _digits(token)
        if not token_digits:
            continue
        token_letters = _letters(token)

        for candidate in candidates:
            if _digits(candidate) != token_digits:
                continue
            candidate_letters = _letters(candidate)
            if not token_letters or not candidate_letters or token_letters == candidate_letters:
                return True

    return False
