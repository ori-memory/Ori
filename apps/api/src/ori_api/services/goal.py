from uuid import UUID

from sqlalchemy.orm import Session

import ori_api.repositories.goal as goal_repo
from ori_api.models import Goal
from ori_api.schemas import GoalCreateRequest, GoalUpdateRequest
from ori_api.services.conversation import _user_for_subject


def create_goal(
    session: Session, subject: str, request: GoalCreateRequest, *, commit: bool = True
) -> Goal:
    user = _user_for_subject(session, subject)
    return goal_repo.create_goal(
        session=session,
        user_id=user.id,
        title=request.title,
        description=request.description,
        priority=request.priority,
        deadline=request.deadline,
        commit=commit,
    )


def get_goal(session: Session, subject: str, goal_id: UUID) -> Goal:
    user = _user_for_subject(session, subject)
    return goal_repo.get_goal(session=session, user_id=user.id, goal_id=goal_id)


def list_goals(session: Session, subject: str, status: str | None = None) -> list[Goal]:
    user = _user_for_subject(session, subject)
    return goal_repo.list_goals(session=session, user_id=user.id, status=status)


def update_goal(session: Session, subject: str, goal_id: UUID, request: GoalUpdateRequest) -> Goal:
    user = _user_for_subject(session, subject)
    updates = request.model_dump(exclude_unset=True, exclude={"expected_updated_at"})
    return goal_repo.update_goal(
        session=session,
        user_id=user.id,
        goal_id=goal_id,
        updates=updates,
        expected_updated_at=request.expected_updated_at,
    )


def delete_goal(session: Session, subject: str, goal_id: UUID) -> Goal:
    user = _user_for_subject(session, subject)
    return goal_repo.delete_goal(session=session, user_id=user.id, goal_id=goal_id)
