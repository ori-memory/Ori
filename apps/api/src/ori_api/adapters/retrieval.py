"""PostgreSQL lexical and semantic retrieval over a user's ready documents."""

import logging
from time import perf_counter
from uuid import UUID

from ori_api.models import DocumentChunk
from ori_api.repositories.document import search_chunks, search_chunks_by_keyword
from ori_intelligence.models import ContextBundle, ContextItem, RetrievalQuery
from ori_intelligence.providers.embedding import EmbeddingProvider
from sqlalchemy.orm import Session, sessionmaker

logger = logging.getLogger(__name__)


class PostgreSQLRetrievalAdapter:
    def __init__(
        self,
        session_factory: sessionmaker[Session] | type[Session],
        user_id: UUID,
        embedding_provider: EmbeddingProvider,
    ):
        self.session_factory = session_factory
        self.user_id = user_id
        self.embedding_provider = embedding_provider

    def search(self, query: RetrievalQuery) -> ContextBundle:
        started = perf_counter()
        errors: dict[str, str] = {}
        try:
            vectors = self.embedding_provider.embed([query.query_text])
        except Exception as error:
            logger.warning("Query embedding failed error_type=%s", type(error).__name__)
            vectors = []
        if not vectors:
            errors["semantic_search"] = "Semantic search is unavailable."
        limit = min(query.limit * 3, 100)
        with self.session_factory() as session:
            keyword = search_chunks_by_keyword(session, self.user_id, query.query_text, limit)
            semantic = (
                [chunk for chunk, _ in search_chunks(session, self.user_id, vectors[0], limit)]
                if vectors
                else []
            )
            scores: dict[UUID, float] = {}
            chunks: dict[UUID, DocumentChunk] = {}
            for results in (keyword, semantic):
                for rank, chunk in enumerate(results, start=1):
                    scores[chunk.id] = scores.get(chunk.id, 0.0) + 1.0 / (60 + rank)
                    chunks[chunk.id] = chunk
            best = sorted(scores, key=lambda key: (-scores[key], key))[: query.limit]
            items = [
                ContextItem(
                    source_type="document_chunk",
                    source_id=str(chunk.document_id),
                    document_id=chunk.document_id,
                    chunk_id=chunk.id,
                    text=chunk.text,
                    title=chunk.document.filename,
                    locator=chunk.locator,
                    score=scores[chunk.id],
                )
                for chunk in (chunks[key] for key in best)
            ]
        logger.info(
            "Retrieval finished lexical=%d semantic=%d returned=%d latency_ms=%.1f",
            len(keyword),
            len(semantic),
            len(items),
            (perf_counter() - started) * 1000,
        )
        return ContextBundle(items=items, retrieval_errors=errors)


SQLiteRetrievalAdapter = PostgreSQLRetrievalAdapter
