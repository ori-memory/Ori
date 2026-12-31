import asyncio
import logging
from collections.abc import Sequence
from uuid import UUID, uuid4

from ori_intelligence import (
    AssistantEngine,
    Citation,
    ConversationContextMessage,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineFailedEvent,
    TurnRequest,
)
from ori_intelligence.models import AttachmentInput
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from ori_api.config import get_settings
from ori_api.database import SessionLocal
from ori_api.errors import ApiError
from ori_api.models import Conversation, Message, Turn, TurnEvent, User
from ori_api.schemas import (
    AssistantCitationPayload,
    AssistantDeltaPayload,
    StreamEvent,
    TurnAttachmentCreate,
    TurnCompletedPayload,
    TurnFailedPayload,
    TurnStartedPayload,
    stream_event_adapter,
)

logger = logging.getLogger(__name__)


def _user_for_subject_unlocked(session: Session, subject: str) -> User:
    user = session.scalar(select(User).where(User.external_subject == subject))
    if user is not None:
        return user
    if get_settings().database_provider == "postgresql":
        session.execute(
            insert(User)
            .values(id=uuid4(), external_subject=subject)
            .on_conflict_do_nothing(index_elements=[User.external_subject])
        )
    else:
        session.add(User(id=uuid4(), external_subject=subject))
        session.flush()
    return session.scalars(select(User).where(User.external_subject == subject)).one()


def _user_for_subject(session: Session, subject: str) -> User:
    if get_settings().database_provider == "sqlite":
        from ori_api.database import sqlite_write_lock

        with sqlite_write_lock:
            return _user_for_subject_unlocked(session, subject)
    return _user_for_subject_unlocked(session, subject)


def create_conversation(session: Session, subject: str, title: str) -> Conversation:
    user = _user_for_subject(session, subject)
    conversation = Conversation(id=uuid4(), user_id=user.id, title=title)
    session.add(conversation)
    session.commit()
    session.refresh(conversation)
    return conversation


def list_conversations(session: Session, subject: str) -> Sequence[Conversation]:
    return session.scalars(
        select(Conversation)
        .join(User, User.id == Conversation.user_id)
        .where(User.external_subject == subject)
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
    ).all()


def get_conversation(session: Session, subject: str, conversation_id: UUID) -> Conversation:
    conversation = session.scalar(
        select(Conversation)
        .join(User, User.id == Conversation.user_id)
        .where(Conversation.id == conversation_id, User.external_subject == subject)
        .options(selectinload(Conversation.messages))
    )
    if conversation is None:
        raise ApiError(404, "conversation_not_found", "The conversation was not found.")
    conversation.messages.sort(key=lambda message: message.sequence)
    return conversation


def delete_conversation(session: Session, subject: str, conversation_id: UUID) -> None:
    user = _user_for_subject(session, subject)
    conversation = session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id, Conversation.user_id == user.id
        )
    )
    if conversation is None:
        raise ApiError(404, "conversation_not_found", "The conversation was not found.")
    session.execute(delete(Turn).where(Turn.conversation_id == conversation.id))
    session.delete(conversation)
    session.commit()


def _create_turn_unlocked(
    session: Session,
    subject: str,
    conversation_id: UUID,
    content: str,
    idempotency_key: str,
) -> tuple[Turn, bool]:
    user = _user_for_subject(session, subject)
    # Keys are scoped to the user, including across conversations. Serialize only
    # the short creation transaction. Model execution starts after commit.
    session.execute(select(User.id).where(User.id == user.id).with_for_update())
    existing = session.scalar(
        select(Turn).where(
            Turn.user_id == user.id,
            Turn.idempotency_key == idempotency_key,
        )
    )
    if existing is not None:
        original = session.get(Message, existing.user_message_id)
        if (
            existing.conversation_id != conversation_id
            or original is None
            or original.content != content
        ):
            raise ApiError(
                409, "idempotency_conflict", "This key already identifies a different turn."
            )
        session.commit()
        return existing, False

    conversation = session.scalar(
        select(Conversation)
        .where(Conversation.id == conversation_id, Conversation.user_id == user.id)
        .with_for_update()
    )
    if conversation is None:
        session.rollback()
        raise ApiError(404, "conversation_not_found", "The conversation was not found.")

    if conversation.title in ("New conversation", "New Conversation"):
        first_line = content.strip().split("\n")[0].strip()
        if first_line:
            conversation.title = first_line[:40].strip()

    user_message = Message(
        id=uuid4(),
        conversation_id=conversation.id,
        user_id=user.id,
        role="user",
        content=content,
        sequence=conversation.next_message_sequence,
    )
    conversation.next_message_sequence += 1
    session.add(user_message)
    session.flush()

    turn = Turn(
        id=uuid4(),
        conversation_id=conversation.id,
        user_id=user.id,
        user_message_id=user_message.id,
        idempotency_key=idempotency_key,
        state="running",
        next_event_sequence=2,
    )
    session.add(turn)
    session.flush()
    started = TurnEvent(
        id=uuid4(),
        turn_id=turn.id,
        user_id=user.id,
        sequence=1,
        event_type="turn.started",
        payload=TurnStartedPayload(user_message_id=user_message.id).model_dump(mode="json"),
    )
    session.add(started)
    session.commit()
    session.refresh(turn)
    return turn, True


def create_turn(
    session: Session,
    subject: str,
    conversation_id: UUID,
    content: str,
    idempotency_key: str,
) -> tuple[Turn, bool]:
    if get_settings().database_provider == "sqlite":
        from ori_api.database import sqlite_write_lock

        with sqlite_write_lock:
            return _create_turn_unlocked(
                session, subject, conversation_id, content, idempotency_key
            )
    return _create_turn_unlocked(session, subject, conversation_id, content, idempotency_key)


def get_turn(session: Session, subject: str, turn_id: UUID) -> Turn:
    turn = session.scalar(
        select(Turn)
        .join(User, User.id == Turn.user_id)
        .where(Turn.id == turn_id, User.external_subject == subject)
    )
    if turn is None:
        raise ApiError(404, "turn_not_found", "The turn was not found.")
    return turn


def event_cursor(session: Session, turn_id: UUID, event_id: UUID) -> int:
    sequence = session.scalar(
        select(TurnEvent.sequence).where(
            TurnEvent.turn_id == turn_id,
            TurnEvent.id == event_id,
        )
    )
    if sequence is None:
        raise ApiError(409, "event_cursor_invalid", "The event cursor is not valid for this turn.")
    return sequence


def events_after(session: Session, turn_id: UUID, sequence: int) -> Sequence[TurnEvent]:
    return session.scalars(
        select(TurnEvent)
        .where(TurnEvent.turn_id == turn_id, TurnEvent.sequence > sequence)
        .order_by(TurnEvent.sequence)
    ).all()


def stream_event(event: TurnEvent) -> StreamEvent:
    return stream_event_adapter.validate_python(
        {
            "schema_version": 1,
            "event_id": event.id,
            "event_type": event.event_type,
            "sequence": event.sequence,
            "occurred_at": event.occurred_at,
            "turn_id": event.turn_id,
            "payload": event.payload,
        }
    )


def _context_for_turn(session: Session, turn: Turn) -> list[ConversationContextMessage]:
    messages = list(
        session.scalars(
            select(Message)
            .where(
                Message.conversation_id == turn.conversation_id,
                Message.id != turn.user_message_id,
            )
            .order_by(Message.sequence.desc())
            .limit(24)
        ).all()
    )
    messages.reverse()
    return [
        ConversationContextMessage(role=message.role, content=message.content)  # type: ignore[arg-type]
        for message in messages
    ]


def _record_delta(turn_id: UUID, text: str) -> None:
    with SessionLocal() as session:
        turn = session.scalar(select(Turn).where(Turn.id == turn_id).with_for_update())
        if turn is None or turn.state in {"completed", "failed"}:
            return
        session.add(
            TurnEvent(
                id=uuid4(),
                turn_id=turn.id,
                user_id=turn.user_id,
                sequence=turn.next_event_sequence,
                event_type="assistant.delta",
                payload=AssistantDeltaPayload(text=text).model_dump(mode="json"),
            )
        )
        turn.next_event_sequence += 1
        session.commit()


def _record_completion(turn_id: UUID, answer: str, citations: list[Citation] | None = None) -> None:
    with SessionLocal() as session:
        turn = session.scalar(select(Turn).where(Turn.id == turn_id).with_for_update())
        if turn is None or turn.state in {"completed", "failed"}:
            return
        conversation = session.scalar(
            select(Conversation).where(Conversation.id == turn.conversation_id).with_for_update()
        )
        if conversation is None:
            raise RuntimeError("turn conversation disappeared")

        # Validate citations against user's documents and chunks
        valid_citations = []
        if citations:
            from ori_api.models import Document, DocumentChunk

            for cit in citations:
                doc_id = cit.document_id or cit.source_id
                doc_exists = session.scalar(
                    select(Document).where(
                        Document.id == doc_id,
                        Document.user_id == turn.user_id,
                        Document.status == "ready",
                    )
                )
                if doc_exists is None:
                    continue

                if cit.chunk_id is not None:
                    chunk_exists = session.scalar(
                        select(DocumentChunk).where(
                            DocumentChunk.id == cit.chunk_id,
                            DocumentChunk.document_id == doc_id,
                        )
                    )
                    if chunk_exists is None:
                        continue

                valid_citations.append(cit)

        citations_data = [
            {
                "source_id": str(cit.document_id or cit.source_id),
                "document_id": str(cit.document_id or cit.source_id),
                "chunk_id": str(cit.chunk_id) if cit.chunk_id else None,
                "start": cit.start,
                "end": cit.end,
            }
            for cit in valid_citations
        ]

        assistant_message = Message(
            id=uuid4(),
            conversation_id=conversation.id,
            user_id=turn.user_id,
            role="assistant",
            content=answer,
            sequence=conversation.next_message_sequence,
            citations=citations_data,
        )
        conversation.next_message_sequence += 1
        session.add(assistant_message)
        session.flush()
        turn.assistant_message_id = assistant_message.id
        turn.state = "completed"

        # Emit assistant.citation events first
        for cit in valid_citations:
            doc_id = cit.document_id or cit.source_id
            session.add(
                TurnEvent(
                    id=uuid4(),
                    turn_id=turn.id,
                    user_id=turn.user_id,
                    sequence=turn.next_event_sequence,
                    event_type="assistant.citation",
                    payload=AssistantCitationPayload(
                        source_id=doc_id,
                        document_id=doc_id,
                        chunk_id=cit.chunk_id,
                        start=cit.start,
                        end=cit.end,
                    ).model_dump(mode="json"),
                )
            )
            turn.next_event_sequence += 1

        # Emit turn.completed event
        session.add(
            TurnEvent(
                id=uuid4(),
                turn_id=turn.id,
                user_id=turn.user_id,
                sequence=turn.next_event_sequence,
                event_type="turn.completed",
                payload=TurnCompletedPayload(assistant_message_id=assistant_message.id).model_dump(
                    mode="json"
                ),
            )
        )
        turn.next_event_sequence += 1
        session.commit()


def _record_failure(turn_id: UUID, code: str, message: str, retryable: bool) -> None:
    with SessionLocal() as session:
        turn = session.scalar(select(Turn).where(Turn.id == turn_id).with_for_update())
        if turn is None or turn.state in {"completed", "failed"}:
            return
        turn.state = "failed"
        turn.error_code = code
        turn.error_message = message
        session.add(
            TurnEvent(
                id=uuid4(),
                turn_id=turn.id,
                user_id=turn.user_id,
                sequence=turn.next_event_sequence,
                event_type="turn.failed",
                payload=TurnFailedPayload(
                    code=code,
                    message=message,
                    retryable=retryable,
                ).model_dump(mode="json"),
            )
        )
        turn.next_event_sequence += 1
        session.commit()


_conversation_attachments: dict[UUID, list[AttachmentInput]] = {}


async def process_turn(
    turn_id: UUID,
    engine: AssistantEngine,
    user_timezone: str | None = None,
    attachments: Sequence[TurnAttachmentCreate] | None = None,
) -> None:
    try:
        with SessionLocal() as session:
            turn = session.get(Turn, turn_id)
            if turn is None or turn.state in {"completed", "failed"}:
                return
            user_message = session.get(Message, turn.user_message_id)
            if user_message is None:
                raise RuntimeError("turn user message disappeared")
            if attachments:
                existing = _conversation_attachments.get(turn.conversation_id, [])
                new_items = [
                    AttachmentInput(
                        filename=a.filename,
                        mime_type=a.mime_type,
                        data_base64=a.data_base64,
                    )
                    for a in attachments
                ]
                _conversation_attachments[turn.conversation_id] = (existing + new_items)[-5:]
            request = TurnRequest(
                turn_id=turn.id,
                conversation_id=turn.conversation_id,
                user_message_id=user_message.id,
                message=user_message.content,
                recent_context=_context_for_turn(session, turn),
                user_timezone=user_timezone,
                attachments=_conversation_attachments.get(turn.conversation_id, []),
            )

        async with asyncio.timeout(180):
            async for event in engine.run_turn(request):
                if isinstance(event, EngineDeltaEvent):
                    _record_delta(turn_id, event.text)
                elif isinstance(event, EngineCompletedEvent):
                    # If command is present, execute it deterministically
                    if event.result.command is not None:
                        with SessionLocal() as session:
                            user = session.get(User, turn.user_id)
                            if user is None:
                                raise RuntimeError("user disappeared")
                            from ori_api.services.command_executor import execute_command

                            _success, confirmation_message = execute_command(
                                session=session,
                                subject=user.external_subject,
                                command=event.result.command,
                                user_timezone=user_timezone,
                            )
                        _record_completion(turn_id, confirmation_message, event.result.citations)
                    else:
                        _record_completion(turn_id, event.result.answer, event.result.citations)
                    return
                elif isinstance(event, EngineFailedEvent):
                    _record_failure(
                        turn_id,
                        event.error.code,
                        event.error.message,
                        event.error.retryable,
                    )
                    return
        _record_failure(turn_id, "engine_incomplete", "The engine ended without a result.", False)
    except TimeoutError:
        _record_failure(turn_id, "model_timeout", "The model response timed out.", True)
    except Exception as error:
        logger.warning("Turn failed turn_id=%s error_type=%s", turn_id, type(error).__name__)
        _record_failure(turn_id, "internal_error", "The response could not be completed.", True)
