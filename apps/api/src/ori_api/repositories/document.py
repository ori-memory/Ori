from typing import Any
from uuid import UUID, uuid4

from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.models import Document, DocumentChunk
from sqlalchemy import delete, func, literal_column, select
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql.elements import ColumnClause


def create_document(
    session: Session, user_id: UUID, filename: str, checksum: str | None = None
) -> Document:
    """Create a new document metadata record."""
    document = Document(
        id=uuid4(),
        user_id=user_id,
        filename=filename,
        checksum=checksum,
        status="uploaded",
    )
    session.add(document)
    session.commit()
    session.refresh(document)
    return document


def get_document(
    session: Session, user_id: UUID, document_id: UUID, *, lock: bool = False
) -> Document:
    """Retrieve a document record by ID, scoped by user_id."""
    query = select(Document).where(Document.id == document_id, Document.user_id == user_id)
    document = session.scalar(query.with_for_update() if lock else query)
    if document is None:
        raise ApiError(404, "document_not_found", "The document was not found.")
    return document


def list_documents(session: Session, user_id: UUID) -> list[Document]:
    """Retrieve all document records for a specific user, sorted by creation date."""
    return list(
        session.scalars(
            select(Document)
            .where(Document.user_id == user_id, Document.status != "deleting")
            .order_by(Document.created_at.desc())
        ).all()
    )


def delete_document(session: Session, user_id: UUID, document_id: UUID) -> Document:
    """Marks a document as deleting and returns it."""
    document = get_document(session, user_id, document_id, lock=True)
    document.status = "deleting"
    document.job_lease_until = None
    document.job_claim = None
    session.commit()
    return document


def save_chunks(
    session: Session,
    document_id: UUID,
    chunks: list[tuple[int, str, dict[str, Any] | None, list[float]]],
) -> None:
    """Save document chunks with embeddings in a single transaction."""
    settings = get_settings()
    document_record = session.get(Document, document_id)
    if document_record is None:
        raise ApiError(404, "document_not_found", "The document was not found.")
    # 1. Clean existing chunks first to ensure idempotency if job is retried
    session.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document_id))
    if settings.database_provider == "sqlite":
        from ori_api.sqlite_vector import delete_document_vectors

        delete_document_vectors(session.connection(), str(document_id))

    # 2. Add new chunks
    for ordinal, text, locator, embedding in chunks:
        chunk = DocumentChunk(
            id=uuid4(),
            document_id=document_id,
            ordinal=ordinal,
            text=text,
            locator=locator,
            embedding=embedding,
        )
        session.add(chunk)
        session.flush([chunk])
        if settings.database_provider == "sqlite":
            from ori_api.sqlite_vector import upsert_chunk_vectors

            upsert_chunk_vectors(
                session.connection(),
                chunk_id=str(chunk.id),
                document_id=str(document_id),
                user_id=str(document_record.user_id),
                text_value=text,
                locator=locator,
                embedding=embedding,
                dimension=settings.embedding_dimension,
            )
    session.flush()


def search_chunks(
    session: Session, user_id: UUID, query_vector: list[float], limit: int = 5
) -> list[tuple[DocumentChunk, float]]:
    """Perform a cosine similarity vector search across all 'ready' documents owned by the user."""
    settings = get_settings()
    if settings.database_provider == "sqlite":
        from ori_api.sqlite_vector import search_chunk_vectors

        matches = search_chunk_vectors(
            session.connection(),
            user_id=str(user_id),
            query_vector=query_vector,
            limit=min(limit * 10, 100),
        )
        results: list[tuple[DocumentChunk, float]] = []
        for chunk_id, distance in matches:
            chunk = session.scalar(
                select(DocumentChunk)
                .join(Document, Document.id == DocumentChunk.document_id)
                .where(
                    DocumentChunk.id == UUID(chunk_id),
                    Document.user_id == user_id,
                    Document.status == "ready",
                )
                .options(joinedload(DocumentChunk.document))
            )
            if chunk is not None:
                results.append((chunk, distance))
        return results
    distance = DocumentChunk.embedding.cosine_distance(query_vector).label("distance")
    stmt = (
        select(DocumentChunk, distance)
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(Document.user_id == user_id, Document.status == "ready")
        .options(joinedload(DocumentChunk.document))
        .order_by(distance, DocumentChunk.id)
        .limit(limit)
    )
    results = session.execute(stmt).all()
    # Return as list of (chunk, distance) tuples
    return [(row[0], float(row[1])) for row in results]


def search_chunks_by_keyword(
    session: Session, user_id: UUID, query_text: str, limit: int
) -> list[DocumentChunk]:
    if get_settings().database_provider == "sqlite":
        terms = [term.casefold() for term in query_text.split() if term]
        if not terms:
            return []
        stmt = (
            select(DocumentChunk)
            .join(Document, Document.id == DocumentChunk.document_id)
            .where(Document.user_id == user_id, Document.status == "ready")
            .options(joinedload(DocumentChunk.document))
        )
        chunks = list(session.scalars(stmt).all())
        scored = []
        for chunk in chunks:
            text = chunk.text.casefold()
            score = sum(text.count(term) for term in terms)
            if score:
                scored.append((score, chunk))
        scored.sort(key=lambda item: (-item[0], item[1].id))
        return [chunk for _, chunk in scored[:limit]]
    config: ColumnClause[str] = literal_column("'simple'::regconfig")
    vector = func.to_tsvector(config, DocumentChunk.text)
    terms = func.websearch_to_tsquery(config, query_text)
    return list(
        session.scalars(
            select(DocumentChunk)
            .join(Document, Document.id == DocumentChunk.document_id)
            .where(
                Document.user_id == user_id, Document.status == "ready", vector.bool_op("@@")(terms)
            )
            .options(joinedload(DocumentChunk.document))
            .order_by(func.ts_rank_cd(vector, terms).desc(), DocumentChunk.id)
            .limit(limit)
        )
    )


def get_chunk(session: Session, user_id: UUID, document_id: UUID, chunk_id: UUID) -> DocumentChunk:
    """Retrieve a single document chunk, verifying user ownership of the parent document."""
    chunk = session.scalar(
        select(DocumentChunk)
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(
            DocumentChunk.id == chunk_id,
            DocumentChunk.document_id == document_id,
            Document.user_id == user_id,
            Document.status == "ready",
        )
    )
    if chunk is None:
        raise ApiError(404, "chunk_not_found", "The document chunk was not found.")
    return chunk
