"""PostgreSQL pgvector retrieval adapter implementing the RetrievalPort protocol."""

from uuid import UUID

import ori_api.repositories.document as doc_repo
from ori_intelligence.models import (
    ContextBundle,
    ContextItem,
    RetrievalQuery,
)
from ori_intelligence.providers.embedding import EmbeddingProvider
from sqlalchemy.orm import Session, sessionmaker


class PostgreSQLRetrievalAdapter:
    """Retrieves document chunks using database vector similarity search."""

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
        # 1. Open a short-lived database session
        with self.session_factory() as session:
            # 2. Embed the query text
            query_vectors = self.embedding_provider.embed([query.query_text])
            if not query_vectors:
                return ContextBundle(items=[])

            query_vector = query_vectors[0]

            # 3. Perform cosine similarity search on database
            results = doc_repo.search_chunks(
                session=session,
                user_id=self.user_id,
                query_vector=query_vector,
                limit=query.limit,
            )

            # 4. Map results to ContextBundle model
            items = []
            for chunk, distance in results:
                items.append(
                    ContextItem(
                        source_type="document_chunk",
                        source_id=str(chunk.document_id),
                        document_id=chunk.document_id,
                        chunk_id=chunk.id,
                        text=chunk.text,
                        title=chunk.document.filename if chunk.document else "Untitled",
                        locator=chunk.locator,
                        score=float(1.0 - distance),
                    )
                )

            return ContextBundle(items=items)
