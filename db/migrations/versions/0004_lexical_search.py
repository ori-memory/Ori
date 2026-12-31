"""Index lexical document queries."""

from alembic import op

revision = "0004_lexical_search"
down_revision = "0003_ingestion_leases"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        return
    op.execute(
        "CREATE INDEX ix_document_chunks_search ON document_chunks "
        "USING gin (to_tsvector('simple'::regconfig, text))"
    )


def downgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        return
    op.drop_index("ix_document_chunks_search", table_name="document_chunks")
