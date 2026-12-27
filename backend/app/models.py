import os
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Table,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from .database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True)
    hashed_password = Column(String)
    full_name = Column(String, index=True)
    is_active = Column(Boolean, default=False)
    is_superuser = Column(Boolean, default=False)
    # Administrator-managed mapping to a workstation / NMRbox / OIDC principal.
    # Never self-supplied by the client or inferred from email.
    external_principal = Column(String, unique=True, index=True, nullable=True)
    # Monotonic counter incremented on logout, password change, or deactivation
    # so previously issued JWTs are immediately invalidated.
    token_version = Column(Integer, default=1, nullable=False, server_default="1")
    # User-level preferences, e.g. method templates (see services/project_settings.py).
    preferences = Column(JSON, nullable=True)

    projects = relationship("Project", back_populates="owner")
    path_grants = relationship(
        "PathGrant",
        foreign_keys="PathGrant.user_id",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    path_groups = relationship(
        "PathGroup",
        secondary="user_path_groups",
        primaryjoin="User.id == UserPathGroup.user_id",
        secondaryjoin="PathGroup.id == UserPathGroup.group_id",
        back_populates="members",
    )


class PathGroup(Base):
    """Named group for shared filesystem path grants (e.g. an NMRbox lab group)."""

    __tablename__ = "path_groups"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    description = Column(String, nullable=True)
    external_group_id = Column(String, unique=True, index=True, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    members = relationship(
        "User",
        secondary="user_path_groups",
        primaryjoin="PathGroup.id == UserPathGroup.group_id",
        secondaryjoin="User.id == UserPathGroup.user_id",
        back_populates="path_groups",
    )
    grants = relationship(
        "PathGrant",
        back_populates="group",
        cascade="all, delete-orphan",
    )


class UserPathGroup(Base):
    """Membership linking an app user to a PathGroup."""

    __tablename__ = "user_path_groups"
    __table_args__ = (
        UniqueConstraint("user_id", "group_id", name="uq_user_path_groups_user_group"),
    )

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    group_id = Column(Integer, ForeignKey("path_groups.id", ondelete="CASCADE"), primary_key=True)
    added_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PathGrant(Base):
    """Explicit server-side filesystem root grant for a single user or PathGroup."""

    __tablename__ = "path_grants"
    __table_args__ = (
        CheckConstraint(
            "(user_id IS NOT NULL AND group_id IS NULL) OR (user_id IS NULL AND group_id IS NOT NULL)",
            name="ck_path_grants_subject_xor",
        ),
        CheckConstraint(
            "NOT is_default_workspace OR group_id IS NULL",
            name="ck_path_grants_default_ws_user_only",
        ),
        CheckConstraint(
            "NOT is_default_workspace OR root_kind NOT IN ('scratch', 'public')",
            name="ck_path_grants_default_ws_kind",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    grant_uuid = Column(String, unique=True, index=True, default=lambda: uuid.uuid4().hex)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    group_id = Column(Integer, ForeignKey("path_groups.id", ondelete="CASCADE"), nullable=True, index=True)
    root_path = Column(String, nullable=False, index=True)
    display_name = Column(String, nullable=True)
    # workspace | home | archive | scratch | shared | public
    root_kind = Column(String, nullable=False, default="shared")

    can_browse = Column(Boolean, nullable=False, default=True)
    can_read = Column(Boolean, nullable=False, default=True)
    can_create = Column(Boolean, nullable=False, default=False)
    can_write = Column(Boolean, nullable=False, default=False)
    can_delete = Column(Boolean, nullable=False, default=False)
    allow_project_root = Column(Boolean, nullable=False, default=False)
    is_default_workspace = Column(Boolean, nullable=False, default=False)

    is_active = Column(Boolean, nullable=False, default=True, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    granted_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    revoked_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    notes = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user = relationship("User", foreign_keys=[user_id], back_populates="path_grants")
    group = relationship("PathGroup", foreign_keys=[group_id], back_populates="grants")


class PathAuditEvent(Base):
    """Immutable audit log of grant lifecycle mutations and path authorization denials."""

    __tablename__ = "path_audit_events"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    actor_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    subject_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    event_type = Column(String, nullable=False, index=True)
    path = Column(String, nullable=True)
    capability = Column(String, nullable=True)
    decision = Column(String, nullable=False)
    reason = Column(String, nullable=True)
    correlation_id = Column(String, nullable=True, index=True)
    details = Column(JSON, nullable=True)


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    project_uuid = Column(String, unique=True, index=True, default=lambda: uuid.uuid4().hex)
    name = Column(String, index=True)
    local_directory_path = Column(String)
    protein_sequence = Column(String, nullable=True)
    molecular_weight = Column(String, nullable=True)
    spectra_path = Column(String, nullable=True)
    experiments = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    user_id = Column(Integer, ForeignKey("users.id"))
    is_archived = Column(Boolean, default=False, index=True)
    # resoFlow-only Methods-page metadata (see services/project_settings.py).
    settings = Column(JSON, nullable=True)

    owner = relationship("User", back_populates="projects")
    spectra = relationship("Spectrum", back_populates="project", cascade="all, delete-orphan")
    jobs = relationship("Job", back_populates="project", cascade="all, delete-orphan")


class Spectrum(Base):
    __tablename__ = "spectra"

    id = Column(Integer, primary_key=True, index=True)
    spectrum_uuid = Column(String, unique=True, index=True, default=lambda: uuid.uuid4().hex)
    name = Column(String, index=True)
    file_path = Column(String, index=True)
    experiment_type = Column(String, nullable=True)
    peaklist_path = Column(String, nullable=True)
    list_path = Column(String, nullable=True) # Legacy
    vclist_path = Column(String, nullable=True)
    vdlist_path = Column(String, nullable=True)
    f3list_path = Column(String, nullable=True)
    
    # Experiment parameters
    delay = Column(Float, nullable=True)
    t_relax = Column(Float, nullable=True)
    b1 = Column(Float, nullable=True)
    hetnoe_mode = Column(String, nullable=True) # 0,1 or 1,0
    project_id = Column(Integer, ForeignKey("projects.id"))
    # The processing run that made this spectrum, when resoFlow processed it itself.
    processing_run_id = Column(
        Integer, ForeignKey("processing_runs.id", ondelete="SET NULL"), nullable=True, index=True
    )
    is_fitted = Column(Boolean, default=False)
    results_json_path = Column(String, nullable=True)
    peaktable_json_path = Column(String, nullable=True)
    b0 = Column(Float, nullable=True)
    temperature = Column(Float, nullable=True)
    carrier = Column(Float, nullable=True)  # CEST carrier frequency in ppm
    # Residues the user left out of the peak fit on this spectrum, as tokens the
    # fit and downstream analyses match by residue number ("23" == "23N" == "G23").
    excluded_residues = Column(JSON, nullable=True)
    # Referencing correction added to a peaklist's chemical shifts when the file
    # is read: X (F2) and Y (F1) in ppm. Stored per spectrum, applied once.
    x_shift_offset = Column(Float, nullable=True)
    y_shift_offset = Column(Float, nullable=True)

    def _check_scoped_exists(self, raw_path, base_dir=None) -> bool:
        if not raw_path:
            return False
        from .features import is_multi_user_path_scoping

        ctx = getattr(self, "_path_auth_ctx", None)
        if ctx is None and self.project is not None:
            ctx = getattr(self.project, "_path_auth_ctx", None)
        if ctx is not None:
            from .services.path_auth import PathCapability, check_authorized_exists

            return check_authorized_exists(ctx, raw_path, PathCapability.READ, base_dir=base_dir)
        if is_multi_user_path_scoping():
            # Fail closed when serialized outside a bound request authorization context.
            return False
        from .services.path_utils import check_path_exists

        return check_path_exists(raw_path, base_dir)

    @property
    def has_backup(self):
        if not self.results_json_path:
            return False
        bak_path = self.results_json_path.replace(".json", "_bak.json")
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(bak_path, base_dir)

    @property
    def file_path_exists(self) -> bool:
        return self._check_scoped_exists(self.file_path)

    @property
    def results_json_path_exists(self) -> bool:
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(self.results_json_path, base_dir)

    @property
    def peaklist_path_exists(self) -> bool:
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(self.peaklist_path, base_dir)

    @property
    def vclist_path_exists(self) -> bool:
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(self.vclist_path, base_dir)

    @property
    def vdlist_path_exists(self) -> bool:
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(self.vdlist_path, base_dir)

    @property
    def f3list_path_exists(self) -> bool:
        base_dir = self.project.local_directory_path if self.project else None
        return self._check_scoped_exists(self.f3list_path, base_dir)

    project = relationship("Project", back_populates="spectra")
    jobs = relationship("Job", back_populates="spectrum", cascade="all, delete-orphan")


class Job(Base):
    __tablename__ = "jobs"

    id = Column(Integer, primary_key=True, index=True)
    job_uuid = Column(String, unique=True, index=True, default=lambda: uuid.uuid4().hex)
    status = Column(String, index=True, default="PENDING")  # PENDING, RUNNING, COMPLETED, FAILED
    total_clusters = Column(Integer, default=0)
    completed_clusters = Column(Integer, default=0)
    processors = Column(Integer, default=1)
    log_path = Column(String, nullable=True)
    celery_task_id = Column(String, nullable=True)
    error_message = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)
    
    project_id = Column(Integer, ForeignKey("projects.id"))
    spectrum_id = Column(Integer, ForeignKey("spectra.id"))

    project = relationship("Project", back_populates="jobs")
    spectrum = relationship("Spectrum", back_populates="jobs")


# Association table for Analysis and Spectrum (Many-to-Many)
analysis_spectra = Table(
    "analysis_spectra",
    Base.metadata,
    Column("analysis_id", Integer, ForeignKey("analyses.id"), primary_key=True),
    Column("spectrum_id", Integer, ForeignKey("spectra.id"), primary_key=True)
)

class Analysis(Base):
    __tablename__ = "analyses"

    id = Column(Integer, primary_key=True, index=True)
    analysis_uuid = Column(String, unique=True, index=True, default=lambda: uuid.uuid4().hex)
    name = Column(String, index=True)
    analysis_type = Column(String)  # R1, R2, 15N-CEST, CPMG, hetNOE
    status = Column(String, default="NOT_STARTED")  # NOT_STARTED, PENDING, RUNNING, COMPLETED, FAILED, CANCELLED
    
    # Store parameters like workers, lineshape, reference spectrum id, etc.
    parameters = Column(String, nullable=True) # JSON string
    
    project_id = Column(Integer, ForeignKey("projects.id"))
    use_height = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)
    
    # Results path
    results_path = Column(String, nullable=True)
    log_path = Column(String, nullable=True)
    error_message = Column(String, nullable=True)
    
    # Experimental-feature marker. Structural rather than buried in the
    # parameters JSON blob, so a result derived from an experimental code
    # path cannot circulate unlabelled: the API response, CSV header and PDF
    # footer all key off this.
    experimental = Column(Boolean, default=False, nullable=False, server_default="0")

    # ChemEx container metadata & execution tracking
    chemex_image_digest = Column(String, nullable=True)
    chemex_version = Column(String, nullable=True)
    celery_task_id = Column(String, nullable=True)
    cancel_requested = Column(Boolean, default=False)
    launcher_handle = Column(JSON, nullable=True)

    # Results bundle metadata
    bundle_status = Column(String, default="NONE", nullable=True, server_default="NONE")
    summary_redchi = Column(Float, nullable=True)
    summary_n_residues = Column(Integer, nullable=True)

    @property
    def has_backup(self):
        from .features import is_multi_user_path_scoping

        ctx = getattr(self, "_path_auth_ctx", None)
        if ctx is None and self.project is not None:
            ctx = getattr(self.project, "_path_auth_ctx", None)

        def _exists(candidate: str) -> bool:
            if ctx is not None:
                from .services.path_auth import PathCapability, check_authorized_exists

                return check_authorized_exists(ctx, candidate, PathCapability.READ)
            if is_multi_user_path_scoping():
                return False
            return os.path.exists(candidate)

        if self.results_path and _exists(self.results_path.replace(".json", "_bak.json")):
            return True
        if self.project and self.project.local_directory_path:
            if self.analysis_type == "CPMG":
                dir_name = "cpmg_fitting"
            elif self.analysis_type == "EXCHANGE":
                dir_name = "exchange_fitting"
            else:
                dir_name = "cest_fitting"
            output_bak = os.path.join(self.project.local_directory_path, dir_name, self.analysis_uuid, "Output_bak")
            from .services.fitting.run_backup import has_files

            return _exists(output_bak) and has_files(output_bak)
        return False

    project = relationship("Project", back_populates="analyses")
    spectra = relationship("Spectrum", secondary=analysis_spectra, back_populates="analyses")

# Update Project and Spectrum relationships
Project.analyses = relationship("Analysis", back_populates="project", cascade="all, delete-orphan")
Spectrum.analyses = relationship("Analysis", secondary=analysis_spectra, back_populates="spectra")


class ProcessingRun(Base):
    """One raw pseudo-3D experiment on its way to becoming a spectrum.

    Separate from ``Analysis``: it creates a spectrum, an analysis needs existing ones.
    ``stage`` is the last step attempted, ``status`` how that step went.
    """

    __tablename__ = "processing_runs"

    id = Column(Integer, primary_key=True, index=True)
    run_uuid = Column(String, unique=True, index=True, nullable=False, default=lambda: uuid.uuid4().hex)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    stage = Column(String, nullable=False, default="staged")  # staged, convert, process, registered
    status = Column(String, nullable=False, default="COMPLETED")  # PENDING, RUNNING, COMPLETED, FAILED, CANCELLED

    source_path = Column(String, nullable=False)
    # Versioned document; see services/processing/recipe.py. Assign a fresh dict.
    recipe = Column(JSON, nullable=False, default=dict)
    # What the checks of the last step found: a list of sentences for the user.
    warnings = Column(JSON, nullable=True)
    error_message = Column(String, nullable=True)
    celery_task_id = Column(String, nullable=True)
    spex_version = Column(String, nullable=True)
    nmrpipe_version = Column(String, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)

    project = relationship("Project", back_populates="processing_runs")
    spectra = relationship("Spectrum", back_populates="processing_run")

    @property
    def reusable(self) -> bool:
        """Whether another experiment can take over this run's values."""
        done = self.stage == "registered" or (self.stage == "process" and self.status == "COMPLETED")
        recipe = self.recipe or {}
        return bool(done and recipe.get("processing") and recipe.get("reuse"))

    @property
    def in_project(self) -> bool:
        """Whether a spectrum of the project has this run's file."""
        return bool(self.spectra)


Project.processing_runs = relationship(
    "ProcessingRun", back_populates="project", cascade="all, delete-orphan"
)
Spectrum.processing_run = relationship("ProcessingRun", back_populates="spectra")
Spectrum.processing_run_uuid = property(
    lambda self: self.processing_run.run_uuid if self.processing_run else None
)
