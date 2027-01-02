"""Keep each owner's latest verified Friday guide available after reconnect."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0008_friday_guides"
down_revision = "0007_friday_jobs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "friday_guides",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("project", sa.String(60), nullable=False),
        sa.Column("filename", sa.String(120), nullable=False),
        sa.Column("language", sa.String(2), nullable=False),
        sa.Column("guide", JSONB, nullable=False),
        sa.Column("sources", JSONB, nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_table("friday_guides")
