from typing import Any
from uuid import UUID, uuid4

from ori_api.errors import ApiError
from ori_api.models import Note
from sqlalchemy import select
from sqlalchemy.orm import Session


def create_note(
    session: Session,
    user_id: UUID,
    title: str,
    content: str,
    *,
    commit: bool = True,
) -> Note:
    """Create a new note record for a specific user."""
    note = Note(
        id=uuid4(),
        user_id=user_id,
        title=title,
        content=content,
    )
    session.add(note)
    if commit:
        session.commit()
        session.refresh(note)
    else:
        session.flush()
    return note


def get_note(session: Session, user_id: UUID, note_id: UUID) -> Note:
    """Retrieve a note record by ID, scoped strictly by user_id."""
    note = session.scalar(select(Note).where(Note.id == note_id, Note.user_id == user_id))
    if note is None:
        raise ApiError(404, "note_not_found", "The note was not found.")
    return note


def list_notes(
    session: Session,
    user_id: UUID,
) -> list[Note]:
    """Retrieve all notes for a specific user, ordered by recently modified first
    (updated_at descending), then created_at descending.
    """
    query = (
        select(Note)
        .where(Note.user_id == user_id)
        .order_by(Note.updated_at.desc(), Note.created_at.desc())
    )
    return list(session.scalars(query).all())


def update_note(
    session: Session,
    user_id: UUID,
    note_id: UUID,
    updates: dict[str, Any],
) -> Note:
    """Partially update a note record scoped strictly by user_id."""
    note = get_note(session, user_id, note_id)
    for field, value in updates.items():
        if hasattr(note, field) and field not in {"id", "user_id", "created_at", "updated_at"}:
            setattr(note, field, value)
    session.commit()
    session.refresh(note)
    return note


def delete_note(session: Session, user_id: UUID, note_id: UUID) -> Note:
    """Delete a note record scoped strictly by user_id and return the deleted record."""
    note = get_note(session, user_id, note_id)
    session.delete(note)
    session.commit()
    return note
