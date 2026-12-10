import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import BackgroundTasks
from ori_intelligence.ingestion.chunker import FixedWordOverlapChunker
from ori_intelligence.ingestion.cleaner import TextCleaner
from ori_intelligence.ingestion.extractor import get_extractor
from ori_intelligence.providers.embedding import EmbeddingProvider
from sqlalchemy import select
from sqlalchemy.orm import Session

import ori_api.repositories.document as doc_repo
from ori_api.adapters.storage import MAX_UPLOAD_BYTES, get_storage_adapter, validate_blob_key
from ori_api.database import SessionLocal
from ori_api.errors import ApiError
from ori_api.models import Document, DocumentChunk
from ori_api.services.conversation import _user_for_subject
from ori_api.services.embedding import get_embedding_provider

logger = logging.getLogger(__name__)


def initiate_document_upload(session: Session, subject: str, filename: str) -> tuple[Document, str]:
    """Pre-registers the document and returns a secure upload URL."""
    filename = filename.strip()
    ext = Path(filename).suffix.lower()
    if not filename or "/" in filename or "\\" in filename or ext not in {".pdf", ".txt", ".md"}:
        raise ApiError(415, "unsupported_document", "Choose a PDF or plain-text file.")
    user = _user_for_subject(session, subject)
    # Generate a clean, unique blob key that safely fits within checksum VARCHAR(64)
    blob_key = f"{uuid4()}{ext}"

    upload_url = f"/v1/documents/local-upload/{blob_key}"

    # Checksum column is repurposed to store the blob key/path for lookup
    document = doc_repo.create_document(session, user.id, filename, checksum=blob_key)
    return document, upload_url


def store_document_upload(session: Session, subject: str, blob_key: str, content: bytes) -> None:
    try:
        validate_blob_key(blob_key)
    except ValueError as error:
        raise ApiError(404, "upload_not_found", "Upload slot was not found.") from error
    user = _user_for_subject(session, subject)
    document = session.scalar(
        select(Document)
        .where(Document.user_id == user.id, Document.checksum == blob_key)
        .with_for_update()
    )
    if document is None:
        raise ApiError(404, "upload_not_found", "Upload slot was not found.")
    if document.status != "uploaded":
        raise ApiError(409, "upload_closed", "This upload is already closed.")
    if datetime.now(UTC) - document.created_at > timedelta(minutes=15):
        raise ApiError(410, "upload_expired", "Create a new upload slot.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "upload_too_large", "Files must be 20 MiB or smaller.")
    if not content:
        raise ApiError(422, "empty_document", "The file is empty.")
    if blob_key.endswith(".pdf"):
        if not content.startswith(b"%PDF-"):
            raise ApiError(415, "invalid_pdf", "The file has no PDF header.")
    else:
        try:
            if "\0" in content.decode("utf-8"):
                raise UnicodeError("Binary content.")
        except UnicodeError as error:
            raise ApiError(415, "invalid_text", "The file must contain UTF-8 text.") from error
    storage = get_storage_adapter()
    try:
        storage.upload(blob_key, content)
    except FileExistsError as error:
        if storage.download(blob_key) != content:
            raise ApiError(
                409, "upload_already_written", "The file was already uploaded."
            ) from error
    session.commit()


def complete_document_upload(
    session: Session, subject: str, document_id: UUID, background_tasks: BackgroundTasks
) -> Document:
    """Confirms upload is finished and queues background ingestion."""
    user = _user_for_subject(session, subject)
    document = doc_repo.get_document(session, user.id, document_id, lock=True)

    if document.status != "uploaded":
        return document
    if not document.checksum or not get_storage_adapter().exists(document.checksum):
        raise ApiError(409, "upload_incomplete", "Upload the file before finishing.")

    document.status = "queued"
    session.commit()

    background_tasks.add_task(process_document_job, document.id)
    return document


def process_document_job(
    document_id: UUID,
    embedding_provider: EmbeddingProvider | None = None,
) -> None:
    """Background pipeline job to extract, clean, chunk, embed, and store document data."""
    with SessionLocal() as session:
        document = session.get(Document, document_id)
        if not document or document.status != "queued":
            return

        document.status = "processing"
        session.commit()

    try:
        # 1. Download file bytes
        storage = get_storage_adapter()
        if not document.checksum:
            raise ValueError(f"Document {document_id} has no storage key configured.")
        content = storage.download(document.checksum)
        if len(content) > MAX_UPLOAD_BYTES:
            raise ValueError("Stored document exceeds the upload limit.")

        # 2. Extract raw text
        extractor = get_extractor(document.filename)
        raw_text = extractor.extract(document.filename, content)

        # 3. Clean and normalize text
        cleaner = TextCleaner()
        clean_text = cleaner.clean(raw_text)

        # 4. Split into chunks
        chunker = FixedWordOverlapChunker(chunk_size=900, overlap=150)
        chunks = chunker.chunk(clean_text)
        if not chunks:
            raise ValueError("The document contains no extractable text.")

        # 5. Generate embeddings using centralized provider
        embedder = embedding_provider or get_embedding_provider()
        texts_to_embed = [chunk.text for chunk in chunks]
        embeddings = embedder.embed(texts_to_embed) if texts_to_embed else []

        # 6. Save to database
        db_chunks = []
        for i, chunk in enumerate(chunks):
            db_chunks.append((chunk.ordinal, chunk.text, chunk.locator, embeddings[i]))

        with SessionLocal() as session:
            doc_repo.save_chunks(session, document_id, db_chunks)
            doc = session.get(Document, document_id)
            if doc:
                doc.status = "ready"
                session.commit()
                logger.info(f"Ingestion succeeded for document {document_id}")

    except Exception as exc:
        logger.exception(f"Ingestion failed for document {document_id}")
        with SessionLocal() as session:
            doc = session.get(Document, document_id)
            if doc:
                doc.status = "failed"
                doc.error_code = "ingestion_failed"
                doc.error_message = str(exc)[:500]
                session.commit()


def reindex_document(
    session: Session,
    document_id: UUID,
    embedding_provider: EmbeddingProvider | None = None,
) -> int:
    """Re-embeds all existing chunks of a document using the configured embedding provider."""
    document = session.get(Document, document_id)
    if not document:
        raise ApiError(404, "document_not_found", "The document was not found.")

    chunks = list(
        session.scalars(
            select(DocumentChunk)
            .where(DocumentChunk.document_id == document_id)
            .order_by(DocumentChunk.ordinal)
        ).all()
    )
    if not chunks:
        return 0

    embedder = embedding_provider or get_embedding_provider()
    texts = [c.text for c in chunks]
    try:
        embeddings = embedder.embed(texts)
        for i, chunk in enumerate(chunks):
            chunk.embedding = embeddings[i]
        document.status = "ready"
        document.error_code = None
        document.error_message = None
        session.commit()
        return len(chunks)
    except Exception as exc:
        session.rollback()
        document.status = "failed"
        document.error_code = "reindex_failed"
        document.error_message = str(exc)[:500]
        session.commit()
        raise


def reindex_all_documents(
    session: Session,
    embedding_provider: EmbeddingProvider | None = None,
) -> dict[str, int]:
    """Re-indexes all existing documents that have chunks."""
    docs = list(
        session.scalars(
            select(Document).where(Document.status.in_(["ready", "uploaded", "queued"]))
        ).all()
    )
    succeeded = 0
    failed = 0
    embedder = embedding_provider or get_embedding_provider()
    for doc in docs:
        try:
            reindex_document(session, doc.id, embedding_provider=embedder)
            succeeded += 1
        except Exception:
            logger.exception(f"Re-indexing failed for document {doc.id}")
            failed += 1
    return {"total": len(docs), "succeeded": succeeded, "failed": failed}
