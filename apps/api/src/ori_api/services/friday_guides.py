"""Owner-scoped references to the latest verified local Friday guide."""

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from ori_intelligence.gemini_tasks import InterviewGuide
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ori_api.database import SessionLocal
from ori_api.models import FridayGuide, User
from ori_api.services.conversation import _user_for_subject
from ori_api.services.friday_companion import checked_project_path


@dataclass(frozen=True)
class GuideContext:
    guide: InterviewGuide
    sources: list[dict[str, str]]
    saved: tuple[str, str]
    language: Literal["en", "te"] = "en"


def load_guide(subject: str, roots: dict[str, Path]) -> GuideContext | None:
    with SessionLocal() as session:
        row = session.scalar(select(FridayGuide).join(User).where(User.external_subject == subject))
        if row is None or row.language not in ("en", "te"):
            return None
        try:
            path = checked_project_path(roots, row.project, row.filename)
            if not path.is_file() or path.suffix != ".pdf":
                return None
        except (OSError, ValueError):
            return None
        guide = InterviewGuide.model_validate(row.guide)
        return GuideContext(
            guide, row.sources, (row.project, row.filename), "te" if row.language == "te" else "en"
        )


def save_guide(subject: str, context: GuideContext) -> None:
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        changes = {
            "project": context.saved[0],
            "filename": context.saved[1],
            "language": context.language,
            "guide": context.guide.model_dump(),
            "sources": context.sources,
        }
        session.execute(
            insert(FridayGuide)
            .values(user_id=user.id, **changes)
            .on_conflict_do_update(
                index_elements=[FridayGuide.user_id],
                set_={**changes, "updated_at": func.now()},
            )
        )
        session.commit()
