"""Retrieval boundary interface for RAG."""

from typing import Protocol

from ori_intelligence.models import ContextBundle, RetrievalQuery


class RetrievalPort(Protocol):
    """Protocol defining the document retrieval search port."""

    def search(self, query: RetrievalQuery) -> ContextBundle:
        """Perform a semantic and/or keyword search for the given query."""
        ...
