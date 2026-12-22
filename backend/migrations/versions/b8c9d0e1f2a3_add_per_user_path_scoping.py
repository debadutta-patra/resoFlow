"""add per-user path scoping tables and user.external_principal

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-12-19 11:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b8c9d0e1f2a3"
down_revision: Union[str, Sequence[str], None] = "a7b8c9d0e1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(sa.Column("external_principal", sa.String(), nullable=True))
        batch_op.create_index("ix_users_external_principal", ["external_principal"], unique=True)

    op.create_table(
        "path_groups",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("description", sa.String(), nullable=True),
        sa.Column("external_group_id", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_path_groups_id", "path_groups", ["id"], unique=False)
    op.create_index("ix_path_groups_name", "path_groups", ["name"], unique=True)
    op.create_index("ix_path_groups_external_group_id", "path_groups", ["external_group_id"], unique=True)

    op.create_table(
        "user_path_groups",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("group_id", sa.Integer(), nullable=False),
        sa.Column("added_by_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["group_id"], ["path_groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["added_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("user_id", "group_id"),
        sa.UniqueConstraint("user_id", "group_id", name="uq_user_path_groups_user_group"),
    )

    op.create_table(
        "path_grants",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("grant_uuid", sa.String(), nullable=True),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("group_id", sa.Integer(), nullable=True),
        sa.Column("root_path", sa.String(), nullable=False),
        sa.Column("display_name", sa.String(), nullable=True),
        sa.Column("root_kind", sa.String(), nullable=False, server_default="shared"),
        sa.Column("can_browse", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("can_read", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("can_create", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("can_write", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("can_delete", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("allow_project_root", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_default_workspace", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("granted_by_user_id", sa.Integer(), nullable=True),
        sa.Column("revoked_by_user_id", sa.Integer(), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("notes", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.CheckConstraint(
            "(user_id IS NOT NULL AND group_id IS NULL) OR (user_id IS NULL AND group_id IS NOT NULL)",
            name="ck_path_grants_subject_xor",
        ),
        sa.CheckConstraint(
            "NOT is_default_workspace OR group_id IS NULL",
            name="ck_path_grants_default_ws_user_only",
        ),
        sa.CheckConstraint(
            "NOT is_default_workspace OR root_kind NOT IN ('scratch', 'public')",
            name="ck_path_grants_default_ws_kind",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["group_id"], ["path_groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["granted_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["revoked_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_path_grants_id", "path_grants", ["id"], unique=False)
    op.create_index("ix_path_grants_grant_uuid", "path_grants", ["grant_uuid"], unique=True)
    op.create_index("ix_path_grants_user_id", "path_grants", ["user_id"], unique=False)
    op.create_index("ix_path_grants_group_id", "path_grants", ["group_id"], unique=False)
    op.create_index("ix_path_grants_root_path", "path_grants", ["root_path"], unique=False)
    op.create_index("ix_path_grants_is_active", "path_grants", ["is_active"], unique=False)

    op.create_table(
        "path_audit_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column("actor_user_id", sa.Integer(), nullable=True),
        sa.Column("subject_user_id", sa.Integer(), nullable=True),
        sa.Column("event_type", sa.String(), nullable=False),
        sa.Column("path", sa.String(), nullable=True),
        sa.Column("capability", sa.String(), nullable=True),
        sa.Column("decision", sa.String(), nullable=False),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column("correlation_id", sa.String(), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["subject_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_path_audit_events_id", "path_audit_events", ["id"], unique=False)
    op.create_index("ix_path_audit_events_created_at", "path_audit_events", ["created_at"], unique=False)
    op.create_index("ix_path_audit_events_actor_user_id", "path_audit_events", ["actor_user_id"], unique=False)
    op.create_index("ix_path_audit_events_subject_user_id", "path_audit_events", ["subject_user_id"], unique=False)
    op.create_index("ix_path_audit_events_event_type", "path_audit_events", ["event_type"], unique=False)
    op.create_index("ix_path_audit_events_correlation_id", "path_audit_events", ["correlation_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_path_audit_events_correlation_id", table_name="path_audit_events")
    op.drop_index("ix_path_audit_events_event_type", table_name="path_audit_events")
    op.drop_index("ix_path_audit_events_subject_user_id", table_name="path_audit_events")
    op.drop_index("ix_path_audit_events_actor_user_id", table_name="path_audit_events")
    op.drop_index("ix_path_audit_events_created_at", table_name="path_audit_events")
    op.drop_index("ix_path_audit_events_id", table_name="path_audit_events")
    op.drop_table("path_audit_events")

    op.drop_index("ix_path_grants_is_active", table_name="path_grants")
    op.drop_index("ix_path_grants_root_path", table_name="path_grants")
    op.drop_index("ix_path_grants_group_id", table_name="path_grants")
    op.drop_index("ix_path_grants_user_id", table_name="path_grants")
    op.drop_index("ix_path_grants_grant_uuid", table_name="path_grants")
    op.drop_index("ix_path_grants_id", table_name="path_grants")
    op.drop_table("path_grants")

    op.drop_table("user_path_groups")

    op.drop_index("ix_path_groups_external_group_id", table_name="path_groups")
    op.drop_index("ix_path_groups_name", table_name="path_groups")
    op.drop_index("ix_path_groups_id", table_name="path_groups")
    op.drop_table("path_groups")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_index("ix_users_external_principal")
        batch_op.drop_column("external_principal")
