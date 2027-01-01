import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from time import perf_counter
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import BackgroundTasks, Depends, FastAPI, Header, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from ori_intelligence import AssistantEngine, DeterministicAssistantEngine, GeminiRAGAssistantEngine
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import RequestResponseEndpoint

import ori_api.repositories.document as doc_repo
from ori_api.adapters.context import PostgreSQLContextAdapter
from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter, SQLiteRetrievalAdapter
from ori_api.adapters.storage import MAX_UPLOAD_BYTES
from ori_api.config import get_settings
from ori_api.database import SessionLocal, get_session, initialize_database
from ori_api.errors import ApiError, api_error_handler, validation_error_handler
from ori_api.evaluation.routes import router as evaluation_router
from ori_api.identity import Identity, get_identity
from ori_api.schemas import (
    ConversationCreate,
    ConversationDetail,
    ConversationSummary,
    DocumentChunkResponse,
    DocumentSummary,
    DocumentUploadCreate,
    DocumentUploadResponse,
    ErrorEnvelope,
    GoalCreateRequest,
    GoalResponse,
    GoalStatus,
    GoalUpdateRequest,
    NoteCreateRequest,
    NoteResponse,
    NoteUpdateRequest,
    ReminderCreateRequest,
    ReminderResponse,
    ReminderStatus,
    ReminderUpdateRequest,
    StreamEventEnvelope,
    TaskCreateRequest,
    TaskResponse,
    TaskStatus,
    TaskUpdateRequest,
    TurnCreate,
    TurnResponse,
)
from ori_api.services import (
    complete_document_upload,
    create_conversation,
    create_goal,
    create_note,
    create_reminder,
    create_task,
    create_turn,
    delete_conversation,
    delete_goal,
    delete_note,
    delete_reminder,
    delete_task,
    event_cursor,
    events_after,
    get_conversation,
    get_goal,
    get_note,
    get_reminder,
    get_task,
    get_turn,
    initiate_document_upload,
    list_conversations,
    list_goals,
    list_notes,
    list_reminders,
    list_tasks,
    process_turn,
    stream_event,
    update_goal,
    update_note,
    update_reminder,
    update_task,
)
from ori_api.services.conversation import _user_for_subject
from ori_api.services.document import purge_document, store_document_upload
from ori_api.services.embedding import get_embedding_provider
from ori_api.voice_routes import router as voice_router

logger = logging.getLogger(__name__)


class EventStreamResponse(StreamingResponse):
    media_type = "text/event-stream"


def get_assistant_engine(
    identity: Annotated[Identity, Depends(get_identity)],
    session: Annotated[Session, Depends(get_session)],
) -> AssistantEngine:
    settings = get_settings()
    api_key = settings.gemini_api_key
    if api_key and settings.env != "test":
        user = _user_for_subject(session, identity.subject)
        embedder = get_embedding_provider(settings)
        retrieval_adapter = (
            SQLiteRetrievalAdapter
            if settings.database_provider == "sqlite"
            else PostgreSQLRetrievalAdapter
        )
        retrieval_port = retrieval_adapter(
            session_factory=SessionLocal,
            user_id=user.id,
            embedding_provider=embedder,
        )
        context_port = PostgreSQLContextAdapter(
            session_factory=SessionLocal,
            user_id=user.id,
            retrieval_port=retrieval_port,
        )
        return GeminiRAGAssistantEngine(
            api_key=api_key.get_secret_value(),
            retrieval_port=retrieval_port,
            context_port=context_port,
        )
    if settings.env == "production":
        raise ApiError(503, "model_unavailable", "The production model is unavailable.")
    return DeterministicAssistantEngine()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.validate_runtime()
    initialize_database()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title="ORI API",
        version="0.1.0",
        description="Milestone 0 application boundary for ORI.",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            settings.web_origin,
            settings.web_origin.replace("127.0.0.1", "localhost"),
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_exception_handler(ApiError, api_error_handler)  # type: ignore[arg-type]
    application.add_exception_handler(RequestValidationError, validation_error_handler)  # type: ignore[arg-type]
    application.include_router(voice_router)
    application.include_router(evaluation_router)

    @application.middleware("http")
    async def add_request_id(request: Request, call_next: RequestResponseEndpoint) -> Response:
        started = perf_counter()
        request.state.request_id = str(uuid4())
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers["Cache-Control"] = "no-store"
        logger.info(
            "Request finished request_id=%s method=%s status=%s latency_ms=%.1f",
            request.state.request_id,
            request.method,
            response.status_code,
            (perf_counter() - started) * 1000,
        )
        return response

    @application.get("/health", tags=["operations"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @application.get("/ready", tags=["operations"], responses={503: {"model": ErrorEnvelope}})
    def readiness() -> dict[str, str]:
        try:
            with SessionLocal() as session:
                session.execute(text("SELECT 1 FROM alembic_version"))
                session.execute(text("SELECT '[1]'::vector"))
        except SQLAlchemyError as error:
            raise ApiError(503, "database_unavailable", "Database is not ready.") from error
        return {"status": "ready"}

    @application.post(
        "/v1/conversations",
        response_model=ConversationSummary,
        status_code=status.HTTP_201_CREATED,
        responses={422: {"model": ErrorEnvelope}},
        tags=["conversations"],
    )
    def post_conversation(
        body: ConversationCreate,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ConversationSummary:
        return ConversationSummary.model_validate(
            create_conversation(session, identity.subject, body.title)
        )

    @application.get(
        "/v1/conversations",
        response_model=list[ConversationSummary],
        tags=["conversations"],
    )
    def get_conversations(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> list[ConversationSummary]:
        return [
            ConversationSummary.model_validate(conversation)
            for conversation in list_conversations(session, identity.subject)
        ]

    @application.get(
        "/v1/conversations/{conversation_id}",
        response_model=ConversationDetail,
        responses={404: {"model": ErrorEnvelope}},
        tags=["conversations"],
    )
    def get_conversation_by_id(
        conversation_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ConversationDetail:
        return ConversationDetail.model_validate(
            get_conversation(session, identity.subject, conversation_id)
        )

    @application.delete(
        "/v1/conversations/{conversation_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        responses={404: {"model": ErrorEnvelope}},
        tags=["conversations"],
    )
    def delete_conversation_by_id(
        conversation_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> Response:
        delete_conversation(session, identity.subject, conversation_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @application.post(
        "/v1/conversations/{conversation_id}/turns",
        response_model=TurnResponse,
        status_code=status.HTTP_202_ACCEPTED,
        responses={
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
            422: {"model": ErrorEnvelope},
        },
        tags=["turns"],
    )
    def post_turn(
        conversation_id: UUID,
        body: TurnCreate,
        background_tasks: BackgroundTasks,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
        idempotency_key: Annotated[
            str,
            Header(alias="Idempotency-Key", min_length=8, max_length=200),
        ],
        engine: Annotated[AssistantEngine, Depends(get_assistant_engine)],
        x_user_timezone: Annotated[
            str | None,
            Header(alias="X-User-Timezone"),
        ] = None,
    ) -> TurnResponse:
        turn, created = create_turn(
            session,
            identity.subject,
            conversation_id,
            body.content,
            idempotency_key,
        )
        if created:
            background_tasks.add_task(
                process_turn,
                turn.id,
                engine,
                x_user_timezone,
                body.attachments,
            )
        return TurnResponse.model_validate(turn)

    @application.get(
        "/v1/turns/{turn_id}",
        response_model=TurnResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["turns"],
    )
    def get_turn_by_id(
        turn_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> TurnResponse:
        return TurnResponse.model_validate(get_turn(session, identity.subject, turn_id))

    @application.get(
        "/v1/turns/{turn_id}/events",
        response_class=EventStreamResponse,
        responses={
            200: {
                "model": StreamEventEnvelope,
                "description": "Versioned events encoded as text/event-stream frames.",
            },
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
        },
        tags=["turns"],
    )
    async def get_turn_events(
        turn_id: UUID,
        request: Request,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session, scope="function")],
        last_event_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
    ) -> StreamingResponse:
        get_turn(session, identity.subject, turn_id)
        cursor = 0
        if last_event_id is not None:
            try:
                cursor_id = UUID(last_event_id)
            except ValueError as exc:
                raise ApiError(
                    409,
                    "event_cursor_invalid",
                    "The event cursor is not a valid identifier.",
                ) from exc
            cursor = event_cursor(session, turn_id, cursor_id)

        async def event_stream() -> AsyncIterator[str]:
            current = cursor
            last_sent = perf_counter()
            yield "retry: 1000\n\n"
            while True:
                if await request.is_disconnected():
                    return
                with SessionLocal() as event_session:
                    try:
                        turn = get_turn(event_session, identity.subject, turn_id)
                    except ApiError:
                        return
                    events = [
                        stream_event(row) for row in events_after(event_session, turn_id, current)
                    ]
                for public_event in events:
                    current = public_event.sequence
                    last_sent = perf_counter()
                    yield (
                        f"id: {public_event.event_id}\n"
                        f"event: {public_event.event_type}\n"
                        f"data: {public_event.model_dump_json()}\n\n"
                    )
                if turn.state in {"completed", "failed"} and not events:
                    return
                if perf_counter() - last_sent >= 15:
                    yield ": heartbeat\n\n"
                    last_sent = perf_counter()
                await asyncio.sleep(0.05)

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @application.post(
        "/v1/document-uploads",
        response_model=DocumentUploadResponse,
        status_code=status.HTTP_201_CREATED,
        tags=["documents"],
    )
    def post_document_upload(
        body: DocumentUploadCreate,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> DocumentUploadResponse:
        doc, upload_url = initiate_document_upload(session, identity.subject, body.filename)
        return DocumentUploadResponse(document_id=doc.id, upload_url=upload_url)

    @application.post(
        "/v1/documents/{document_id}/complete",
        response_model=DocumentSummary,
        tags=["documents"],
    )
    def post_document_complete(
        document_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> DocumentSummary:
        doc = complete_document_upload(session, identity.subject, document_id)
        return DocumentSummary.model_validate(doc)

    @application.get(
        "/v1/documents",
        response_model=list[DocumentSummary],
        tags=["documents"],
    )
    def get_documents(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> list[DocumentSummary]:
        user = _user_for_subject(session, identity.subject)
        docs = doc_repo.list_documents(session, user.id)
        return [DocumentSummary.model_validate(d) for d in docs]

    @application.get(
        "/v1/documents/{document_id}",
        response_model=DocumentSummary,
        tags=["documents"],
    )
    def get_document_by_id(
        document_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> DocumentSummary:
        user = _user_for_subject(session, identity.subject)
        doc = doc_repo.get_document(session, user.id, document_id)
        return DocumentSummary.model_validate(doc)

    @application.get(
        "/v1/documents/{document_id}/chunks/{chunk_id}",
        response_model=DocumentChunkResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["documents"],
    )
    def get_document_chunk_by_id(
        document_id: UUID,
        chunk_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> DocumentChunkResponse:
        user = _user_for_subject(session, identity.subject)
        chunk = doc_repo.get_chunk(session, user.id, document_id, chunk_id)
        return DocumentChunkResponse.model_validate(chunk)

    @application.delete(
        "/v1/documents/{document_id}",
        response_model=DocumentSummary,
        tags=["documents"],
    )
    def delete_document_by_id(
        document_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> DocumentSummary:
        user = _user_for_subject(session, identity.subject)
        doc = doc_repo.delete_document(session, user.id, document_id)
        summary = DocumentSummary.model_validate(doc)
        purge_document(session, document_id)
        return summary

    @application.put(
        "/v1/documents/local-upload/{blob_key}",
        status_code=status.HTTP_200_OK,
        responses={
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
            410: {"model": ErrorEnvelope},
            413: {"model": ErrorEnvelope},
            415: {"model": ErrorEnvelope},
            422: {"model": ErrorEnvelope},
        },
        tags=["documents"],
    )
    async def put_local_upload(
        blob_key: str,
        request: Request,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> dict[str, str]:
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_UPLOAD_BYTES:
                raise ApiError(413, "upload_too_large", "Files must be 20 MiB or smaller.")
            content.extend(chunk)
        await run_in_threadpool(
            store_document_upload, session, identity.subject, blob_key, bytes(content)
        )
        return {"status": "ok"}

    @application.post(
        "/v1/goals",
        response_model=GoalResponse,
        status_code=status.HTTP_201_CREATED,
        responses={422: {"model": ErrorEnvelope}},
        tags=["goals"],
    )
    def post_goal(
        body: GoalCreateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> GoalResponse:
        return GoalResponse.model_validate(create_goal(session, identity.subject, body))

    @application.get(
        "/v1/goals",
        response_model=list[GoalResponse],
        tags=["goals"],
    )
    def get_goals(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
        status: GoalStatus | None = None,
    ) -> list[GoalResponse]:
        return [
            GoalResponse.model_validate(goal)
            for goal in list_goals(session, identity.subject, status=status)
        ]

    @application.get(
        "/v1/goals/{goal_id}",
        response_model=GoalResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["goals"],
    )
    def get_goal_by_id(
        goal_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> GoalResponse:
        return GoalResponse.model_validate(get_goal(session, identity.subject, goal_id))

    @application.patch(
        "/v1/goals/{goal_id}",
        response_model=GoalResponse,
        responses={404: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
        tags=["goals"],
    )
    def patch_goal(
        goal_id: UUID,
        body: GoalUpdateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> GoalResponse:
        return GoalResponse.model_validate(update_goal(session, identity.subject, goal_id, body))

    @application.delete(
        "/v1/goals/{goal_id}",
        response_model=GoalResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["goals"],
    )
    def delete_goal_by_id(
        goal_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> GoalResponse:
        return GoalResponse.model_validate(delete_goal(session, identity.subject, goal_id))

    @application.post(
        "/v1/tasks",
        response_model=TaskResponse,
        status_code=status.HTTP_201_CREATED,
        responses={404: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
        tags=["tasks"],
    )
    def post_task(
        body: TaskCreateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> TaskResponse:
        return TaskResponse.model_validate(create_task(session, identity.subject, body))

    @application.get(
        "/v1/tasks",
        response_model=list[TaskResponse],
        tags=["tasks"],
    )
    def get_tasks(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
        status: TaskStatus | None = None,
        goal_id: UUID | None = None,
    ) -> list[TaskResponse]:
        return [
            TaskResponse.model_validate(task)
            for task in list_tasks(session, identity.subject, status=status, goal_id=goal_id)
        ]

    @application.get(
        "/v1/tasks/{task_id}",
        response_model=TaskResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["tasks"],
    )
    def get_task_by_id(
        task_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> TaskResponse:
        return TaskResponse.model_validate(get_task(session, identity.subject, task_id))

    @application.patch(
        "/v1/tasks/{task_id}",
        response_model=TaskResponse,
        responses={404: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
        tags=["tasks"],
    )
    def patch_task(
        task_id: UUID,
        body: TaskUpdateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> TaskResponse:
        return TaskResponse.model_validate(update_task(session, identity.subject, task_id, body))

    @application.delete(
        "/v1/tasks/{task_id}",
        response_model=TaskResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["tasks"],
    )
    def delete_task_by_id(
        task_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> TaskResponse:
        return TaskResponse.model_validate(delete_task(session, identity.subject, task_id))

    @application.post(
        "/v1/notes",
        response_model=NoteResponse,
        status_code=status.HTTP_201_CREATED,
        responses={422: {"model": ErrorEnvelope}},
        tags=["notes"],
    )
    def post_note(
        body: NoteCreateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> NoteResponse:
        return NoteResponse.model_validate(create_note(session, identity.subject, body))

    @application.get(
        "/v1/notes",
        response_model=list[NoteResponse],
        tags=["notes"],
    )
    def get_notes(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> list[NoteResponse]:
        return [NoteResponse.model_validate(note) for note in list_notes(session, identity.subject)]

    @application.get(
        "/v1/notes/{note_id}",
        response_model=NoteResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["notes"],
    )
    def get_note_by_id(
        note_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> NoteResponse:
        return NoteResponse.model_validate(get_note(session, identity.subject, note_id))

    @application.patch(
        "/v1/notes/{note_id}",
        response_model=NoteResponse,
        responses={404: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
        tags=["notes"],
    )
    def patch_note(
        note_id: UUID,
        body: NoteUpdateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> NoteResponse:
        return NoteResponse.model_validate(update_note(session, identity.subject, note_id, body))

    @application.delete(
        "/v1/notes/{note_id}",
        response_model=NoteResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["notes"],
    )
    def delete_note_by_id(
        note_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> NoteResponse:
        return NoteResponse.model_validate(delete_note(session, identity.subject, note_id))

    @application.post(
        "/v1/reminders",
        response_model=ReminderResponse,
        status_code=status.HTTP_201_CREATED,
        responses={422: {"model": ErrorEnvelope}},
        tags=["reminders"],
    )
    def post_reminder(
        body: ReminderCreateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ReminderResponse:
        return ReminderResponse.model_validate(create_reminder(session, identity.subject, body))

    @application.get(
        "/v1/reminders",
        response_model=list[ReminderResponse],
        tags=["reminders"],
    )
    def get_reminders(
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
        status: ReminderStatus | None = None,
    ) -> list[ReminderResponse]:
        return [
            ReminderResponse.model_validate(reminder)
            for reminder in list_reminders(session, identity.subject, status=status)
        ]

    @application.get(
        "/v1/reminders/{reminder_id}",
        response_model=ReminderResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["reminders"],
    )
    def get_reminder_by_id(
        reminder_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ReminderResponse:
        return ReminderResponse.model_validate(get_reminder(session, identity.subject, reminder_id))

    @application.patch(
        "/v1/reminders/{reminder_id}",
        response_model=ReminderResponse,
        responses={
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
            422: {"model": ErrorEnvelope},
        },
        tags=["reminders"],
    )
    def patch_reminder(
        reminder_id: UUID,
        body: ReminderUpdateRequest,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ReminderResponse:
        return ReminderResponse.model_validate(
            update_reminder(session, identity.subject, reminder_id, body)
        )

    @application.delete(
        "/v1/reminders/{reminder_id}",
        response_model=ReminderResponse,
        responses={404: {"model": ErrorEnvelope}},
        tags=["reminders"],
    )
    def delete_reminder_by_id(
        reminder_id: UUID,
        identity: Annotated[Identity, Depends(get_identity)],
        session: Annotated[Session, Depends(get_session)],
    ) -> ReminderResponse:
        return ReminderResponse.model_validate(
            delete_reminder(session, identity.subject, reminder_id)
        )

    openapi_schema = application.openapi()
    stream_response = openapi_schema["paths"]["/v1/turns/{turn_id}/events"]["get"]["responses"][
        "200"
    ]
    stream_response["content"] = {
        "text/event-stream": {
            "schema": {
                "type": "string",
                "x-event-schema": {"$ref": "#/components/schemas/StreamEventEnvelope"},
            }
        }
    }
    application.openapi_schema = openapi_schema
    return application


app = create_app()
