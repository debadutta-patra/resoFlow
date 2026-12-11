import os
import uuid

from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, DateTime, Float, Table, JSON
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
    # User-level preferences, e.g. method templates (see services/project_settings.py).
    preferences = Column(JSON, nullable=True)

    projects = relationship("Project", back_populates="owner")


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

    @property
    def has_backup(self):
        if not self.results_json_path:
            return False
        bak_path = self.results_json_path.replace(".json", "_bak.json")
        return os.path.exists(bak_path)

    @property
    def file_path_exists(self) -> bool:
        from .services.path_utils import check_path_exists
        return check_path_exists(self.file_path)

    @property
    def results_json_path_exists(self) -> bool:
        if not self.results_json_path:
            return False
        from .services.path_utils import check_path_exists
        base_dir = self.project.local_directory_path if self.project else None
        return check_path_exists(self.results_json_path, base_dir)

    @property
    def peaklist_path_exists(self) -> bool:
        if not self.peaklist_path:
            return False
        from .services.path_utils import check_path_exists
        base_dir = self.project.local_directory_path if self.project else None
        return check_path_exists(self.peaklist_path, base_dir)

    @property
    def vclist_path_exists(self) -> bool:
        if not self.vclist_path:
            return False
        from .services.path_utils import check_path_exists
        base_dir = self.project.local_directory_path if self.project else None
        return check_path_exists(self.vclist_path, base_dir)

    @property
    def vdlist_path_exists(self) -> bool:
        if not self.vdlist_path:
            return False
        from .services.path_utils import check_path_exists
        base_dir = self.project.local_directory_path if self.project else None
        return check_path_exists(self.vdlist_path, base_dir)

    @property
    def f3list_path_exists(self) -> bool:
        if not self.f3list_path:
            return False
        from .services.path_utils import check_path_exists
        base_dir = self.project.local_directory_path if self.project else None
        return check_path_exists(self.f3list_path, base_dir)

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
    status = Column(String, default="PENDING")  # PENDING, RUNNING, COMPLETED, FAILED
    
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
        if self.results_path and os.path.exists(self.results_path.replace(".json", "_bak.json")):
            return True
        if self.project and self.project.local_directory_path:
            if self.analysis_type == "CPMG":
                dir_name = "cpmg_fitting"
            elif self.analysis_type == "EXCHANGE":
                dir_name = "exchange_fitting"
            else:
                dir_name = "cest_fitting"
            output_bak = os.path.join(self.project.local_directory_path, dir_name, self.analysis_uuid, "Output_bak")
            return os.path.exists(output_bak)
        return False

    project = relationship("Project", back_populates="analyses")
    spectra = relationship("Spectrum", secondary=analysis_spectra, back_populates="analyses")

# Update Project and Spectrum relationships
Project.analyses = relationship("Analysis", back_populates="project", cascade="all, delete-orphan")
Spectrum.analyses = relationship("Analysis", secondary=analysis_spectra, back_populates="spectra")
