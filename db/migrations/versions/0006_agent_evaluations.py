"""Persist owner-scoped evaluation reports."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0006_agent_evaluations"
down_revision = "0005_voice_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "evaluation_runs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("dataset_version", sa.String(length=40), nullable=False),
        sa.Column("model_id", sa.String(length=200)),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column(
            "report",
            sa.JSON().with_variant(postgresql.JSONB(none_as_null=True), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "mode IN ('offline','model','simulation')", name="ck_evaluation_runs_mode"
        ),
    )
    op.create_index("ix_evaluation_runs_user_created", "evaluation_runs", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_table("evaluation_runs")
