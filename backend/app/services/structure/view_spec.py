"""The Structure Viewer view specification.

A ``ViewSpec`` is the single serialisable description of what the viewer shows:
which structure and numbering, which metric, how values are coloured, how the
model is drawn, and where the camera is. It is persisted per project in
``projects.settings['structure_viewer']['view_spec']`` together with a list of
named saved views, and it is the payload the export endpoints consume.

Storage is deliberately lenient: unknown keys (written by a newer resoFlow) are
dropped on read and bad values fall back to defaults, so a project never fails
to open because of a stray setting. See ``load_view_spec``.
"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

VIEW_SPEC_VERSION = 1

# Defaults for the states that carry no metric value. They match the colours the
# Mol* viewer and the bar chart use (see lib/structureViewer.ts STATUS_COLORS).
DEFAULT_NO_DATA_COLOR = "#bbbbbb"
DEFAULT_FAILED_COLOR = "#d97706"
DEFAULT_MISSING_COLOR = "#ef4444"


class CameraSpec(BaseModel):
    """A Mol* camera pose. Best-effort: used for saved views and exports."""

    model_config = ConfigDict(extra="ignore")
    position: List[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    target: List[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    up: List[float] = Field(default_factory=lambda: [0.0, 1.0, 0.0])
    fov: float = 45.0
    #: Scene radius at capture time, used to size the export clip planes.
    radius: Optional[float] = None


class StructureSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    file: Optional[str] = None
    #: "auth" | "label" — the numbering the offset is applied in (D5).
    numbering: Literal["auth", "label"] = "auth"
    #: Selected chains. The current UI selects one; the list allows more later.
    chains: List[str] = Field(default_factory=lambda: ["A"])
    offset: int = 0
    map_all_chains: bool = False
    #: Model of a multi-model file (NMR ensemble); 0 for a single model.
    model: int = 0


class MetricSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    analysis_uuid: Optional[str] = None
    step: Optional[str] = None
    name: Optional[str] = None
    #: None means "derive from the metric" (CEST Δω signed, CPMG Δω magnitude).
    transform: Optional[Literal["signed", "abs"]] = None


class RangeSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    mode: Literal["auto", "symmetric", "manual"] = "auto"
    min: Optional[float] = None
    max: Optional[float] = None


class ColorSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    palette: str = "viridis"
    range: RangeSpec = Field(default_factory=RangeSpec)
    reverse: bool = False
    scale: Literal["linear", "log", "rank"] = "linear"
    no_data_style: Literal["thin_grey", "hidden"] = "thin_grey"
    no_data: str = DEFAULT_NO_DATA_COLOR
    failed: str = DEFAULT_FAILED_COLOR
    missing: str = DEFAULT_MISSING_COLOR


class RepresentationSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    base: Literal["cartoon", "putty", "ribbon", "surface"] = "putty"
    data_mode: Literal["color_only", "width_and_color"] = "width_and_color"
    #: Thinnest part drawn, as a fraction of the thickest one. Covers residues
    #: without a value too. 0 keeps the built-in thin trace.
    min_width: float = Field(default=0.0, ge=0.0, le=1.0)
    probe_spheres: bool = False
    sphere_scale: float = 1.0
    show_sidechains: bool = False


class HighlightSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    #: Highlight residues whose |value| exceeds this (generic across metrics).
    threshold: Optional[float] = None
    label_residues: bool = False


class SceneSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    background: Literal["theme", "white", "black"] = "theme"
    ortho: bool = False
    outline: bool = False
    #: Show the colour bar, on screen and in image exports.
    legend: bool = True
    camera: Optional[CameraSpec] = None


class ViewSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    version: int = VIEW_SPEC_VERSION
    structure: StructureSpec = Field(default_factory=StructureSpec)
    metric: MetricSpec = Field(default_factory=MetricSpec)
    color: ColorSpec = Field(default_factory=ColorSpec)
    representation: RepresentationSpec = Field(default_factory=RepresentationSpec)
    highlight: HighlightSpec = Field(default_factory=HighlightSpec)
    scene: SceneSpec = Field(default_factory=SceneSpec)


class SavedView(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    created_at: Optional[str] = None
    spec: ViewSpec = Field(default_factory=ViewSpec)


def _parse_leniently(model: type[BaseModel], raw: Any) -> Any:
    """Build ``model`` from ``raw``, dropping unknown keys and resetting bad ones.

    Mirrors ``services.project_settings._load``: a value written by a newer
    version (or hand-edited) must never make a project unreadable.
    """
    if isinstance(raw, model):
        return raw
    data = raw if isinstance(raw, dict) else {}
    known = {k: v for k, v in data.items() if k in model.model_fields}
    try:
        return model(**known)
    except Exception:
        accepted: Dict[str, Any] = {}
        for key, value in known.items():
            try:
                model(**{key: value})
                accepted[key] = value
            except Exception:
                continue
        return model(**accepted)


def format_view_spec_dict(spec: ViewSpec) -> Dict[str, Any]:
    """Serialise a ViewSpec to a plain dict, pinning the schema version."""
    data = spec.model_dump(mode="json")
    data["version"] = VIEW_SPEC_VERSION
    return data


def migrate_legacy_settings(legacy: Dict[str, Any]) -> ViewSpec:
    """Build a ViewSpec from the flat pre-ViewSpec settings dict.

    Keys handled: structure_file, analysis_uuid, step, metric_key, chain,
    numbering, offset, all_chains, scale, range_mode, manual_min, manual_max,
    palette, reverse, no_data_style, transform.

    ``use_abs_for_thickness`` and ``color_by_signed_value`` are intentionally
    dropped: width always encodes magnitude now, and the signed decision lives
    in ``metric.transform``.
    """
    legacy = legacy if isinstance(legacy, dict) else {}

    range_mode = legacy.get("range_mode", "auto")
    if range_mode not in ("auto", "symmetric", "manual"):
        range_mode = "auto"

    scale = legacy.get("scale", "linear")
    if scale not in ("linear", "log", "rank"):
        scale = "linear"

    no_data_style = legacy.get("no_data_style", "thin_grey")
    if no_data_style not in ("thin_grey", "hidden"):
        no_data_style = "thin_grey"

    transform = legacy.get("transform")
    if transform not in ("signed", "abs"):
        # No explicit choice recorded: keep the "derive from the metric" state.
        transform = None

    chain = legacy.get("chain") or "A"
    numbering = legacy.get("numbering", "auth")
    if numbering not in ("auth", "label"):
        numbering = "auth"

    return ViewSpec(
        structure=StructureSpec(
            file=legacy.get("structure_file"),
            numbering=numbering,
            chains=[chain],
            offset=int(legacy.get("offset", 0) or 0),
            map_all_chains=bool(legacy.get("all_chains", False)),
        ),
        metric=MetricSpec(
            analysis_uuid=legacy.get("analysis_uuid"),
            step=legacy.get("step"),
            name=legacy.get("metric_key"),
            transform=transform,
        ),
        color=ColorSpec(
            palette=legacy.get("palette") or "viridis",
            range=RangeSpec(
                mode=range_mode,
                min=legacy.get("manual_min"),
                max=legacy.get("manual_max"),
            ),
            reverse=bool(legacy.get("reverse", False)),
            scale=scale,
            no_data_style=no_data_style,
        ),
    )


def load_view_spec(stored: Any) -> ViewSpec:
    """Read the viewer settings blob, migrating the legacy flat shape if needed."""
    stored = stored if isinstance(stored, dict) else {}

    raw_spec = stored.get("view_spec")
    if isinstance(raw_spec, dict):
        spec = _parse_leniently(ViewSpec, raw_spec)
        spec.version = VIEW_SPEC_VERSION
        return spec

    # No ViewSpec yet: migrate the flat legacy keys stored alongside it.
    return migrate_legacy_settings({k: v for k, v in stored.items() if k != "saved_views"})


def load_saved_views(stored: Any) -> List[SavedView]:
    stored = stored if isinstance(stored, dict) else {}
    raw_views = stored.get("saved_views")
    if not isinstance(raw_views, list):
        return []

    views: List[SavedView] = []
    for raw in raw_views:
        if not isinstance(raw, dict):
            continue
        view_id = raw.get("id")
        name = raw.get("name")
        # id and name are the only required fields: skip anything that lacks
        # them rather than failing the whole project.
        if not isinstance(view_id, str) or not view_id:
            continue
        if not isinstance(name, str) or not name:
            continue
        spec = (
            load_view_spec({"view_spec": raw["spec"]})
            if isinstance(raw.get("spec"), dict)
            else ViewSpec()
        )
        views.append(SavedView(
            id=view_id,
            name=name,
            created_at=raw.get("created_at"),
            spec=spec,
        ))
    return views


def to_legacy_settings(spec: ViewSpec) -> Dict[str, Any]:
    """Flatten a ViewSpec to the legacy ``ViewerSettings`` shape.

    The API keeps returning this for one release so older clients (and the
    existing tests) keep working while the ViewSpec becomes canonical.
    """
    chain = spec.structure.chains[0] if spec.structure.chains else "A"
    return {
        "structure_file": spec.structure.file,
        "analysis_uuid": spec.metric.analysis_uuid,
        "step": spec.metric.step,
        "metric_key": spec.metric.name,
        "chain": chain,
        "numbering": spec.structure.numbering,
        "offset": spec.structure.offset,
        "all_chains": spec.structure.map_all_chains,
        "scale": spec.color.scale,
        "range_mode": spec.color.range.mode,
        "manual_min": spec.color.range.min,
        "manual_max": spec.color.range.max,
        "palette": spec.color.palette,
        "reverse": spec.color.reverse,
        "no_data_style": spec.color.no_data_style,
        "use_abs_for_thickness": True,
        "color_by_signed_value": spec.metric.transform != "abs",
        "transform": spec.metric.transform,
    }
