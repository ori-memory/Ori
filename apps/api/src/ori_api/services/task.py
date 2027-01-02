from uuid import UUID

from sqlalchemy.orm import Session

import ori_api.repositories.goal as goal_repo
import ori_api.repositories.task as task_repo
from ori_api.models import Task
from ori_api.schemas import TaskCreateRequest, TaskUpdateRequest
from ori_api.services.conversation import _user_for_subject


def create_task(
    session: Session, subject: str, request: TaskCreateRequest, *, commit: bool = True
) -> Task:
    user = _user_for_subject(session, subject)
    if request.goal_id is not None:
        goal_repo.get_goal(session=session, user_id=user.id, goal_id=request.goal_id)
    return task_repo.create_task(
        session=session,
        user_id=user.id,
        title=request.title,
        description=request.description,
        priority=request.priority,
        goal_id=request.goal_id,
        due_at=request.due_at,
        commit=commit,
    )


def get_task(session: Session, subject: str, task_id: UUID) -> Task:
    user = _user_for_subject(session, subject)
    return task_repo.get_task(session=session, user_id=user.id, task_id=task_id)


def list_tasks(
    session: Session,
    subject: str,
    status: str | None = None,
    goal_id: UUID | None = None,
    *,
    limit: int | None = None,
) -> list[Task]:
    user = _user_for_subject(session, subject)
    return task_repo.list_tasks(
        session=session, user_id=user.id, status=status, goal_id=goal_id, limit=limit
    )


def update_task(session: Session, subject: str, task_id: UUID, request: TaskUpdateRequest) -> Task:
    user = _user_for_subject(session, subject)
    updates = request.model_dump(exclude_unset=True, exclude={"expected_updated_at"})
    if "goal_id" in updates and updates["goal_id"] is not None:
        goal_repo.get_goal(session=session, user_id=user.id, goal_id=updates["goal_id"])
    return task_repo.update_task(
        session=session,
        user_id=user.id,
        task_id=task_id,
        updates=updates,
        expected_updated_at=request.expected_updated_at,
    )


def delete_task(session: Session, subject: str, task_id: UUID) -> Task:
    user = _user_for_subject(session, subject)
    return task_repo.delete_task(session=session, user_id=user.id, task_id=task_id)
