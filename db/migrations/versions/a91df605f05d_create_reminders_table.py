"""create_reminders_table

Revision ID: a91df605f05d
Revises: 8a18032190f6
Create Date: 2026-09-16 20:09:22.897278
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a91df605f05d"
down_revision: str | None = "8a18032190f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "reminders",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("remind_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("triggered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("dismissed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'triggered', 'dismissed', 'cancelled')",
            name="ck_reminders_status",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_reminders_user_status_remind",
        "reminders",
        ["user_id", "status", "remind_at"],
    )
    op.create_index(
        "ix_reminders_pending_due",
        "reminders",
        ["remind_at"],
        postgresql_where=(
            sa.text("status = 'pending'") if op.get_bind().dialect.name == "postgresql" else None
        ),
    )


def downgrade() -> None:
    op.drop_index("ix_reminders_pending_due", table_name="reminders")
    op.drop_index("ix_reminders_user_status_remind", table_name="reminders")
    op.drop_table("reminders")
