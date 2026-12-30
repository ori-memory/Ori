from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session

import ori_api.repositories.reminder as reminder_repo
from ori_api.errors import ApiError
from ori_api.models import Reminder
from ori_api.schemas import ReminderCreateRequest, ReminderUpdateRequest
from ori_api.services.conversation import _user_for_subject


def create_reminder(
    session: Session,
    subject: str,
    request: ReminderCreateRequest,
    *,
    commit: bool = True,
) -> Reminder:
    user = _user_for_subject(session, subject)
    return reminder_repo.create_reminder(
        session=session,
        user_id=user.id,
        title=request.title,
        remind_at=request.remind_at,
        description=request.description,
        goal_id=request.goal_id,
        task_id=request.task_id,
        commit=commit,
    )


def get_reminder(session: Session, subject: str, reminder_id: UUID) -> Reminder:
    user = _user_for_subject(session, subject)
    return reminder_repo.get_reminder(session=session, user_id=user.id, reminder_id=reminder_id)


def list_reminders(
    session: Session,
    subject: str,
    status: str | None = None,
) -> list[Reminder]:
    user = _user_for_subject(session, subject)
    # Sweep due reminders for this user on-demand to guarantee fresh state
    reminder_repo.sweep_user_due_reminders(session=session, user_id=user.id)
    return reminder_repo.list_reminders(session=session, user_id=user.id, status=status)


def update_reminder(
    session: Session,
    subject: str,
    reminder_id: UUID,
    request: ReminderUpdateRequest,
) -> Reminder:
    user = _user_for_subject(session, subject)
    current_reminder = reminder_repo.get_reminder(
        session=session, user_id=user.id, reminder_id=reminder_id
    )

    updates = request.model_dump(exclude_unset=True)

    # Validate status transitions if status update requested
    if "status" in updates:
        target_status = updates["status"]
        if target_status == "dismissed":
            if current_reminder.status not in ("pending", "triggered"):
                raise ApiError(
                    409,
                    "invalid_status_transition",
                    f"Cannot dismiss reminder with status '{current_reminder.status}'.",
                )
            updates["dismissed_at"] = datetime.now(UTC)
        elif target_status == "cancelled":
            if current_reminder.status != "pending":
                raise ApiError(
                    409,
                    "invalid_status_transition",
                    f"Cannot cancel reminder with status '{current_reminder.status}'.",
                )

    # Rescheduling logic: if remind_at is updated
    if "remind_at" in updates and updates["remind_at"] is not None:
        new_remind_at = updates["remind_at"]
        now = datetime.now(UTC)
        if new_remind_at > now:
            # Rescheduled to future: reset to pending
            updates["status"] = "pending"
            updates["triggered_at"] = None
            updates["dismissed_at"] = None

    return reminder_repo.update_reminder(
        session=session,
        user_id=user.id,
        reminder_id=reminder_id,
        updates=updates,
    )


def delete_reminder(session: Session, subject: str, reminder_id: UUID) -> Reminder:
    user = _user_for_subject(session, subject)
    return reminder_repo.delete_reminder(session=session, user_id=user.id, reminder_id=reminder_id)
