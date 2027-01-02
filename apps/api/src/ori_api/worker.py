"""Native process for document ingestion, cleanup, and due reminders."""

import argparse
import asyncio
import logging
import signal
from threading import Event, Thread
from time import monotonic

from ori_api.config import get_settings
from ori_api.database import SessionLocal
from ori_api.scheduler import trigger_due_reminders
from ori_api.services.document import process_document_job, purge_document
from ori_api.services.friday_jobs import process_research_job
from ori_api.services.voice_actions import purge_voice_actions

logger = logging.getLogger(__name__)


def reminders(stopping: Event) -> None:
    while not stopping.is_set():
        try:
            count = trigger_due_reminders()
            if count:
                logger.info("Reminders triggered count=%s", count)
        except Exception as error:
            logger.error("Reminder tick failed error_type=%s", type(error).__name__)
        stopping.wait(2)


def friday_research(stopping: Event) -> None:
    while not stopping.is_set():
        try:
            if asyncio.run(process_research_job(get_settings())):
                continue
        except Exception as error:
            logger.error("Friday research tick failed error_type=%s", type(error).__name__)
        stopping.wait(2)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="Process one batch then exit.")
    args = parser.parse_args()
    get_settings().validate_runtime()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    stopping = Event()

    def stop(_signum: int, _frame: object) -> None:
        stopping.set()

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    logger.info("ORI worker started")
    reminder_thread = None
    friday_thread = None
    if args.once:
        trigger_due_reminders()
    else:
        reminder_thread = Thread(target=reminders, args=(stopping,), name="reminders")
        reminder_thread.start()
        if get_settings().friday_background_enabled:
            friday_thread = Thread(target=friday_research, args=(stopping,), name="friday-research")
            friday_thread.start()
    next_voice_cleanup = 0.0
    while not stopping.is_set():
        try:
            with SessionLocal() as session:
                purged = purge_document(session)
            if get_settings().voice_enabled and monotonic() >= next_voice_cleanup:
                with SessionLocal() as session:
                    purge_voice_actions(session)
                next_voice_cleanup = monotonic() + 60
            processed = process_document_job()
            if args.once:
                if get_settings().friday_background_enabled:
                    asyncio.run(process_research_job(get_settings()))
                break
            if not (purged or processed):
                stopping.wait(2)
        except Exception as error:
            logger.error("Worker tick failed error_type=%s", type(error).__name__)
            if args.once:
                raise
            stopping.wait(5)
    if reminder_thread is not None:
        reminder_thread.join()
    if friday_thread is not None:
        friday_thread.join()
    logger.info("ORI worker stopped")


if __name__ == "__main__":
    main()
