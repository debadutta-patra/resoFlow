"""add spectra.x_shift_offset and y_shift_offset

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-11 19:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a7b8c9d0e1f2'
down_revision: Union[str, Sequence[str], None] = 'f6a7b8c9d0e1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('spectra', schema=None) as batch_op:
        batch_op.add_column(sa.Column('x_shift_offset', sa.Float(), nullable=True))
        batch_op.add_column(sa.Column('y_shift_offset', sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('spectra', schema=None) as batch_op:
        batch_op.drop_column('y_shift_offset')
        batch_op.drop_column('x_shift_offset')
