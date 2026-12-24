"""add processing_runs and spectra.processing_run_id

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Create Date: 2026-12-24 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d0e1f2a3b4c5"
down_revision: Union[str, Sequence[str], None] = "c9d0e1f2a3b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "processing_runs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("run_uuid", sa.String(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("stage", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("source_path", sa.String(), nullable=False),
        sa.Column("recipe", sa.JSON(), nullable=False),
        sa.Column("warnings", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.String(), nullable=True),
        sa.Column("celery_task_id", sa.String(), nullable=True),
        sa.Column("spex_version", sa.String(), nullable=True),
        sa.Column("nmrpipe_version", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], name="fk_processing_runs_project_id"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_processing_runs_id", "processing_runs", ["id"])
    op.create_index("ix_processing_runs_run_uuid", "processing_runs", ["run_uuid"], unique=True)
    op.create_index("ix_processing_runs_project_id", "processing_runs", ["project_id"])
    with op.batch_alter_table("spectra", schema=None) as batch_op:
        batch_op.add_column(sa.Column("processing_run_id", sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            "fk_spectra_processing_run_id",
            "processing_runs",
            ["processing_run_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_spectra_processing_run_id", ["processing_run_id"])


def downgrade() -> None:
    with op.batch_alter_table("spectra", schema=None) as batch_op:
        batch_op.drop_index("ix_spectra_processing_run_id")
        batch_op.drop_constraint("fk_spectra_processing_run_id", type_="foreignkey")
        batch_op.drop_column("processing_run_id")
    op.drop_index("ix_processing_runs_project_id", table_name="processing_runs")
    op.drop_index("ix_processing_runs_run_uuid", table_name="processing_runs")
    op.drop_index("ix_processing_runs_id", table_name="processing_runs")
    op.drop_table("processing_runs")
