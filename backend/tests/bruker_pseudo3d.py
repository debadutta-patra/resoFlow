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


"""A small made-up Bruker pseudo-3D experiment, written from scratch (no recorded data)."""

from __future__ import annotations

from pathlib import Path

import numpy as np

POINTS, ROW = 256, 512  # complex points; numbers per stored row (256 int32 = 1024 bytes)
INCREMENTS = 16  # complex, in the 15N dimension


def _parameters(title: str, **values: object) -> str:
    lines = [f"##TITLE= {title}", "##JCAMPDX= 5.0", "##DATATYPE= Parameter Values"]
    lines += [f"##${key}= {value}" for key, value in values.items()]
    return "\n".join([*lines, "##END=", ""])


def write_pseudo3d(
    folder: Path,
    planes: int = 4,
    lists: dict[str, str] | None = None,
    states_tppi: bool = False,
    mirrored: bool = False,
    **acqus: object,
) -> Path:
    """One peak whose height falls from plane to plane. The series is the inner loop."""
    folder.mkdir(parents=True, exist_ok=True)
    direct = {
        "AQ_mod": 3, "AQSEQ": 0, "BF1": 600.26, "BF3": 60.8238, "BYTORDA": 0, "DECIM": 1,
        "DSPFVS": 0, "DTYPA": 0, "GRPDLY": 0, "NC": 0, "NUC1": "<1H>", "NUC3": "<15N>",
        "O1": 2821.222, "O3": 7178.21, "PARMODE": 2, "PULPROG": "<synthetic>",
        "SFO1": 600.262821222, "SFO3": 60.83097821, "SW_h": 8000.0, "TD": ROW, "TE": 298.15,
    }  # fmt: skip
    (folder / "acqus").write_text(_parameters("acqus", **{**direct, **acqus}))
    nitrogen = {
        "BF1": 60.8238, "NUC1": "<15N>", "O1": 7178.21, "SFO1": 60.83097821, "SW_h": 1800.0,
    }  # fmt: skip
    (folder / "acqu2s").write_text(_parameters("acqu2s", FnMODE=1, TD=planes, **nitrogen))
    mode = 5 if states_tppi else 4
    (folder / "acqu3s").write_text(
        _parameters("acqu3s", FnMODE=mode, TD=2 * INCREMENTS, **nitrogen)
    )
    for name, text in (lists or {}).items():
        (folder / name).write_text(text)

    processed = folder / "pdata" / "1"
    processed.mkdir(parents=True, exist_ok=True)
    (processed / "proc3s").write_text(
        _parameters("proc3s", REVERSE="yes" if mirrored else "no")
    )

    t2 = np.arange(POINTS) / 8000.0
    direct_fid = np.exp((2j * np.pi * 900.0 - 60.0) * t2)
    rng = np.random.default_rng(1)
    rows = []
    offset = -300.0 if mirrored else 300.0
    for increment in range(INCREMENTS):
        t1 = increment / 1800.0
        sign = -1 if states_tppi and increment % 2 else 1
        for part in (np.cos, np.sin):
            for plane in range(planes):
                height = sign * 1e6 * part(2 * np.pi * offset * t1) * np.exp(-30 * t1 - 0.4 * plane)
                noise = rng.normal(0, 2e3, (2, POINTS))
                fid = height * direct_fid + noise[0] + 1j * noise[1]
                rows.append(np.stack([fid.real, fid.imag], axis=1).ravel())
    np.asarray(rows).round().astype("<i4").tofile(folder / "ser")
    return folder
