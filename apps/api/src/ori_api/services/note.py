from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

import ori_api.repositories.note as note_repo
from ori_api.models import Note
from ori_api.schemas import NoteCreateRequest, NoteUpdateRequest
from ori_api.services.conversation import _user_for_subject


def create_note(
    session: Session, subject: str, request: NoteCreateRequest, *, commit: bool = True
) -> Note:
    user = _user_for_subject(session, subject)
    return note_repo.create_note(
        session=session,
        user_id=user.id,
        title=request.title,
        content=request.content,
        commit=commit,
    )


def get_note(session: Session, subject: str, note_id: UUID) -> Note:
    user = _user_for_subject(session, subject)
    return note_repo.get_note(session=session, user_id=user.id, note_id=note_id)


def list_notes(
    session: Session,
    subject: str,
) -> list[Note]:
    user = _user_for_subject(session, subject)
    return note_repo.list_notes(session=session, user_id=user.id)


def list_friday_memories(session: Session, subject: str) -> list[dict[str, str]]:
    user = _user_for_subject(session, subject)
    notes = session.scalars(
        select(Note)
        .where(Note.user_id == user.id, Note.title.startswith("Friday memory: "))
        .order_by(Note.updated_at.desc())
        .limit(16)
    )
    return [{"title": note.title, "content": note.content[:800]} for note in notes]


def update_note(session: Session, subject: str, note_id: UUID, request: NoteUpdateRequest) -> Note:
    user = _user_for_subject(session, subject)
    updates = request.model_dump(exclude_unset=True)
    return note_repo.update_note(
        session=session,
        user_id=user.id,
        note_id=note_id,
        updates=updates,
    )


def delete_note(session: Session, subject: str, note_id: UUID) -> Note:
    user = _user_for_subject(session, subject)
    return note_repo.delete_note(session=session, user_id=user.id, note_id=note_id)
