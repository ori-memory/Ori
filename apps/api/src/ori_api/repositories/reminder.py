from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.models import Reminder
from sqlalchemy import case, select, update
from sqlalchemy.orm import Session


def create_reminder(
    session: Session,
    user_id: UUID,
    title: str,
    remind_at: datetime,
    description: str | None = None,
    goal_id: UUID | None = None,
    task_id: UUID | None = None,
    *,
    commit: bool = True,
) -> Reminder:
    """Create a new reminder record for a specific user."""
    reminder = Reminder(
        id=uuid4(),
        user_id=user_id,
        title=title,
        description=description,
        remind_at=remind_at,
        status="pending",
    )
    session.add(reminder)
    if commit:
        session.commit()
        session.refresh(reminder)
    else:
        session.flush()
    return reminder


def get_reminder(session: Session, user_id: UUID, reminder_id: UUID) -> Reminder:
    """Retrieve a reminder record by ID, scoped strictly by user_id."""
    reminder = session.scalar(
        select(Reminder).where(Reminder.id == reminder_id, Reminder.user_id == user_id)
    )
    if reminder is None:
        raise ApiError(404, "reminder_not_found", "The reminder was not found.")
    return reminder


def list_reminders(
    session: Session,
    user_id: UUID,
    status: str | None = None,
) -> list[Reminder]:
    """Retrieve reminders for a specific user.

    Ordering:
      1. Triggered reminders first (status == 'triggered') ordered by remind_at ASC.
      2. Pending reminders next (status == 'pending') ordered by remind_at ASC.
      3. Terminal reminders (dismissed, cancelled) ordered by updated_at DESC.
    """
    query = select(Reminder).where(Reminder.user_id == user_id)
    if status is not None:
        query = query.where(Reminder.status == status)

    status_priority = case(
        (Reminder.status == "triggered", 0),
        (Reminder.status == "pending", 1),
        else_=2,
    )

    query = query.order_by(
        status_priority.asc(),
        Reminder.remind_at.asc(),
        Reminder.updated_at.desc(),
    )
    return list(session.scalars(query).all())


def update_reminder(
    session: Session,
    user_id: UUID,
    reminder_id: UUID,
    updates: dict[str, Any],
) -> Reminder:
    """Partially update a reminder record scoped strictly by user_id."""
    reminder = get_reminder(session, user_id, reminder_id)
    for field, value in updates.items():
        if hasattr(reminder, field) and field not in {"id", "user_id", "created_at", "updated_at"}:
            setattr(reminder, field, value)
    session.commit()
    session.refresh(reminder)
    return reminder


def delete_reminder(session: Session, user_id: UUID, reminder_id: UUID) -> Reminder:
    """Delete a reminder record scoped strictly by user_id and return the deleted record."""
    reminder = get_reminder(session, user_id, reminder_id)
    session.delete(reminder)
    session.commit()
    return reminder


def claim_and_trigger_due_reminders(
    session: Session,
    limit: int = 100,
) -> list[Reminder]:
    """Find pending reminders whose remind_at <= now(), lock them with SKIP LOCKED,
    and transition them to 'triggered' with triggered_at set to current UTC time.
    """
    now = datetime.now(UTC)
    if get_settings().database_provider == "sqlite":
        from ori_api.database import sqlite_write_lock

        with sqlite_write_lock:
            candidates = list(
                session.scalars(
                    select(Reminder)
                    .where(Reminder.status == "pending", Reminder.remind_at <= now)
                    .order_by(Reminder.id)
                    .limit(limit)
                ).all()
            )
            claimed: list[Reminder] = []
            for reminder in candidates:
                result = session.execute(
                    update(Reminder)
                    .where(Reminder.id == reminder.id, Reminder.status == "pending")
                    .values(status="triggered", triggered_at=now)
                )
                if result.rowcount == 1:
                    claimed.append(reminder)
                    reminder.status = "triggered"
                    reminder.triggered_at = now
            session.commit()
            return claimed
    stmt = (
        select(Reminder)
        .where(
            Reminder.status == "pending",
            Reminder.remind_at <= now,
        )
        .with_for_update(skip_locked=True)
        .limit(limit)
    )
    due_reminders = list(session.scalars(stmt).all())
    if not due_reminders:
        return []

    for reminder in due_reminders:
        reminder.status = "triggered"
        reminder.triggered_at = now

    session.commit()
    for reminder in due_reminders:
        session.refresh(reminder)
    return due_reminders


def sweep_user_due_reminders(
    session: Session,
    user_id: UUID,
) -> list[Reminder]:
    """On-demand sweep for a specific user during list_reminders to ensure
    due reminders are triggered even between background scheduler ticks.
    """
    now = datetime.now(UTC)
    stmt = (
        select(Reminder)
        .where(
            Reminder.user_id == user_id,
            Reminder.status == "pending",
            Reminder.remind_at <= now,
        )
        .with_for_update(skip_locked=True)
    )
    due_reminders = list(session.scalars(stmt).all())
    if not due_reminders:
        return []

    for reminder in due_reminders:
        reminder.status = "triggered"
        reminder.triggered_at = now

    session.commit()
    for reminder in due_reminders:
        session.refresh(reminder)
    return due_reminders
