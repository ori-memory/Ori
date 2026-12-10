"""Repository-backed reminder tick used by the native worker."""

from ori_api.database import SessionLocal
from ori_api.repositories.reminder import claim_and_trigger_due_reminders


def trigger_due_reminders() -> int:
    with SessionLocal() as session:
        return len(claim_and_trigger_due_reminders(session=session, limit=100))
