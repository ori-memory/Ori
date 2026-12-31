"""Store optional owner-scoped shortcuts for approved voice actions."""

import sqlalchemy as sa

from alembic import op

revision = "0006_voice_shortcuts"
down_revision = "0005_voice_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "voice_shortcuts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column("name_key", sa.String(200), nullable=False),
        sa.Column("action", sa.String(12), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("revision", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("user_id", "name_key", name="uq_voice_shortcuts_user_name"),
        sa.CheckConstraint(
            "action IN ('chat','documents','tasks','goals','notes','reminders',"
            "'morning','evening','dayPlan','recovery')",
            name="ck_voice_shortcut_action",
        ),
    )


def downgrade() -> None:
    op.drop_table("voice_shortcuts")
