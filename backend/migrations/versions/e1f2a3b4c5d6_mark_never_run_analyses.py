"""mark analyses that were never run as NOT_STARTED

Up to 2026.12.0 a new analysis was saved as PENDING, like one waiting in the queue. The
dashboard then took it for a run that got lost and marked it FAILED.

Revision ID: e1f2a3b4c5d6
Revises: d0e1f2a3b4c5
Create Date: 2026-12-28 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e1f2a3b4c5d6"
down_revision: Union[str, Sequence[str], None] = "d0e1f2a3b4c5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

analyses = sa.table(
    "analyses",
    sa.column("status", sa.String()),
    sa.column("error_message", sa.String()),
    sa.column("completed_at", sa.DateTime(timezone=True)),
    sa.column("log_path", sa.String()),
    sa.column("results_path", sa.String()),
    sa.column("celery_task_id", sa.String()),
)


def upgrade() -> None:
    # Every run that waits in the queue has a log file and a task.
    op.execute(
        analyses.update()
        .where(
            analyses.c.log_path.is_(None),
            analyses.c.results_path.is_(None),
            analyses.c.celery_task_id.is_(None),
            sa.or_(
                analyses.c.status == "PENDING",
                sa.and_(
                    analyses.c.status == "FAILED",
                    analyses.c.error_message == "Analysis queued but never started by worker",
                ),
            ),
        )
        .values(status="NOT_STARTED", error_message=None, completed_at=None)
    )


def downgrade() -> None:
    op.execute(analyses.update().where(analyses.c.status == "NOT_STARTED").values(status="PENDING"))
