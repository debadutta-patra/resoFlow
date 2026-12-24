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

"""The list that says what each plane of the series is.

resoFlow matches lists to planes by position, and several parsers read them later. A list is
therefore rewritten as plain numbers: seconds for delays, ppm for offsets, counts otherwise.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import List, Optional

LIST_NAME = re.compile(r"^(?:(?P<vd>vdlist)|(?P<vc>vclist)|(?P<vp>vplist)|(?P<fq>fq[1-8]list))$")

# The spectrum column each kind of list belongs to.
SPECTRUM_FIELD = {"vdlist": "vdlist_path", "vclist": "vclist_path", "fqlist": "f3list_path"}

_SECONDS = {"": 1.0, "s": 1.0, "m": 1e-3, "u": 1e-6, "n": 1e-9}
_VALUE = re.compile(r"^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z]*)$")


@dataclass(frozen=True)
class SeriesList:
    file: str
    kind: str  # vdlist, vclist, vplist, fqlist
    values: List[float]
    problem: Optional[str] = None  # why it cannot be used

    @property
    def text(self) -> str:
        return "".join(f"{value:.10g}\n" for value in self.values)


@dataclass(frozen=True)
class Pairing:
    """How a list lines up with the planes."""

    file: str
    kind: str
    planes: int
    values: int
    reference_planes: int
    usable: bool
    needs_confirmation: bool
    message: str


def list_kind(name: str) -> Optional[str]:
    match = LIST_NAME.match(name)
    if match is None:
        return None
    return "fqlist" if match["fq"] else name


def parse_list(name: str, text: str) -> SeriesList:
    kind = list_kind(name)
    if kind is None:
        raise ValueError(f"{name} is not a list file")
    lines = [line.strip() for line in text.splitlines()]
    lines = [line for line in lines if line and not line.startswith(("#", ";"))]
    if kind == "fqlist":
        return _parse_offsets(name, lines)

    values: List[float] = []
    for line in lines:
        match = _VALUE.match(line)
        unit = match[2].lower() if match else ""
        # "10ms" and "10m" both mean milliseconds.
        unit = unit[:-1] if len(unit) == 2 and unit.endswith("s") else unit
        allowed = _SECONDS if kind == "vdlist" else {"": 1.0}
        if match is None or unit not in allowed or not math.isfinite(float(match[1])):
            return SeriesList(name, kind, [], f"{name} has an entry that is not a number: {line[:40]!r}.")
        values.append(float(match[1]) * allowed[unit])
    return _checked(name, kind, values)


def _parse_offsets(name: str, lines: List[str]) -> SeriesList:
    """Bruker frequency lists start with their unit; only absolute ppm needs no more input."""
    values: List[float] = []
    header = ""
    for i, line in enumerate(lines):
        try:
            value = float(line)
        except ValueError:
            if i == 0:
                header = " ".join(line.lower().split())
                continue
            return SeriesList(name, "fqlist", [], f"{name} has an entry that is not a number: {line[:40]!r}.")
        if not math.isfinite(value):
            return SeriesList(name, "fqlist", [], f"{name} has an entry that is not a number: {line[:40]!r}.")
        values.append(value)
    if header != "bf ppm":
        unit = f"its first line is {header[:40]!r}" if header else "it does not name its unit"
        return SeriesList(
            name,
            "fqlist",
            values,
            f"{name} must hold absolute offsets in ppm (first line 'bf ppm'), but {unit}. "
            "Add the spectrum without a list and choose a converted list there.",
        )
    return _checked(name, "fqlist", values)


def _checked(name: str, kind: str, values: List[float]) -> SeriesList:
    return SeriesList(name, kind, values, None if values else f"{name} is empty.")


def pair_with_planes(series: SeriesList, planes: int) -> Pairing:
    """Compare a list with the number of planes.

    For offsets, planes without one are taken as reference planes at the start of the series,
    which is what the CEST data builder assumes too. A list longer than the series is cut.
    """
    count = len(series.values)
    references = 0
    usable = series.problem is None
    confirm = False
    if series.problem:
        message = series.problem
    elif series.kind not in SPECTRUM_FIELD:
        usable, message = False, f"resoFlow does not use {series.file} for any experiment type."
    elif count == planes:
        message = f"Each of the {planes} planes has one entry."
    elif count > planes:
        confirm = True
        message = (
            f"{series.file} has {count} entries for {planes} planes. "
            f"Only the first {planes} would be used."
        )
    elif series.kind == "fqlist":
        confirm = True
        references = planes - count
        first = "plane is" if references == 1 else f"{references} planes are"
        message = (
            f"{planes} planes and {count} offsets: the first {first} taken as reference "
            "without saturation."
        )
    else:
        usable = False
        message = f"{series.file} has only {count} entries for {planes} planes."
    return Pairing(series.file, series.kind, planes, count, references, usable, confirm, message)
