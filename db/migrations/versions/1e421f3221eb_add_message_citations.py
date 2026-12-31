"""add_message_citations

Revision ID: 1e421f3221eb
Revises: 0002_m2
Create Date: 2026-08-30 13:40:18.822313
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "1e421f3221eb"
down_revision: str | None = "0002_m2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    from sqlalchemy.dialects import postgresql

    op.add_column(
        "messages",
        sa.Column(
            "citations",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("messages", "citations")
