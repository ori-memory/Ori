"""Owner-scoped storage for explicitly saved voice shortcuts."""

from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from ori_api.errors import ApiError
from ori_api.models import User, VoiceShortcut
from ori_api.services.conversation import _user_for_subject
from ori_api.voice_models import VoiceShortcutInput, VoiceShortcutResponse, VoiceShortcutUpdate

MAX_SHORTCUTS = 12


def list_shortcuts(session: Session, subject: str) -> list[VoiceShortcutResponse]:
    records = session.scalars(
        select(VoiceShortcut)
        .join(User, User.id == VoiceShortcut.user_id)
        .where(User.external_subject == subject)
        .order_by(VoiceShortcut.created_at, VoiceShortcut.id)
    )
    return [VoiceShortcutResponse.model_validate(record) for record in records]


def _lock_owner(session: Session, subject: str) -> UUID:
    user_id = _user_for_subject(session, subject).id
    session.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
    return user_id


def create_shortcut(
    session: Session, subject: str, data: VoiceShortcutInput
) -> VoiceShortcutResponse:
    user_id = _lock_owner(session, subject)
    records = list(session.scalars(select(VoiceShortcut).where(VoiceShortcut.user_id == user_id)))
    name_key = data.name.casefold()
    for record in records:
        if record.name_key == name_key:
            if (record.name, record.action, record.enabled) == (
                data.name,
                data.action,
                data.enabled,
            ):
                return VoiceShortcutResponse.model_validate(record)
            raise ApiError(409, "voice_shortcut_name", "A saved shortcut already uses that name.")
    if len(records) >= MAX_SHORTCUTS:
        raise ApiError(
            409, "voice_shortcut_limit", "Remove a saved shortcut before adding another."
        )
    record = VoiceShortcut(user_id=user_id, name_key=name_key, **data.model_dump())
    session.add(record)
    session.commit()
    return VoiceShortcutResponse.model_validate(record)


def _current_shortcut(
    session: Session, owner: UUID, shortcut_id: UUID, revision: UUID
) -> VoiceShortcut:
    record = session.scalar(
        select(VoiceShortcut).where(VoiceShortcut.user_id == owner, VoiceShortcut.id == shortcut_id)
    )
    if record is None:
        raise ApiError(404, "voice_shortcut_missing", "This saved shortcut was not found.")
    if record.revision != revision:
        raise ApiError(
            409, "voice_shortcut_changed", "The shortcut changed. Reopen it and try again."
        )
    return record


def update_shortcut(
    session: Session, subject: str, shortcut_id: UUID, data: VoiceShortcutUpdate
) -> VoiceShortcutResponse:
    user_id = _lock_owner(session, subject)
    record = _current_shortcut(session, user_id, shortcut_id, data.revision)
    name_key = data.name.casefold()
    duplicate = session.scalar(
        select(VoiceShortcut.id).where(
            VoiceShortcut.user_id == user_id,
            VoiceShortcut.id != shortcut_id,
            VoiceShortcut.name_key == name_key,
        )
    )
    if duplicate:
        raise ApiError(409, "voice_shortcut_name", "A saved shortcut already uses that name.")
    record.name = data.name
    record.name_key = name_key
    record.action = data.action
    record.enabled = data.enabled
    record.revision = uuid4()
    session.commit()
    return VoiceShortcutResponse.model_validate(record)


def delete_shortcut(session: Session, subject: str, shortcut_id: UUID, revision: UUID) -> None:
    user_id = _lock_owner(session, subject)
    record = _current_shortcut(session, user_id, shortcut_id, revision)
    session.delete(record)
    session.commit()
