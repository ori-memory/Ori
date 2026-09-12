from uuid import uuid4

import pytest
from ori_api.config import Settings
from ori_api.database import SessionLocal
from ori_api.models import Document, DocumentChunk
from ori_api.services.conversation import _user_for_subject
from ori_api.services.document import reindex_document
from ori_api.services.embedding import get_embedding_provider
from ori_intelligence.providers.embedding import (
    FakeEmbeddingProvider,
    GeminiEmbeddingProvider,
)


def test_get_embedding_provider_test_env_returns_fake() -> None:
    settings = Settings(env="test", embedding_provider="gemini", gemini_api_key="key")
    provider = get_embedding_provider(settings)
    assert isinstance(provider, FakeEmbeddingProvider)
    assert provider.dimension == 1536


def test_get_embedding_provider_fake_provider_returns_fake() -> None:
    settings = Settings(env="development", embedding_provider="fake")
    provider = get_embedding_provider(settings)
    assert isinstance(provider, FakeEmbeddingProvider)


def test_get_embedding_provider_gemini_returns_gemini_provider() -> None:
    settings = Settings(
        env="development",
        embedding_provider="gemini",
        embedding_model="gemini-embedding-2",
        embedding_dimension=1536,
        gemini_api_key="mock-api-key",
    )
    provider = get_embedding_provider(settings)
    assert isinstance(provider, GeminiEmbeddingProvider)
    assert provider.model == "gemini-embedding-2"
    assert provider.dimension == 1536


def test_get_embedding_provider_gemini_missing_key_raises() -> None:
    settings = Settings(
        env="development",
        embedding_provider="gemini",
        gemini_api_key=None,
    )
    with pytest.raises(ValueError, match="GEMINI_API_KEY must be configured"):
        get_embedding_provider(settings)


def test_reindex_document_updates_embeddings_in_db() -> None:
    subject = f"reindex-user-{uuid4()}"
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        doc = Document(
            id=uuid4(),
            user_id=user.id,
            filename="reindex_test.txt",
            status="ready",
        )
        session.add(doc)
        session.flush()

        initial_vec = [0.0] * 1536
        chunk = DocumentChunk(
            id=uuid4(),
            document_id=doc.id,
            ordinal=0,
            text="Initial chunk text before re-indexing",
            embedding=initial_vec,
        )
        session.add(chunk)
        session.commit()

        # Re-index using custom fake provider
        new_provider = FakeEmbeddingProvider(dimension=1536)
        updated_count = reindex_document(session, doc.id, embedding_provider=new_provider)

        assert updated_count == 1
        refreshed_chunk = session.get(DocumentChunk, chunk.id)
        assert refreshed_chunk is not None
        assert refreshed_chunk.embedding != initial_vec
        assert len(refreshed_chunk.embedding) == 1536

        refreshed_doc = session.get(Document, doc.id)
        assert refreshed_doc is not None
        assert refreshed_doc.status == "ready"
