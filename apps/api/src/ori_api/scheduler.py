import asyncio
import logging

from ori_api.database import SessionLocal
from ori_api.repositories.reminder import claim_and_trigger_due_reminders

logger = logging.getLogger(__name__)


def _poll_once() -> int:
    """Synchronous poll unit run inside threadpool."""
    with SessionLocal() as session:
        triggered = claim_and_trigger_due_reminders(session=session, limit=100)
        return len(triggered)


async def reminder_scheduler_loop(interval_seconds: float = 15.0) -> None:
    """Asyncio background task running every interval_seconds.
    Uses asyncio.to_thread so DB IO doesn't block the FastAPI event loop.
    Cleanly exits on asyncio.CancelledError.
    """
    logger.info("Reminder scheduler started with interval %ss", interval_seconds)
    try:
        while True:
            try:
                count = await asyncio.to_thread(_poll_once)
                if count > 0:
                    logger.info("Reminder scheduler triggered %d due reminders", count)
            except Exception as e:
                logger.error("Error in reminder scheduler tick: %s", e, exc_info=True)
            await asyncio.sleep(interval_seconds)
    except asyncio.CancelledError:
        logger.info("Reminder scheduler loop cancelled, shutting down gracefully")
        raise
