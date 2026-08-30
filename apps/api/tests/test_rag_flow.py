from uuid import uuid4, UUID
import pytest
from unittest.mock import AsyncMock, MagicMock
from fastapi.testclient import TestClient

from ori_intelligence.models import (
    TurnRequest,
    ConversationContextMessage,
    RetrievalQuery,
    ContextBundle,
    ContextItem,
    EngineCompletedEvent,
    EngineDeltaEvent,
)
from ori_intelligence.providers.embedding import FakeEmbeddingProvider
from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter
from ori_api.database import SessionLocal
from ori_api.models import User, Document, DocumentChunk, Message
from ori_api.services.conversation import _user_for_subject, process_turn
import ori_api.repositories.document as doc_repo


def test_postgresql_retrieval_adapter() -> None:
    subject = f"ret-user-{uuid4()}"
    filename = "database_config.txt"

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        
        # 1. Create a document metadata record in ready state
        document = Document(
            id=uuid4(),
            user_id=user.id,
            filename=filename,
            status="ready",
        )
        session.add(document)
        session.flush()

        # 2. Add some chunks with embeddings
        embedder = FakeEmbeddingProvider(dimension=1536)
        text_content = "The database URL is stored in config.py under database_url configuration setting."
        embedding = embedder.embed([text_content])[0]

        chunks_data = [(0, text_content, {"locator": "test"}, embedding)]
        doc_repo.save_chunks(session, document.id, chunks_data)
        session.commit()

        # 3. Instantiate the adapter
        adapter = PostgreSQLRetrievalAdapter(
            session_factory=SessionLocal,
            user_id=user.id,
            embedding_provider=embedder
        )

        # 4. Search
        query = RetrievalQuery(query_text="database connection URL config", limit=3)
        bundle = adapter.search(query)

        assert len(bundle.items) == 1
        assert bundle.items[0].text == text_content
        assert bundle.items[0].title == filename
        assert bundle.items[0].source_id == str(document.id)
        assert bundle.items[0].score is not None
        assert bundle.items[0].score > 0.0


@pytest.mark.asyncio
async def test_gemini_rag_engine_with_retrieval() -> None:
    from ori_intelligence.gemini import GeminiRAGAssistantEngine

    # 1. Create mocks
    mock_retrieval_port = MagicMock()
    doc_id = uuid4()
    mock_retrieval_port.search.return_value = ContextBundle(
        items=[
            ContextItem(
                source_type="document_chunk",
                source_id=str(doc_id),
                text="The database port is 54329.",
                title="DatabaseConfig.java",
            )
        ]
    )

    # 2. Mock Gemini generate content stream
    mock_chunk_1 = MagicMock()
    mock_chunk_1.text = "You can find the database port in DatabaseConfig.java "
    mock_chunk_1.usage_metadata = None

    mock_chunk_2 = MagicMock()
    mock_chunk_2.text = "[DOC-0]."
    mock_chunk_2.usage_metadata = MagicMock()
    mock_chunk_2.usage_metadata.prompt_token_count = 10
    mock_chunk_2.usage_metadata.candidates_token_count = 20

    async def mock_stream(*args, **kwargs):
        yield mock_chunk_1
        yield mock_chunk_2

    # 3. Instantiate engine and mock its client
    # Set fake API key in environment to satisfy initialization check
    import os
    os.environ["GEMINI_API_KEY"] = "fake-key"
    engine = GeminiRAGAssistantEngine(api_key="fake-key", retrieval_port=mock_retrieval_port)
    engine.client = MagicMock()
    engine.client.aio = MagicMock()
    engine.client.aio.models = MagicMock()
    engine.client.aio.models.generate_content_stream = AsyncMock(side_effect=mock_stream)

    # 4. Run turn
    request = TurnRequest(
        turn_id=uuid4(),
        conversation_id=uuid4(),
        user_message_id=uuid4(),
        message="What is the database port?",
    )

    events = [event async for event in engine.run_turn(request)]

    # 5. Verify events and citation parsing
    assert len(events) == 3
    assert isinstance(events[0], EngineDeltaEvent)
    assert isinstance(events[1], EngineDeltaEvent)
    assert isinstance(events[2], EngineCompletedEvent)

    completed = events[2]
    # Check that [DOC-0] was cleaned up
    assert completed.result.answer == "You can find the database port in DatabaseConfig.java."
    assert len(completed.result.citations) == 1
    assert completed.result.citations[0].source_id == doc_id
    assert completed.result.citations[0].start == 0
    assert completed.result.citations[0].end == 53
    assert completed.result.usage == {"input_tokens": 10, "output_tokens": 20}
