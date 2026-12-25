import re
from datetime import datetime
from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator, model_validator
from typing import Any, Dict, List, Literal, Optional
from .services.fitting.method_emitter import U64Seed
from .services.processing.recipe import Carriers, ConversionForm, ProcessingForm
from .services.structure.view_spec import SavedView, ViewSpec

class Token(BaseModel):
    access_token: str
    token_type: str

class TokenData(BaseModel):
    email: Optional[str] = None

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_BYTES = 72


def _validate_password_strength(value: str) -> str:
    if not isinstance(value, str) or len(value) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.")
    if len(value.encode("utf-8")) > MAX_PASSWORD_BYTES:
        raise ValueError(f"Password must be at most {MAX_PASSWORD_BYTES} bytes long.")
    return value


# Users
class UserBase(BaseModel):
    email: str
    full_name: Optional[str] = None

class UserCreate(UserBase):
    password: str

    @field_validator("email")
    @classmethod
    def _validate_email(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not _EMAIL_RE.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned

    @field_validator("password")
    @classmethod
    def _validate_password(cls, value: str) -> str:
        return _validate_password_strength(value)

class User(UserBase):
    id: int
    is_active: bool
    is_superuser: bool
    external_principal: Optional[str] = None

    class Config:
        from_attributes = True

class UserPrincipalUpdate(BaseModel):
    external_principal: Optional[str] = None

class PathGrantBase(BaseModel):
    root_path: str
    display_name: Optional[str] = None
    root_kind: str = "shared"  # workspace | home | archive | scratch | shared | public
    can_browse: bool = True
    can_read: bool = True
    can_create: bool = False
    can_write: bool = False
    can_delete: bool = False
    allow_project_root: bool = False
    is_default_workspace: bool = False
    expires_at: Optional[datetime] = None
    notes: Optional[str] = None

class PathGrantCreate(PathGrantBase):
    user_id: Optional[int] = None
    group_id: Optional[int] = None

class PathGrantUpdate(BaseModel):
    display_name: Optional[str] = None
    root_kind: Optional[str] = None
    can_browse: Optional[bool] = None
    can_read: Optional[bool] = None
    can_create: Optional[bool] = None
    can_write: Optional[bool] = None
    can_delete: Optional[bool] = None
    allow_project_root: Optional[bool] = None
    is_default_workspace: Optional[bool] = None
    is_active: Optional[bool] = None
    expires_at: Optional[datetime] = None
    notes: Optional[str] = None

class PathGrantResponse(PathGrantBase):
    id: int
    grant_uuid: str
    user_id: Optional[int] = None
    group_id: Optional[int] = None
    user_email: Optional[str] = None
    group_name: Optional[str] = None
    is_active: bool
    granted_by_user_id: Optional[int] = None
    revoked_by_user_id: Optional[int] = None
    revoked_at: Optional[datetime] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class EffectiveRootResponse(BaseModel):
    path: str
    display_name: Optional[str] = None
    root_kind: str
    is_default_workspace: bool
    can_host_projects: bool
    capabilities: Dict[str, bool]
    grant_uuids: List[str] = []

class PathGroupCreate(BaseModel):
    name: str
    description: Optional[str] = None
    external_group_id: Optional[str] = None

class PathGroupMemberInfo(BaseModel):
    id: int
    email: str
    full_name: Optional[str] = None

class PathGroupResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    external_group_id: Optional[str] = None
    created_at: Optional[datetime] = None
    members: List[PathGroupMemberInfo] = []

class PathAuditEventResponse(BaseModel):
    id: int
    created_at: Optional[datetime] = None
    actor_user_id: Optional[int] = None
    subject_user_id: Optional[int] = None
    event_type: str
    path: Optional[str] = None
    capability: Optional[str] = None
    decision: str
    reason: Optional[str] = None
    correlation_id: Optional[str] = None
    details: Optional[dict] = None

    class Config:
        from_attributes = True

class UserUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None

class UserPasswordUpdate(BaseModel):
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _validate_new_password(cls, value: str) -> str:
        return _validate_password_strength(value)

class OwnPasswordChange(UserPasswordUpdate):
    current_password: str

# Projects
class ProjectBase(BaseModel):
    name: str
    local_directory_path: str
    protein_sequence: Optional[str] = None
    molecular_weight: Optional[str] = None
    experiments: Optional[str] = None
    is_archived: bool = False

class ProjectCreate(ProjectBase):
    pass

class ProjectImportRequest(BaseModel):
    directory_path: str

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    protein_sequence: Optional[str] = None
    molecular_weight: Optional[str] = None
    experiments: Optional[str] = None
    is_archived: Optional[bool] = None

class Project(ProjectBase):
    id: int
    project_uuid: str
    user_id: int
    created_at: datetime
    spectra: List['Spectrum'] = []
    jobs: List['JobStatus'] = []
    analyses: List['Analysis'] = []

    class Config:
        from_attributes = True

# Spectra
class SpectrumBase(BaseModel):
    name: str
    file_path: str
    experiment_type: Optional[str] = None
    peaklist_path: Optional[str] = None
    list_path: Optional[str] = None # Legacy
    vclist_path: Optional[str] = None
    vdlist_path: Optional[str] = None
    f3list_path: Optional[str] = None
    delay: Optional[float] = None
    t_relax: Optional[float] = None
    b1: Optional[float] = None
    hetnoe_mode: Optional[str] = None
    excluded_residues: Optional[List[str]] = None
    x_shift_offset: Optional[float] = None
    y_shift_offset: Optional[float] = None

class SpectrumCreate(SpectrumBase):
    pass

class SpectrumUpdate(BaseModel):
    name: Optional[str] = None
    file_path: Optional[str] = None
    experiment_type: Optional[str] = None
    peaklist_path: Optional[str] = None
    list_path: Optional[str] = None
    vclist_path: Optional[str] = None
    vdlist_path: Optional[str] = None
    f3list_path: Optional[str] = None
    delay: Optional[float] = None
    t_relax: Optional[float] = None
    b1: Optional[float] = None
    b0: Optional[float] = None
    excluded_residues: Optional[List[str]] = None
    x_shift_offset: Optional[float] = None
    y_shift_offset: Optional[float] = None
    temperature: Optional[float] = None
    carrier: Optional[float] = None
    hetnoe_mode: Optional[str] = None
    is_fitted: Optional[bool] = None
    results_json_path: Optional[str] = None
    peaktable_json_path: Optional[str] = None

class Spectrum(SpectrumBase):
    id: int
    spectrum_uuid: str
    project_id: int
    is_fitted: bool = False
    results_json_path: Optional[str] = None
    peaktable_json_path: Optional[str] = None
    has_backup: bool = False
    processing_run_uuid: Optional[str] = None
    file_path_exists: Optional[bool] = None
    results_json_path_exists: Optional[bool] = None
    peaklist_path_exists: Optional[bool] = None
    vclist_path_exists: Optional[bool] = None
    vdlist_path_exists: Optional[bool] = None
    f3list_path_exists: Optional[bool] = None
    vclist_path: Optional[str] = None
    vdlist_path: Optional[str] = None
    f3list_path: Optional[str] = None
    delay: Optional[float] = None
    t_relax: Optional[float] = None
    b1: Optional[float] = None
    b0: Optional[float] = None
    temperature: Optional[float] = None
    carrier: Optional[float] = None
    hetnoe_mode: Optional[str] = None

    class Config:
        from_attributes = True

class SpectrumDataResponse(BaseModel):
    xs_pos: List[Optional[float]]
    ys_pos: List[Optional[float]]
    xs_neg: List[Optional[float]]
    ys_neg: List[Optional[float]]
    xlabel: str
    ylabel: str
    estimated_noise: float
    base_level: float
    auto_base_level_sigma: Optional[float] = None

# Peak Fitting
# lmfit runs a method it does not know as Nelder-Mead, so only these may pass. Nelder-Mead itself
# is not offered: with free shapes it can lose a peak and still report success.
FitMethod = Literal["leastsq", "least_squares", "powell"]


class PeakFittingRequest(BaseModel):
    peaks: Optional[List[dict]] = None
    peaklist_format: str = "pipe"  # pipe, sparky, a2, a3, csv
    dims: List[int] = [0, 1, 2]
    x_radius_ppm: float = 0.04
    y_radius_ppm: float = 0.4
    lineshape: str = "PV"  # PV, G, L, V, PV_PV
    fit_method: FitMethod = "leastsq"
    clustering_method: str = "auto"  # auto, mask
    struc_el: str = "disk"  # disk, square, rectangle
    struc_size: List[int] = [3]
    noise: Optional[float] = None
    max_cluster_size: Optional[int] = None
    to_fix: List[str] = ["fraction", "sigma", "center"]
    processors: int = 1
    use_persistent_peaktable: bool = False

class ClusterPreviewRequest(BaseModel):
    peaklist_format: str = "pipe"
    dims: List[int] = [0, 1, 2]
    x_radius_ppm: float = 0.04
    y_radius_ppm: float = 0.4
    clustering_method: str = "auto"
    struc_el: str = "disk"
    struc_size: List[int] = [3]
    noise: Optional[float] = None
    use_persistent_peaktable: bool = False

class PeakFittingSummary(BaseModel):
    total_peaks_fitted: int
    total_clusters: int
    total_planes: int
    avg_chisqr: float
    avg_redchi: Optional[float] = None
    redchi_plane0: Optional[float] = None
    lineshape_used: Optional[str] = "unknown"
    fit_method_used: Optional[str] = "unknown"
    # False for fits saved when every plane carried the last plane's statistics.
    statistics_per_plane: bool = False

class PeakFittingResponse(BaseModel):
    results: list
    summary: PeakFittingSummary
    log: Optional[str] = ""

class ClusterPreviewResponse(BaseModel):
    peaks: list
    total_peaks: int
    total_clusters: int
    # Peaks removed because the referencing correction moved them off the spectrum.
    out_of_range_dropped: int = 0

class SingleClusterFitRequest(BaseModel):
    cluster_id: int
    peaks: Optional[list] = None
    peaklist_format: str = "pipe"
    dims: List[int] = [0, 1, 2]
    x_radius_ppm: float = 0.04
    y_radius_ppm: float = 0.4
    lineshape: str = "PV"
    fit_method: FitMethod = "leastsq"
    clustering_method: str = "auto"
    struc_el: str = "disk"
    struc_size: List[int] = [3]
    noise: Optional[float] = None
    to_fix: List[str] = ["fraction", "sigma", "center"]
    use_persistent_peaktable: bool = False

class ReclusterRequest(BaseModel):
    peaks: list  # list of dicts with X_PPM, Y_PPM, X_RADIUS, Y_RADIUS, etc.
    peaklist_format: str = "pipe"
    dims: List[int] = [0, 1, 2]
    clustering_method: str = "auto"
    struc_el: str = "disk"
    struc_size: List[int] = [3]
    noise: Optional[float] = None
    use_persistent_peaktable: bool = False
class SingleClusterFitResponse(BaseModel):
    x_ppm: list  # 1D array
    y_ppm: list  # 1D array
    experimental: list  # 2D grid
    model: list  # 2D grid
    model_x_ppm: Optional[list] = None
    model_y_ppm: Optional[list] = None
    residuals: list  # 2D grid
    fit_params: Optional[list] = None  # per-peak fitted params
    fit_stats: Optional[dict] = None  # chi2, redchi, aic
    cluster_id: int
    peaks_in_cluster: int
    peak_annotations: list = []  # [{label, x_ppm, y_ppm, z_intensity, volume, height}]

class PlaneAxis(BaseModel):
    name: str
    unit: str = ""
    values: Optional[List[Optional[float]]] = None  # null entry: reference plane

class LargestResidual(BaseModel):
    plane: int
    residual: float

class PeakResiduals(BaseModel):
    """Data minus fit of a peak, in the units of the spectrum."""
    at_top: List[Optional[float]]  # at the top of the peak, one value per plane
    largest: Optional[LargestResidual] = None  # in the window of the peak, over all planes
    q: Optional[float] = None  # rms(data - fit) / rms(data) in that window, over all planes
    q_noise: Optional[float] = None  # the q that noise alone would give

class FittedPlanesResponse(BaseModel):
    n_planes: int
    axis: PlaneAxis
    # Per cluster, one entry per peak.
    residuals: Dict[int, List[PeakResiduals]]
    noise_sigma: Optional[float] = None
    message: Optional[str] = None  # why there are no residuals

class SurfacePeak(BaseModel):
    assignment: str
    x_ppm: Optional[float] = None
    y_ppm: Optional[float] = None
    height: Optional[float] = None

class ClusterSurfaceResponse(BaseModel):
    cluster_id: int
    plane: int
    x_ppm: List[float]
    y_ppm: List[float]
    xlabel: str
    ylabel: str
    experimental: List[List[Optional[float]]]  # null outside the fitting window
    model: List[List[Optional[float]]]
    residuals: List[List[Optional[float]]]
    intensity_range: List[float]  # of this cluster over all planes
    noise_sigma: Optional[float] = None
    largest_residual: Optional[float] = None  # fraction of the strongest point
    peaks: List[SurfacePeak]

# Jobs
class JobBase(BaseModel):
    status: str

class JobCreate(JobBase):
    pass

class JobStatus(JobBase):
    id: int
    job_uuid: str
    project_id: int
    spectrum_id: Optional[int] = None
    total_clusters: int
    completed_clusters: int
    processors: int
    log_path: Optional[str] = None
    celery_task_id: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

    class Config:
        from_attributes = True

# Dashboard & Run Queue
class RunItem(BaseModel):
    id: int
    uuid: str
    name: str
    kind: str  # "analysis" or "peak_fitting"
    analysis_type: Optional[str] = None
    status: str  # PENDING, RUNNING, COMPLETED, FAILED
    project_id: int
    project_uuid: str
    project_name: str
    created_at: datetime
    completed_at: Optional[datetime] = None
    elapsed_seconds: Optional[float] = None
    error_reason: Optional[str] = None
    current_step: Optional[str] = None
    log_path: Optional[str] = None
    fit_mode: Optional[str] = None

class RecentAnalysisItem(BaseModel):
    id: int
    analysis_uuid: str
    name: str
    analysis_type: str
    status: str
    project_id: int
    project_uuid: str
    project_name: str
    fit_mode: Optional[str] = None
    reduced_chi2: Optional[float] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

class EnrichedProject(ProjectBase):
    id: int
    project_uuid: str
    user_id: int
    is_archived: bool = False
    created_at: datetime
    last_run_at: Optional[datetime] = None
    spectra_count: int = 0
    analysis_count: int = 0
    status_counts: dict = {"completed": 0, "running": 0, "failed": 0, "pending": 0}

    class Config:
        from_attributes = True

class DashboardStats(BaseModel):
    total_projects: int
    total_spectra: int
    total_jobs: int = 0
    active_runs: int = 0
    queued_runs: int = 0
    failed_runs: int = 0
    completed_runs: int = 0

class ActivityIndicator(BaseModel):
    id: int
    action: str
    timestamp: datetime

class DashboardResponse(BaseModel):
    user: User
    stats: DashboardStats
    runs: List[RunItem] = []
    recent_analyses: List[RecentAnalysisItem] = []
    projects: List[EnrichedProject] = []
    recent_activity: List[ActivityIndicator] = []

class ActiveRunsResponse(BaseModel):
    active_count: int
    queued_count: int
    runs: List[RunItem] = []

# Analysis Schemas
class AnalysisBase(BaseModel):
    name: str
    analysis_type: str # R1, R2, 15N-CEST, CPMG, hetNOE
    use_height: bool = False

class AnalysisCreate(AnalysisBase):
    parameters: Optional[str] = None # JSON string

class AnalysisUpdate(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    parameters: Optional[str] = None
    use_height: Optional[bool] = None
    error_message: Optional[str] = None
    completed_at: Optional[datetime] = None

class Analysis(AnalysisBase):
    id: int
    analysis_uuid: str
    status: str
    parameters: Optional[str] = None
    use_height: bool = False
    project_id: int
    created_at: datetime
    completed_at: Optional[datetime] = None
    results_path: Optional[str] = None
    log_path: Optional[str] = None
    error_message: Optional[str] = None
    has_backup: bool = False
    experimental: bool = False
    chemex_image_digest: Optional[str] = None
    chemex_version: Optional[str] = None
    celery_task_id: Optional[str] = None
    cancel_requested: bool = False
    bundle_status: Optional[str] = "NONE"
    summary_redchi: Optional[float] = None
    summary_n_residues: Optional[int] = None
    spectra: List[Spectrum] = []

    class Config:
        from_attributes = True

class AnalysisRunRequest(BaseModel):
    spectrum_ids: List[int]
    workers: int = 1
    noise_model: Optional[str] = "lineshape"
    uncertainty_method: Optional[str] = "covariance"
    n_samples: Optional[int] = 500
    seed: Optional[int] = None
    # Relaxation analyses: planes to leave out of a decay, keyed by spectrum id,
    # and residues the user does not want fitted.
    excluded_planes: Optional[Dict[str, List[int]]] = None
    excluded_residues: Optional[List[str]] = None

# Method & Statistics Schemas
class McmcSettingsSchema(BaseModel):
    steps: int
    burn: Optional[str | int] = "auto"
    thin: int = 1
    walkers: Optional[int] = None
    seed: U64Seed = None
    workers: Optional[int] = None
    update_parameters: bool = False

class StatisticsSchema(BaseModel):
    # int (compact) or {replicates, seed} (expanded v2 request)
    mc: Optional[int | dict] = None
    bs: Optional[int | dict] = None
    bsn: Optional[int | dict] = None
    mcmc: Optional[int | McmcSettingsSchema] = None

class ParamSettingSchema(BaseModel):
    name: str
    mode: str = "default"  # default, fit, fix, constrain (legacy: grid)
    value: Optional[float] = None
    bounds: Optional[str] = None
    expression: Optional[str] = None
    grid: Optional[dict] = None

class SearchAxisSchema(BaseModel):
    id: Optional[str] = None
    param: str
    qualifier: Optional[str] = None
    fn: str = "lin"  # lin | log | values
    low: float = 0.0
    high: float = 1.0
    count: int = 0
    values: Optional[List[float]] = None

class StepSearchSchema(BaseModel):
    mode: str = "none"  # none | grid | de
    axes: List[SearchAxisSchema] = []
    seed: U64Seed = None

class RoleRuleSchema(BaseModel):
    id: Optional[str] = None
    action: str  # FIT | FIX | CONSTRAIN
    entries: List[str] = []

class MethodStepSchema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: Optional[str] = None
    name: str = "STEP1"
    parameters: List[ParamSettingSchema] = []
    residue_mode: str = Field("all", validation_alias=AliasChoices("residue_mode", "residueMode"))
    residues: List[int | str] = []
    roles_from_step_id: Optional[str] = Field(None, validation_alias=AliasChoices("roles_from_step_id", "rolesFromStepId"))
    roles_from: Optional[str] = Field(None, validation_alias=AliasChoices("roles_from", "rolesFrom"))
    role_rules: List[RoleRuleSchema] = Field([], validation_alias=AliasChoices("role_rules", "roleRules"))
    search: Optional[StepSearchSchema] = None
    statistics: Optional[StatisticsSchema] = None

class MethodConfigSchema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    steps: List[MethodStepSchema] = []
    raw_override: Optional[str] = Field(None, validation_alias=AliasChoices("raw_override", "rawOverride"))


# Structure Viewer Schemas
class StructureFileInfo(BaseModel):
    filename: str
    path: str
    format: str  # "pdb", "cif", "mmcif", "bcif"
    size: int
    uploaded_at: str
    source: str  # "upload", "rcsb", "alphafold"
    source_id: Optional[str] = None

class StructureFileListResponse(BaseModel):
    files: List[StructureFileInfo]

class UploadFileRequest(BaseModel):
    # Handled as multipart/form-data in the endpoint
    pass

class FetchStructureRequest(BaseModel):
    source: str  # "rcsb" | "alphafold"
    id: str      # PDB ID or UniProt ID

class StepInfo(BaseModel):
    name: str
    is_primary: bool
    residue_count: int

class StructureSourceInfo(BaseModel):
    analysis_uuid: str
    name: str
    analysis_type: str
    status: str
    steps: List[StepInfo]
    fit_mode: str

class StructureSourcesResponse(BaseModel):
    sources: List[StructureSourceInfo]

class MetricInfo(BaseModel):
    key: str
    label: str
    unit: str
    scope: str  # "per_residue", "global_shared", "fixed"
    signed: bool
    sign_defined: bool
    is_default: bool
    step_specific: bool

class MetricsRequest(BaseModel):
    analysis_uuid: str
    step: str

class MetricsResponse(BaseModel):
    metrics: List[MetricInfo]

class MappedResidue(BaseModel):
    nmr_key: str
    nmr_res_num: int
    nmr_symbol: Optional[str] = None
    chain: str
    struct_res_num: int
    struct_ins_code: Optional[str] = None
    struct_res_name: str
    nmr_res_name: Optional[str] = None
    value: Optional[float] = None
    error: Optional[float] = None
    has_data: bool
    #: "ok" | "failed" | "no_data" | "missing" — see structure.mapping.MappedResidue.
    status: str = "no_data"
    #: NMR residue type matches the structure residue type after the offset.
    type_match: bool = False
    scope: str
    probe: str
    #: Same residue in the other numbering scheme(s), for exports.
    struct_auth_res_num: Optional[int] = None
    struct_label_res_num: Optional[int] = None

class MatchReport(BaseModel):
    total_nmr: int
    total_struct: int
    matched: int
    type_matches: int
    offset_used: int
    chain: str
    all_chains: bool
    unmatched_nmr: List[str] = []
    unmatched_struct: List[int] = []
    #: "auth" | "label" — the numbering the offset was applied in.
    numbering: str = "auth"
    #: True when "label" was requested but the file has no label numbering.
    numbering_fallback: bool = False

class MappingRequest(BaseModel):
    analysis_uuid: str
    step: str
    metric_key: str
    chain: str = "A"
    offset: int = 0
    all_chains: bool = False
    numbering: str = "auth"
    model: int = 0

class MappingResponse(BaseModel):
    residues: List[MappedResidue]
    match_report: MatchReport

class AutoOffsetRequest(BaseModel):
    analysis_uuid: str
    step: str
    chain: str = "A"
    sequence: str = ""
    structure_file: Optional[str] = None
    numbering: str = "auth"
    model: int = 0

class AutoOffsetResponse(BaseModel):
    offset: int
    matches: int
    total: int
    report: MatchReport

class ViewSpecExportRequest(BaseModel):
    """Export payload: the full view, so scripts reproduce exactly what is shown."""
    view_spec: ViewSpec

class ViewerSettingsEnvelope(BaseModel):
    """Viewer state in both shapes during the ViewSpec transition.

    ``view_spec`` is canonical. ``settings`` is the flattened legacy shape and
    is kept for one release so older clients keep working.
    """
    settings: "ViewerSettings"
    view_spec: "ViewSpec"
    saved_views: List["SavedView"] = []

class StructureChainInfo(BaseModel):
    """One chain of a structure file, in both numbering schemes."""
    id: str
    residue_count: int
    auth_range: List[int] = []
    label_range: List[int] = []
    has_label_numbering: bool = False

class StructureModelInfo(BaseModel):
    """One model of a structure file (an NMR ensemble has several)."""
    model: int
    atom_count: int = 0
    residue_count: int = 0

class StructureChainsResponse(BaseModel):
    chains: List[StructureChainInfo]
    has_label_numbering: bool = False
    models: List[StructureModelInfo] = []

class ExportRequest(BaseModel):
    analysis_uuid: str
    step: str
    metric_key: str
    chain: str = "A"
    offset: int = 0
    all_chains: bool = False
    scale: str = "linear"  # "linear", "log", "rank"
    range_mode: str = "auto"  # "auto", "manual"
    manual_min: Optional[float] = None
    manual_max: Optional[float] = None
    palette: str = "viridis"
    reverse: bool = False
    no_data_style: str = "thin_grey"  # "thin_grey", "hidden"
    structure_file: Optional[str] = None

class ViewerSettings(BaseModel):
    structure_file: Optional[str] = None
    analysis_uuid: Optional[str] = None
    step: Optional[str] = None
    metric_key: Optional[str] = None
    chain: str = "A"
    numbering: str = "auth"  # "auth" | "label"
    offset: int = 0
    all_chains: bool = False
    scale: str = "linear"
    range_mode: str = "auto"
    manual_min: Optional[float] = None
    manual_max: Optional[float] = None
    palette: str = "viridis"
    reverse: bool = False
    no_data_style: str = "thin_grey"
    use_abs_for_thickness: bool = True
    color_by_signed_value: bool = True
    # "signed" / "abs"; null means "derive from the metric" (see the frontend
    # resolveTransform helper and its backend mirror in
    # services/structure/exporters/payload.py).
    transform: Optional[str] = None

class ViewerSettingsResponse(BaseModel):
    settings: ViewerSettings

class ViewerSettingsUpdate(BaseModel):
    structure_file: Optional[str] = None
    analysis_uuid: Optional[str] = None
    step: Optional[str] = None
    metric_key: Optional[str] = None
    chain: Optional[str] = None
    numbering: Optional[str] = None
    offset: Optional[int] = None
    all_chains: Optional[bool] = None
    scale: Optional[str] = None
    range_mode: Optional[str] = None
    manual_min: Optional[float] = None
    manual_max: Optional[float] = None
    palette: Optional[str] = None
    reverse: Optional[bool] = None
    no_data_style: Optional[str] = None
    use_abs_for_thickness: Optional[bool] = None
    color_by_signed_value: Optional[bool] = None
    # "signed" / "abs"; null means "derive from the metric".
    transform: Optional[str] = None
    #: Canonical view state. Replaces the flat fields above, which are still
    #: accepted (and converted) for one release.
    view_spec: Optional[ViewSpec] = None
    #: Named saved views; omitted means "keep the stored ones".
    saved_views: Optional[List[SavedView]] = None


# Processing of raw pseudo-3D data


class ProcessingRunCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    source_path: str = Field(min_length=1, description="Bruker experiment folder that holds ser")
    values_from: Optional[str] = Field(
        default=None,
        description="A processed run of this project whose hand-set values the forms start with",
    )
    start: bool = Field(
        default=False,
        description="Convert and process at once with those values. Needs values_from",
    )

    @model_validator(mode="after")
    def _start_needs_values(self) -> "ProcessingRunCreate":
        if self.start and not self.values_from:
            raise ValueError("To start at once, choose a run to take the values from.")
        return self


class ProcessingRelatedExperiment(BaseModel):
    """A pseudo-3D experiment in the folder a run's raw data came from."""

    path: str
    name: str
    title: str
    pulse_program: str
    alike: bool = Field(description="Same pulse program and observed nucleus as the run")
    used_by: Optional[str] = Field(description="Name of a run of this project with this data")


class ProcessingConvert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversion: ConversionForm
    carriers: Carriers = Carriers()


class ProcessingProcess(BaseModel):
    model_config = ConfigDict(extra="forbid")

    processing: ProcessingForm


class ProcessingPhase(BaseModel):
    p0: float
    p1: float


class ProcessingPhases(BaseModel):
    """Phases in degrees, as the processing form takes them."""

    x: ProcessingPhase
    y: ProcessingPhase


class ProcessingRegister(BaseModel):
    """The spectrum's settings. All but the name can also be filled in later."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    experiment_type: Optional[Literal["T1", "T2", "hetNOE", "CPMG-RD", "CPMG", "CEST"]] = None
    list_file: Optional[str] = Field(
        default=None, description="One of the lists that came with the experiment"
    )
    confirm_list: bool = Field(
        default=False,
        description="Needed when the list and the planes differ in number; see the run's lists",
    )
    delay: Optional[float] = None
    t_relax: Optional[float] = None
    b1: Optional[float] = None
    temperature: Optional[float] = None
    carrier: Optional[float] = None
    hetnoe_mode: Optional[str] = None


class ProcessingReplace(BaseModel):
    model_config = ConfigDict(extra="forbid")

    spectrum_uuid: str


class ProcessingReplaceable(BaseModel):
    """A spectrum of the project made from the same raw data as the run."""

    model_config = ConfigDict(from_attributes=True)

    spectrum_uuid: str
    name: str
    is_fitted: bool
    obstacle: Optional[str] = Field(default=None, description="Why it cannot be replaced")
    experiment_type: Optional[str] = None
    delay: Optional[float] = None
    t_relax: Optional[float] = None
    b1: Optional[float] = None
    temperature: Optional[float] = None
    carrier: Optional[float] = None
    hetnoe_mode: Optional[str] = None


class ProcessingList(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    file: str
    kind: str
    planes: int
    values: int
    reference_planes: int
    usable: bool
    needs_confirmation: bool
    message: str


class ProcessingRun(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    run_uuid: str
    name: str
    stage: Literal["staged", "convert", "process", "registered"]
    status: Literal["PENDING", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"]
    source_path: str
    warnings: Optional[List[str]] = None
    error_message: Optional[str] = None
    spex_version: Optional[str] = None
    nmrpipe_version: Optional[str] = None
    reusable: bool = Field(default=False, description="Whether values_from accepts this run")
    in_project: bool = Field(
        default=False, description="Whether a spectrum of the project has this run's file"
    )
    created_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None


class ProcessingRunDetail(ProcessingRun):
    recipe: Dict[str, Any]
    lists: List[ProcessingList] = []
    replaceable: List[ProcessingReplaceable] = Field(
        default=[], description="Once processed: spectra this run could replace"
    )
    recorded_carrier: Optional[float] = Field(
        default=None, description="Indirect carrier in ppm (O/BF), on the scale of bf ppm lists"
    )


class ProcessingLog(BaseModel):
    text: str
    next_offset: int
