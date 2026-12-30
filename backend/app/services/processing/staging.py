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

"""Copy what is needed of a Bruker folder into the run folder.

Neither spex nor the job container ever sees the folder the user chose.
"""

from __future__ import annotations

import os
import re
import shutil
from pathlib import Path
from typing import List, Optional

from sqlalchemy.orm import Session

from ..path_auth import (
    PathAuthContext,
    PathCapability,
    authorize_existing_path,
    open_beneath,
    safe_open_read,
)
from .errors import ProcessingError
from .lists import LIST_NAME

_PARAMETER_FILE = re.compile(r"^(?:acqu[234]?s|pulseprogram(?:\.precomp)?|nuslist)$")
# Tell spex of a 2D whether it holds several experiments: the size asked for, and whether
# TopSpin has already split them.
_ABOUT_2D = ("acqu2", "audita.txt")
# Parameter files and lists are small; one of this size is not what its name says.
_MAX_TEXT_BYTES = 64 * 1024 * 1024


def _is_wanted(name: str) -> bool:
    return name == "ser" or bool(_PARAMETER_FILE.match(name) or LIST_NAME.match(name))


def stage_raw_data(
    ctx: PathAuthContext,
    source: str,
    run_dir: Path,
    *,
    db: Optional[Session] = None,
) -> tuple[str, List[str]]:
    """Copy the raw files. Returns the authorized source folder and the names copied."""
    folder = authorize_existing_path(ctx, source, PathCapability.READ, db=db)
    if folder is None or not folder.canonical_path.is_dir():
        raise ProcessingError("The experiment folder was not found.")
    try:
        present = os.listdir(folder.canonical_path)
    except PermissionError:
        raise ProcessingError("resoFlow has no permission to read the experiment folder.")
    extra = () if "acqu3s" in present else _ABOUT_2D
    names = sorted(name for name in present if _is_wanted(name) or name in extra)
    for needed in ("ser", "acqus", "acqu2s"):
        if needed not in names:
            raise ProcessingError(
                f"The folder has no file {needed}. Choose the numbered folder of a Bruker "
                "pseudo-3D experiment, or of a 2D that holds several experiments."
            )
    for name in names:
        with (
            safe_open_read(ctx, folder.canonical_path / name, db=db) as fin,
            open_beneath(run_dir, run_dir / name, "wb") as fout,
        ):
            if name != "ser" and os.fstat(fin.fileno()).st_size > _MAX_TEXT_BYTES:
                raise ProcessingError(f"{name} is too large to be a parameter file.")
            shutil.copyfileobj(fin, fout, 1024 * 1024)
    return folder.str_path, names
