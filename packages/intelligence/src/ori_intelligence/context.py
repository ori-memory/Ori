"""Context boundary interface for multi-source context assembly."""

from typing import Protocol

from ori_intelligence.models import ContextBundle, ContextRequirements


class ContextPort(Protocol):
    """Protocol defining the context assembly port."""

    def assemble_context(
        self,
        query_text: str,
        requirements: ContextRequirements,
        user_timezone: str | None = None,
    ) -> ContextBundle:
        """Deterministically assemble personal state and document knowledge
        based on requirements.
        """
        ...
