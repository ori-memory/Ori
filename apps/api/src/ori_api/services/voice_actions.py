"""Owner-bound voice action previews and atomic confirmation receipts."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import UUID, uuid4

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ori_api.errors import ApiError
from ori_api.models import User, VoiceAction
from ori_api.schemas import (
    GoalCreateRequest,
    NoteCreateRequest,
    ReminderCreateRequest,
    TaskCreateRequest,
)
from ori_api.services.conversation import _user_for_subject
from ori_api.services.goal import create_goal, get_goal
from ori_api.services.note import create_note
from ori_api.services.reminder import create_reminder
from ori_api.services.task import create_task
from ori_api.voice_models import (
    VoiceActionInput,
    VoiceActionKind,
    VoiceActionPreview,
    VoiceActionResult,
    VoiceGoalAction,
    VoiceNoteAction,
    VoiceReminderAction,
    VoiceTaskAction,
)

CONFIRM_WINDOW = timedelta(minutes=2)
RECEIPT_WINDOW = timedelta(hours=24)
MAX_PENDING = 8
action_adapter: TypeAdapter[VoiceActionInput] = TypeAdapter(VoiceActionInput)
kind_adapter: TypeAdapter[VoiceActionKind] = TypeAdapter(VoiceActionKind)


def preview_action(
    session: Session, subject: str, request_id: UUID, data: VoiceActionInput
) -> VoiceActionPreview:
    if isinstance(data, VoiceReminderAction) and data.when <= datetime.now(UTC):
        raise ApiError(422, "voice_invalid_time", "Choose a reminder time in the future.")
    # Unlinked task retries keep their original fingerprint across this additive contract change.
    excluded = {"goal_id"} if isinstance(data, VoiceTaskAction) and data.goal_id is None else None
    payload = data.model_dump(mode="json", exclude=excluded)
    fingerprint = sha256(data.model_dump_json(exclude=excluded).encode()).hexdigest()
    user = _user_for_subject(session, subject)
    # Serialize pending-count checks and retries for this owner. NO KEY UPDATE
    # remains compatible with foreign key checks by an in-flight confirmation.
    session.execute(select(User.id).where(User.id == user.id).with_for_update(key_share=True))
    row = session.scalar(
        select(VoiceAction).where(
            VoiceAction.user_id == user.id, VoiceAction.request_id == request_id
        )
    )
    now = datetime.now(UTC)
    if row is not None:
        if row.fingerprint != fingerprint:
            raise ApiError(
                409, "voice_action_key_conflict", "Use a new request for the changed action."
            )
        if row.status != "pending" or row.expires_at <= now:
            raise ApiError(409, "voice_action_closed", "Start a new preview for this action.")
    else:
        if isinstance(data, VoiceTaskAction) and data.goal_id is not None:
            get_goal(session, subject, data.goal_id)
        pending = (
            session.scalar(
                select(func.count())
                .select_from(VoiceAction)
                .where(
                    VoiceAction.user_id == user.id,
                    VoiceAction.status == "pending",
                    VoiceAction.expires_at > now,
                )
            )
            or 0
        )
        if pending >= MAX_PENDING:
            raise ApiError(
                429, "voice_pending_limit", "Cancel or finish a pending voice action first."
            )
        row = VoiceAction(
            id=uuid4(),
            user_id=user.id,
            request_id=request_id,
            kind=data.kind,
            payload=payload,
            fingerprint=fingerprint,
            status="pending",
            expires_at=now + CONFIRM_WINDOW,
        )
        session.add(row)
    result = VoiceActionPreview(id=row.id, expires_at=row.expires_at, **payload)
    session.commit()
    return result


def locked_action(session: Session, subject: str, action_id: UUID) -> VoiceAction:
    row = session.scalar(
        select(VoiceAction)
        .join(User, User.id == VoiceAction.user_id)
        .where(VoiceAction.id == action_id, User.external_subject == subject)
        .with_for_update(of=VoiceAction)
    )
    if row is None:
        raise ApiError(404, "voice_action_not_found", "The voice action was not found.")
    return row


def create_record(session: Session, subject: str, action: VoiceActionInput) -> UUID:
    if isinstance(action, VoiceTaskAction):
        return create_task(
            session,
            subject,
            TaskCreateRequest(
                title=action.title,
                description=action.description,
                due_at=action.when,
                goal_id=action.goal_id,
            ),
            commit=False,
        ).id
    if isinstance(action, VoiceGoalAction):
        return create_goal(
            session,
            subject,
            GoalCreateRequest(
                title=action.title, description=action.description, deadline=action.when
            ),
            commit=False,
        ).id
    if isinstance(action, VoiceNoteAction):
        return create_note(
            session,
            subject,
            NoteCreateRequest(title=action.title, content=action.content),
            commit=False,
        ).id
    if action.when <= datetime.now(UTC):
        raise ApiError(422, "voice_invalid_time", "Choose a reminder time in the future.")
    return create_reminder(
        session,
        subject,
        ReminderCreateRequest(
            title=action.title, description=action.description, remind_at=action.when
        ),
        commit=False,
    ).id


def confirm_action(session: Session, subject: str, action_id: UUID) -> VoiceActionResult:
    try:
        # Bound waiting for the receipt lock as well as the write itself.
        session.execute(select(func.set_config("statement_timeout", "5000", True)))
        row = locked_action(session, subject, action_id)
        kind = kind_adapter.validate_python(row.kind)
        if row.status == "confirmed" and row.record_id is not None:
            return VoiceActionResult(id=row.id, kind=kind, record_id=row.record_id)
        if row.status != "pending" or row.expires_at <= datetime.now(UTC) or row.payload is None:
            raise ApiError(409, "voice_action_closed", "The preview was cancelled or expired.")
        record_id = create_record(session, subject, action_adapter.validate_python(row.payload))
        row.record_id = record_id
        row.status = "confirmed"
        row.payload = None
        session.commit()
    except ValidationError as error:
        raise ApiError(
            422, "voice_invalid_action", "The action no longer passes validation."
        ) from error
    except SQLAlchemyError as error:
        raise ApiError(
            503, "voice_action_unavailable", "The action could not be confirmed. Try again."
        ) from error
    return VoiceActionResult(id=row.id, kind=kind, record_id=record_id)


def cancel_action(session: Session, subject: str, action_id: UUID) -> None:
    row = locked_action(session, subject, action_id)
    if row.status == "confirmed":
        raise ApiError(409, "voice_action_completed", "The action was already confirmed.")
    if row.status == "pending" or row.payload is not None:
        row.status = "cancelled"
        row.payload = None
        session.commit()


def purge_voice_actions(session: Session) -> None:
    now = datetime.now(UTC)
    session.execute(
        update(VoiceAction)
        .where(VoiceAction.expires_at <= now, VoiceAction.status == "pending")
        .values(payload=None, status="expired")
    )
    session.execute(delete(VoiceAction).where(VoiceAction.expires_at < now - RECEIPT_WINDOW))
    session.commit()
