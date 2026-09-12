import logging
from uuid import UUID, uuid4
from fastapi import BackgroundTasks
from sqlalchemy import select
from sqlalchemy.orm import Session

from ori_intelligence.ingestion.extractor import get_extractor
from ori_intelligence.ingestion.cleaner import TextCleaner
from ori_intelligence.ingestion.chunker import FixedWordOverlapChunker
from ori_intelligence.providers.embedding import EmbeddingProvider

from ori_api.database import SessionLocal
from ori_api.errors import ApiError
from ori_api.models import User, Document, DocumentChunk
from ori_api.adapters.storage import get_storage_adapter
from ori_api.services.embedding import get_embedding_provider
import ori_api.repositories.document as doc_repo
from ori_api.services.conversation import _user_for_subject

logger = logging.getLogger(__name__)


def initiate_document_upload(
    session: Session, subject: str, filename: str
) -> tuple[Document, str]:
    """Pre-registers the document and returns a secure upload URL."""
    user = _user_for_subject(session, subject)
    
    # Generate a unique blob key for Azure/local storage
    blob_key = f"{uuid4()}_{filename}"
    
    storage = get_storage_adapter()
    upload_url = storage.generate_upload_url(blob_key)
    
    # Checksum column is repurposed to store the blob key/path for lookup
    document = doc_repo.create_document(session, user.id, filename, checksum=blob_key)
    return document, upload_url


def complete_document_upload(
    session: Session, subject: str, document_id: UUID, background_tasks: BackgroundTasks
) -> Document:
    """Confirms upload is finished and queues background ingestion."""
    user = _user_for_subject(session, subject)
    document = doc_repo.get_document(session, user.id, document_id)
    
    if document.status != "uploaded":
        return document
        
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
        
        # 2. Extract raw text
        extractor = get_extractor(document.filename)
        raw_text = extractor.extract(document.filename, content)
        
        # 3. Clean and normalize text
        cleaner = TextCleaner()
        clean_text = cleaner.clean(raw_text)
        
        # 4. Split into chunks
        chunker = FixedWordOverlapChunker(chunk_size=900, overlap=150)
        chunks = chunker.chunk(clean_text)
        
        # 5. Generate embeddings using centralized provider
        embedder = embedding_provider or get_embedding_provider()
        texts_to_embed = [chunk.text for chunk in chunks]
        embeddings = embedder.embed(texts_to_embed) if texts_to_embed else []
        
        # 6. Save to database
        db_chunks = []
        for i, chunk in enumerate(chunks):
            db_chunks.append((
                chunk.ordinal,
                chunk.text,
                chunk.locator,
                embeddings[i]
            ))
            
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

