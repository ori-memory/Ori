import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from ori_intelligence.ingestion.chunker import FixedWordOverlapChunker, TextChunk
from ori_intelligence.ingestion.cleaner import TextCleaner
from ori_intelligence.ingestion.extractor import PDFExtractor, TextExtractor
from ori_intelligence.providers.embedding import EmbeddingProvider
from pypdf.errors import PdfReadError
from sqlalchemy import func, or_, select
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
        storage.upload(blob_key, content, owner_id=str(user.id))
    except FileExistsError as error:
        if storage.download(blob_key, owner_id=str(user.id)) != content:
            raise ApiError(
                409, "upload_already_written", "The file was already uploaded."
            ) from error
    session.commit()


def complete_document_upload(session: Session, subject: str, document_id: UUID) -> Document:
    """Confirms upload is finished and queues background ingestion."""
    user = _user_for_subject(session, subject)
    document = doc_repo.get_document(session, user.id, document_id, lock=True)

    if document.status != "uploaded":
        return document
    if not document.checksum or not get_storage_adapter().exists(
        document.checksum, owner_id=str(user.id)
    ):
        raise ApiError(409, "upload_incomplete", "Upload the file before finishing.")

    document.status = "queued"
    session.commit()

    return document


MAX_JOB_ATTEMPTS = 3
JOB_LEASE = timedelta(minutes=10)


@dataclass(frozen=True)
class DocumentClaim:
    document_id: UUID
    owner_id: UUID
    claim_id: UUID
    filename: str
    storage_key: str | None
    attempt: int


def claim_document_job(document_id: UUID | None = None) -> DocumentClaim | None:
    with SessionLocal.begin() as session:
        query = (
            select(Document)
            .where(
                Document.status.in_(("queued", "processing")),
                or_(Document.job_lease_until.is_(None), Document.job_lease_until <= func.now()),
            )
            .order_by(Document.created_at, Document.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if document_id is not None:
            query = query.where(Document.id == document_id)
        document = session.scalar(query)
        if document is None:
            return None
        if document.job_attempts >= MAX_JOB_ATTEMPTS:
            document.status = "failed"
            document.error_code = "ingestion_retry_exhausted"
            document.error_message = "Document processing reached its retry limit."
            document.job_lease_until = None
            document.job_claim = None
            return None
        now = session.scalars(select(func.now())).one()
        claim = DocumentClaim(
            document.id,
            document.user_id,
            uuid4(),
            document.filename,
            document.checksum,
            document.job_attempts + 1,
        )
        document.job_attempts = claim.attempt
        document.status = "processing"
        document.job_claim = claim.claim_id
        document.job_lease_until = now + JOB_LEASE
        return claim


def _current_claim(session: Session, claim: DocumentClaim) -> Document | None:
    return session.scalar(
        select(Document)
        .where(
            Document.id == claim.document_id,
            Document.job_claim == claim.claim_id,
            Document.status == "processing",
            Document.job_lease_until > func.now(),
        )
        .with_for_update()
    )


def purge_document(session: Session, document_id: UUID | None = None) -> bool:
    query = select(Document).with_for_update(skip_locked=True).limit(1)
    if document_id is None:
        query = query.where(
            or_(
                Document.status == "deleting",
                (Document.status == "uploaded")
                & (Document.created_at < func.now() - timedelta(days=1)),
            ),
            or_(Document.job_lease_until.is_(None), Document.job_lease_until <= func.now()),
        ).order_by(Document.created_at, Document.id)
    else:
        query = query.where(Document.id == document_id, Document.status == "deleting")
    document = session.scalar(query)
    if document is None:
        return False
    try:
        if document.checksum:
            get_storage_adapter().delete(document.checksum, owner_id=str(document.user_id))
    except ValueError:
        # Checksum is not a valid storage identifier; the file likely doesn't exist.
        # Proceed with removing the document row anyway.
        logger.warning("Storage cleanup skipped invalid checksum document_id=%s", document.id)
    except Exception as error:
        document.job_lease_until = datetime.now(UTC) + timedelta(minutes=1)
        session.commit()
        logger.warning(
            "Storage cleanup retry document_id=%s type=%s", document.id, type(error).__name__
        )
        raise ApiError(503, "storage_unavailable", "Document cleanup will retry.") from error
    session.delete(document)
    session.commit()
    return True


def process_document_job(
    document_id: UUID | None = None, embedding_provider: EmbeddingProvider | None = None
) -> bool:
    """Claim one job, perform expensive work outside SQL, and fence final writes."""
    claim = claim_document_job(document_id)
    if claim is None:
        return False
    try:
        if not claim.storage_key:
            raise ValueError("Document storage key is missing.")
        content = get_storage_adapter().download(claim.storage_key, owner_id=str(claim.owner_id))
        if len(content) > MAX_UPLOAD_BYTES:
            raise ValueError("Stored document exceeds the upload limit.")
        pages = (
            PDFExtractor().iter_pages(content)
            if claim.filename.lower().endswith(".pdf")
            else iter([(None, TextExtractor().extract(claim.filename, content))])
        )
        chunks: list[TextChunk] = []
        text_size = 0
        cleaner = TextCleaner()
        chunker = FixedWordOverlapChunker(chunk_size=900, overlap=150)
        for page, raw in pages:
            text_size += len(raw)
            if text_size > 2_000_000:
                raise ValueError("Document has too much extractable text.")
            for chunk in chunker.chunk(cleaner.clean(raw)):
                if page is not None:
                    chunk.locator = {**(chunk.locator or {}), "page": page}
                chunk.ordinal = len(chunks)
                chunks.append(chunk)
        if not chunks or len(chunks) > 1000:
            raise ValueError("The document has no text or exceeds the indexing limit.")

        embedder = embedding_provider or get_embedding_provider()
        embeddings = []
        for start in range(0, len(chunks), 16):
            embeddings.extend(embedder.embed([chunk.text for chunk in chunks[start : start + 16]]))
        if len(embeddings) != len(chunks):
            raise RuntimeError("Embedding provider returned the wrong batch size.")
        db_chunks = [
            (chunk.ordinal, chunk.text, chunk.locator, vector)
            for chunk, vector in zip(chunks, embeddings, strict=True)
        ]
        with SessionLocal.begin() as session:
            document = _current_claim(session, claim)
            if document is not None:
                doc_repo.save_chunks(session, claim.document_id, db_chunks)
                document.status = "ready"
                document.error_code = None
                document.error_message = None
                document.job_claim = None
                document.job_lease_until = None
    except Exception as error:
        retry = claim.attempt < MAX_JOB_ATTEMPTS and not isinstance(
            error, (ValueError, FileNotFoundError, PdfReadError)
        )
        logger.warning(
            "Ingestion attempt ended document_id=%s attempt=%d retry=%s error_type=%s",
            claim.document_id,
            claim.attempt,
            retry,
            type(error).__name__,
        )
        with SessionLocal.begin() as session:
            document = _current_claim(session, claim)
            if document is not None:
                document.status = "queued" if retry else "failed"
                document.error_code = None if retry else "ingestion_failed"
                document.error_message = None if retry else "ORI could not process this document."
                document.job_claim = None
                now = session.scalars(select(func.now())).one()
                document.job_lease_until = (
                    now + timedelta(seconds=10 * claim.attempt) if retry else None
                )
    return True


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
