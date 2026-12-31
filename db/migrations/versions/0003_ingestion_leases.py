"""Persist document ingestion claims and retry state."""

import sqlalchemy as sa
from alembic import op

revision = "0003_ingestion_leases"
down_revision = "a91df605f05d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents", sa.Column("job_attempts", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column("documents", sa.Column("job_lease_until", sa.DateTime(timezone=True)))
    op.add_column("documents", sa.Column("job_claim", sa.Uuid()))
    op.create_index(
        "ix_documents_ingestion", "documents", ["status", "job_lease_until", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_documents_ingestion", table_name="documents")
    op.drop_column("documents", "job_claim")
    op.drop_column("documents", "job_lease_until")
    op.drop_column("documents", "job_attempts")
