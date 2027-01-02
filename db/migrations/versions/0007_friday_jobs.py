"""Store approved Friday background jobs and their verified results."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_friday_jobs"
down_revision = "0006_voice_shortcuts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "friday_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(100), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("progress", sa.String(120), nullable=False),
        sa.Column("request", JSONB),
        sa.Column("filename", sa.String(120)),
        sa.Column("artifact", sa.LargeBinary),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('queued','running','completed','cancelled','failed')",
            name="ck_friday_jobs_status",
        ),
    )
    op.create_index("ix_friday_jobs_user_created", "friday_jobs", ["user_id", "created_at"])
    op.create_index("ix_friday_jobs_status_created", "friday_jobs", ["status", "created_at"])


def downgrade() -> None:
    op.drop_table("friday_jobs")
