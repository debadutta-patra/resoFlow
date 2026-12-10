"""Camera conversion between Mol* and PyMOL / ChimeraX.

Mol* and ChimeraX use the same right-handed camera convention (camera at the
origin looking down -z), so the transformation is direct. PyMOL stores its view
in a different shape: a **column-major** model->camera rotation, the rotation
origin in model space, and that origin *relative to the camera* in camera space.

That layout is documented in PyMOL's own ``get_view`` docstring::

    0-8:   column-major 3x3 matrix which rotates model space to camera space
    9-11:  origin of rotation relative to camera (in camera space)
    12-14: origin of rotation (in model space)
    15:    front plane distance from the camera
    16:    rear plane distance from the camera
    17:    signed field of view (negative = perspective, positive = orthographic)

Verified against the installed PyMOL: setting ``field_of_view`` changes entry
17, and ``orthoscopic 1`` flips its sign; ``get_position()`` returns entries
12-14, confirming that block is the model-space target.

Camera sync is **best effort**: projection/aspect handling differs between the
programs, so a converted pose frames the same view but is not pixel-identical.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import List, Optional, Sequence, Tuple

Vec3 = Tuple[float, float, float]


def _sub(a: Sequence[float], b: Sequence[float]) -> Vec3:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _cross(a: Sequence[float], b: Sequence[float]) -> Vec3:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _dot(a: Sequence[float], b: Sequence[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _length(a: Sequence[float]) -> float:
    return math.sqrt(_dot(a, a))


def _normalize(a: Sequence[float]) -> Vec3:
    length = _length(a)
    if length < 1e-12:
        return (0.0, 0.0, 0.0)
    return (a[0] / length, a[1] / length, a[2] / length)


@dataclass(frozen=True)
class CameraPose:
    position: Vec3
    target: Vec3
    up: Vec3
    fov: float = 45.0
    #: Scene radius, when known, tightens the clip planes.
    radius: Optional[float] = None
    orthographic: bool = False

    @property
    def distance(self) -> float:
        return _length(_sub(self.position, self.target))

    def basis(self) -> Tuple[Vec3, Vec3, Vec3]:
        """Camera axes in model space: x (right), y (up), z (towards the eye)."""
        z_axis = _normalize(_sub(self.position, self.target))
        if _length(z_axis) == 0:
            z_axis = (0.0, 0.0, 1.0)
        x_axis = _normalize(_cross(self.up, z_axis))
        if _length(x_axis) == 0:
            # up parallel to the view direction: pick any perpendicular axis
            fallback = (1.0, 0.0, 0.0) if abs(z_axis[0]) < 0.9 else (0.0, 1.0, 0.0)
            x_axis = _normalize(_cross(fallback, z_axis))
        y_axis = _cross(z_axis, x_axis)
        return x_axis, y_axis, z_axis

    def near_far(self) -> Tuple[float, float]:
        """Clip planes centred on the target, wide enough not to cut the scene."""
        distance = max(self.distance, 1e-3)
        radius = self.radius if self.radius and self.radius > 0 else distance / 2.0
        near = max(0.1, distance - 3.0 * radius)
        far = distance + 3.0 * radius
        return near, far


def pymol_view(pose: CameraPose) -> List[float]:
    """The 18 numbers PyMOL's ``set_view`` expects."""
    x_axis, y_axis, z_axis = pose.basis()
    # Column-major storage of the model->camera rotation: the camera axes are
    # the *columns*, so the flat list is x.x, y.x, z.x, x.y, ...
    rotation = [
        x_axis[0], y_axis[0], z_axis[0],
        x_axis[1], y_axis[1], z_axis[1],
        x_axis[2], y_axis[2], z_axis[2],
    ]
    distance = pose.distance
    origin_relative_to_camera = [0.0, 0.0, -distance]
    near, far = pose.near_far()
    # PyMOL encodes the projection in the sign of the field of view.
    fov = abs(pose.fov) if pose.orthographic else -abs(pose.fov)
    return [
        *rotation,
        *origin_relative_to_camera,
        *pose.target,
        near,
        far,
        fov,
    ]


def chimerax_view_matrix(pose: CameraPose) -> List[float]:
    """The 12 numbers of ChimeraX's ``view matrix camera``.

    The first nine are the model->camera rotation (row-major) and the last three
    the translation, i.e. ``-R * position`` so the camera lands at the origin.
    """
    x_axis, y_axis, z_axis = pose.basis()
    rotation = [
        *x_axis,
        *y_axis,
        *z_axis,
    ]
    translation = [-_dot(axis, pose.position) for axis in (x_axis, y_axis, z_axis)]
    return [*rotation, *translation]


def pymol_set_view_command(pose: CameraPose) -> str:
    values = ", ".join(f"{value:.6f}" for value in pymol_view(pose))
    return f"cmd.set_view([{values}])"


def chimerax_view_command(pose: CameraPose) -> str:
    # ChimeraX wants 12 comma-separated values, not a space-separated list.
    values = ",".join(f"{value:.6f}" for value in chimerax_view_matrix(pose))
    return f"view matrix camera {values}"
