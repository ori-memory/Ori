from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from ori_api.errors import ApiError
from ori_api.models import Task
from sqlalchemy import case, select
from sqlalchemy.orm import Session


def create_task(
    session: Session,
    user_id: UUID,
    title: str,
    description: str | None = None,
    priority: str = "medium",
    goal_id: UUID | None = None,
    due_at: datetime | None = None,
    *,
    commit: bool = True,
) -> Task:
    """Create a new task record for a specific user."""
    task = Task(
        id=uuid4(),
        user_id=user_id,
        goal_id=goal_id,
        title=title,
        description=description,
        status="pending",
        priority=priority,
        due_at=due_at,
    )
    session.add(task)
    if commit:
        session.commit()
        session.refresh(task)
    else:
        session.flush()
    return task


def get_task(session: Session, user_id: UUID, task_id: UUID, *, lock: bool = False) -> Task:
    """Retrieve a task record by ID, scoped strictly by user_id."""
    query = select(Task).where(Task.id == task_id, Task.user_id == user_id)
    task = session.scalar(query.with_for_update() if lock else query)
    if task is None:
        raise ApiError(404, "task_not_found", "The task was not found.")
    return task


def list_tasks(
    session: Session,
    user_id: UUID,
    status: str | None = None,
    goal_id: UUID | None = None,
    *,
    limit: int | None = None,
) -> list[Task]:
    """Retrieve all tasks for a specific user, ordered by incomplete first,
    then due_at ascending (nulls last), then created_at descending.
    Optional filters for status and goal_id.
    """
    query = select(Task).where(Task.user_id == user_id)
    if status is not None:
        query = query.where(Task.status == status)
    if goal_id is not None:
        query = query.where(Task.goal_id == goal_id)

    status_rank = case(
        (Task.status.in_(["pending", "in_progress"]), 0),
        else_=1,
    )
    query = query.order_by(
        status_rank.asc(),
        Task.due_at.asc().nullslast(),
        Task.created_at.desc(),
    )
    if limit is not None:
        query = query.limit(limit)
    return list(session.scalars(query).all())


def update_task(
    session: Session,
    user_id: UUID,
    task_id: UUID,
    updates: dict[str, Any],
    expected_updated_at: datetime | None = None,
) -> Task:
    """Partially update a task record scoped strictly by user_id."""
    task = get_task(session, user_id, task_id, lock=expected_updated_at is not None)
    if expected_updated_at is not None and task.updated_at != expected_updated_at:
        raise ApiError(
            409, "task_changed", "The task changed. Reload it before applying this update."
        )
    for field, value in updates.items():
        if hasattr(task, field) and field not in {"id", "user_id", "created_at", "updated_at"}:
            setattr(task, field, value)
    session.flush()
    session.refresh(task)
    session.commit()
    return task


def delete_task(session: Session, user_id: UUID, task_id: UUID) -> Task:
    """Delete a task record scoped strictly by user_id and return the deleted record."""
    task = get_task(session, user_id, task_id)
    session.delete(task)
    session.commit()
    return task
