"""PostgreSQL context adapter implementing the ContextPort protocol for M3.6."""

from uuid import UUID

from ori_api.services.context_assembler import ContextAssembler
from ori_intelligence.models import ContextBundle, ContextRequirements
from ori_intelligence.retrieval import RetrievalPort
from sqlalchemy.orm import Session, sessionmaker


class PostgreSQLContextAdapter:
    """Assembles personal state and document chunks via short-lived DB sessions."""

    def __init__(
        self,
        session_factory: sessionmaker[Session] | type[Session],
        user_id: UUID,
        retrieval_port: RetrievalPort | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.user_id = user_id
        self.retrieval_port = retrieval_port

    def assemble_context(
        self,
        query_text: str,
        requirements: ContextRequirements,
        user_timezone: str | None = None,
    ) -> ContextBundle:
        with self.session_factory() as session:
            assembler = ContextAssembler(
                session=session,
                user_id=self.user_id,
                retrieval_port=self.retrieval_port,
            )
            return assembler.assemble(
                query_text=query_text,
                requirements=requirements,
                user_timezone=user_timezone,
            )
