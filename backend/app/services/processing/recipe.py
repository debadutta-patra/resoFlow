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

"""What a user may set for a run, and the parameters spex gets from it.

The field names are spex's, so its form can be sent as it is. Fields that resoFlow does not
support are refused rather than dropped, and resoFlow always sets the file names itself.
spex validates the values; the patterns here only keep anything but plain text out.
"""

from __future__ import annotations

from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

RECIPE_VERSION = 1

FID_TEMPLATE = "./fid/test%03d.fid"
FT_TEMPLATE = "ft/test%03d.ft2"

# Two increments make one complex point.
PAIRED_MODES = ("Complex", "States", "States-TPPI", "Echo-AntiEcho", "Rance-Kay")

Word = Annotated[str, Field(max_length=32, pattern=r"^[A-Za-z0-9+\-.% ]*$")]
Label = Annotated[str, Field(min_length=1, max_length=16, pattern=r"^[A-Za-z0-9_+\-]+$")]
Finite = Annotated[float, Field(allow_inf_nan=False)]


class _Form(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Carriers(_Form):
    """Where the carrier positions come from.

    ``h2o``: from the water signal at the sample temperature; without a temperature here, the
    one recorded with the data. ``o1``: from ``O1/BF1``.
    """

    calibration: Literal["h2o", "o1"] = "h2o"
    temperature: Optional[Annotated[float, Field(gt=200, lt=400)]] = None


# --- conversion -------------------------------------------------------------------------


class ConversionAxis(_Form):
    n: int = Field(gt=0, le=2**24)
    t: int = Field(gt=0, le=2**24)
    mode: Word
    swHz: Finite
    obsMhz: Finite
    carPpm: Finite
    label: Label


class DigitalFilter(_Form):
    decim: Word
    dspfvs: Word
    grpdly: Word


class BrukerOptions(_Form):
    vendor: Literal["bruker"] = "bruker"
    bigEndian: bool
    digitalFilter: Optional[DigitalFilter] = None
    float64: bool = False
    dmx: bool = False


class ConversionForm(_Form):
    """spex's ``ConversionSpec`` for uniformly sampled Bruker data with a series axis."""

    vendor: Literal["bruker"] = "bruker"
    dims: List[ConversionAxis] = Field(min_length=3, max_length=3)
    aq2d: Word
    options: BrukerOptions
    nus: None = None
    scale: Optional[Finite] = None
    temperature: Optional[Finite] = None
    # Sent along by spex's form and not used: resoFlow sets the first three itself.
    input: Any = Field(default=None, exclude=True)
    output: Any = Field(default=None, exclude=True)
    tauList: Any = Field(default=None, exclude=True)
    notes: Any = Field(default=None, exclude=True)
    choices: Any = Field(default=None, exclude=True)

    @model_validator(mode="after")
    def _one_series_axis(self) -> "ConversionForm":
        if sum(axis.mode == "Real" for axis in self.dims[1:]) != 1:
            raise ValueError(
                "One of the Y and Z axes must be the series (mode Real), and only one."
            )
        return self

    @model_validator(mode="after")
    def _increments_in_pairs(self) -> "ConversionForm":
        # NMRPipe waits forever for the second half of an echo/anti-echo pair.
        if any(axis.mode in PAIRED_MODES and axis.n % 2 for axis in self.dims[1:]):
            raise ValueError(
                "The indirect axis needs an even number of recorded points: two make one "
                "complex point."
            )
        return self

    @property
    def planes(self) -> int:
        return next(axis.n for axis in self.dims[1:] if axis.mode == "Real")

    @property
    def ser_bytes(self) -> int:
        """The size of ``ser`` that these values describe."""
        x, y, z = (axis.n for axis in self.dims)
        return x * y * z * (8 if self.options.float64 else 4)

    def to_spex(self) -> Dict[str, Any]:
        """The parameters for the script.

        The planes are numbered 1…N: spex sorts them by delay, but resoFlow matches lists to
        planes in recorded order.
        """
        return {
            **self.model_dump(),
            "input": "./ser",
            "output": FID_TEMPLATE,
            "tauList": [float(i) for i in range(1, self.planes + 1)],
            "notes": [],
        }


# --- processing -------------------------------------------------------------------------


class Apodization(_Form):
    window: Word
    q1: Word
    q2: Word
    q3: Word
    elb: Word
    glb: Word
    goff: Word
    c: Optional[Word] = None


class ZeroFill(_Form):
    mode: Word
    count: int = Field(ge=0, le=2**20)
    auto: bool


class FourierTransform(_Form):
    neg: bool = False
    alt: bool = False
    auto: bool = False


class Region(_Form):
    x1: Word
    xn: Word
    sw: bool


class Baseline(_Form):
    ord: Optional[int] = Field(default=None, ge=0, le=20)


class LinearPrediction(_Form):
    mode: Optional[Word] = None
    pred: Optional[int] = Field(default=None, ge=0, le=2**20)
    ord: Optional[int] = Field(default=None, ge=0, le=2**16)


class ProcessingAxis(_Form):
    sol: Word
    lp: Optional[LinearPrediction] = None
    apod: Apodization
    zf: ZeroFill
    ft: FourierTransform
    p0: Word
    p1: Word
    ext: Optional[Region] = None
    baseline: Optional[Baseline] = None

    @property
    def is_auto_phased(self) -> bool:
        return self.p0.strip().lower() == "auto"


class AutoPhase(_Form):
    """Options of NMRPipe's ``basicAutoPhase.com``; one that is not set keeps its default."""

    ord: int = Field(default=0, ge=-1, le=20)
    mode: Optional[Word] = None
    x1: Optional[Word] = None
    xn: Optional[Word] = None
    y1: Optional[Word] = None
    yn: Optional[Word] = None
    bdx: Optional[Word] = None
    xElb: Optional[Word] = None
    xGlb: Optional[Word] = None
    yElb: Optional[Word] = None
    yGlb: Optional[Word] = None
    window: Optional[Word] = None
    bx1: Optional[Word] = None
    bxn: Optional[Word] = None
    sx1: Optional[Word] = None
    sxn: Optional[Word] = None
    p0First: Optional[Word] = None
    p0Last: Optional[Word] = None
    p0Step: Optional[Word] = None
    # For other shapes of data.
    xz: Literal[False] = False
    plane: None = None
    aPlane: None = None


class ProcessingForm(_Form):
    """spex's ``ProcParams`` for a pseudo-3D: two axes, one file per plane.

    With ``Auto`` as P0 of X, NMRPipe looks for the phase when the script runs.
    """

    x: ProcessingAxis
    y: ProcessingAxis
    pseudo3d: Literal[True] = True
    exchangeYz: Literal[False] = False
    exchangeYa: Literal[False] = False
    z: None = None
    a: None = None
    intermediate: None = None
    autophase: Optional[AutoPhase] = None
    xyPlane: None = None
    extrap: None = None
    resample: None = None
    input: Any = Field(default=None, exclude=True)
    output: Any = Field(default=None, exclude=True)

    @model_validator(mode="after")
    def _only_x_is_phased_automatically(self) -> "ProcessingForm":
        if self.y.is_auto_phased:
            raise ValueError("NMRPipe finds only the phase of X. Enter P0 of Y in degrees.")
        return self

    def to_spex(self) -> Dict[str, Any]:
        params = self.model_dump()
        for unused in ("xyPlane", "extrap", "resample"):
            params.pop(unused)
        return {**params, "input": FID_TEMPLATE.removeprefix("./"), "output": FT_TEMPLATE}
