from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from ori_api.errors import ApiError
from ori_api.models import Goal
from sqlalchemy import select
from sqlalchemy.orm import Session


def create_goal(
    session: Session,
    user_id: UUID,
    title: str,
    description: str | None = None,
    priority: str = "medium",
    deadline: datetime | None = None,
    *,
    commit: bool = True,
) -> Goal:
    """Create a new goal record for a specific user."""
    goal = Goal(
        id=uuid4(),
        user_id=user_id,
        title=title,
        description=description,
        status="active",
        priority=priority,
        deadline=deadline,
    )
    session.add(goal)
    if commit:
        session.commit()
        session.refresh(goal)
    else:
        session.flush()
    return goal


def get_goal(session: Session, user_id: UUID, goal_id: UUID, *, lock: bool = False) -> Goal:
    """Retrieve a goal record by ID, scoped strictly by user_id."""
    query = select(Goal).where(Goal.id == goal_id, Goal.user_id == user_id)
    goal = session.scalar(query.with_for_update() if lock else query)
    if goal is None:
        raise ApiError(404, "goal_not_found", "The goal was not found.")
    return goal


def list_goals(session: Session, user_id: UUID, status: str | None = None) -> list[Goal]:
    """Retrieve all goals for a specific user, ordered by creation date desc,
    with optional status filter.
    """
    query = select(Goal).where(Goal.user_id == user_id)
    if status is not None:
        query = query.where(Goal.status == status)
    query = query.order_by(Goal.created_at.desc())
    return list(session.scalars(query).all())


def update_goal(
    session: Session,
    user_id: UUID,
    goal_id: UUID,
    updates: dict[str, Any],
    expected_updated_at: datetime | None = None,
) -> Goal:
    """Partially update a goal record scoped strictly by user_id."""
    goal = get_goal(session, user_id, goal_id, lock=expected_updated_at is not None)
    if expected_updated_at is not None and goal.updated_at != expected_updated_at:
        raise ApiError(
            409, "goal_changed", "The goal changed. Reload it before applying this update."
        )
    for field, value in updates.items():
        if hasattr(goal, field) and field not in {"id", "user_id", "created_at", "updated_at"}:
            setattr(goal, field, value)
    session.flush()
    session.refresh(goal)
    session.commit()
    return goal


def delete_goal(session: Session, user_id: UUID, goal_id: UUID) -> Goal:
    """Delete a goal record scoped strictly by user_id and return the deleted record."""
    goal = get_goal(session, user_id, goal_id)
    session.delete(goal)
    session.commit()
    return goal
