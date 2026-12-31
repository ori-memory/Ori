"""Persist pending voice actions and atomic confirmation receipts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005_voice_actions"
down_revision = "0004_lexical_search"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "voice_actions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=12), nullable=False),
        sa.Column(
            "payload",
            sa.JSON().with_variant(postgresql.JSONB(none_as_null=True), "postgresql"),
            nullable=True,
        ),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("record_id", sa.Uuid(), nullable=True),
        sa.UniqueConstraint("user_id", "request_id", name="uq_voice_actions_user_request"),
        sa.CheckConstraint(
            "status IN ('pending','confirmed','cancelled','expired')", name="ck_voice_action_status"
        ),
    )
    op.create_index("ix_voice_actions_expiry", "voice_actions", ["expires_at"])


def downgrade() -> None:
    op.drop_table("voice_actions")
