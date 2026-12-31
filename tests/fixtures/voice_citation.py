"""Insert a synthetic cited turn for a disposable browser test workspace."""

import json
import sys
from uuid import uuid4

from ori_api.config import get_settings
from ori_api.database import SessionLocal
from ori_api.models import Document, DocumentChunk
from ori_api.repositories.document import save_chunks
from ori_api.services.conversation import (
    _record_completion,
    _user_for_subject,
    create_conversation,
    create_turn,
)
from ori_intelligence.models import Citation
from sqlalchemy import select


def main(subject: str) -> None:
    if get_settings().env != "test" or not subject.startswith("voice-productivity-"):
        raise RuntimeError("The citation fixture requires an isolated browser test identity.")
    with SessionLocal() as session:
        owner = _user_for_subject(session, subject)
        document = Document(user_id=owner.id, filename="voice-source.txt", status="ready")
        session.add(document)
        session.flush()
        save_chunks(
            session,
            document.id,
            [
                (
                    0,
                    "Synthetic citation passage for browser verification.",
                    {"page": 2},
                    [0.1] * 1536,
                )
            ],
        )
        chunk = session.scalars(
            select(DocumentChunk).where(DocumentChunk.document_id == document.id)
        ).one()
        conversation = create_conversation(session, subject, "Voice citation fixture")
        turn, _ = create_turn(session, subject, conversation.id, "Find the passage.", str(uuid4()))
    _record_completion(
        turn.id,
        "Here is the source.",
        [Citation(source_id=document.id, document_id=document.id, chunk_id=chunk.id)],
    )
    print(json.dumps({"document": str(document.id), "chunk": str(chunk.id)}))


if __name__ == "__main__":
    main(sys.argv[1])
