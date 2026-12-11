import logging
from datetime import UTC, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ori_intelligence.models import (
    CommandPayload,
    CreateGoalCommand,
    CreateNoteCommand,
    CreateReminderCommand,
    CreateTaskCommand,
    CreateTasksCommand,
)
from sqlalchemy.orm import Session

from ori_api.errors import ApiError
from ori_api.schemas import (
    GoalCreateRequest,
    NoteCreateRequest,
    ReminderCreateRequest,
    TaskCreateRequest,
)
from ori_api.services.goal import create_goal
from ori_api.services.note import create_note
from ori_api.services.reminder import create_reminder
from ori_api.services.task import create_task

logger = logging.getLogger(__name__)


def _parse_datetime(
    dt_str: str | None,
    user_timezone: str | None,
) -> datetime | None:
    """Parse an ISO datetime string into a timezone-aware UTC datetime."""
    if not dt_str:
        return None
    dt_str = dt_str.strip()
    try:
        dt = datetime.fromisoformat(dt_str)
    except ValueError as err:
        raise ValueError(
            f"Invalid date/time format '{dt_str}'. Please provide a valid ISO timestamp."
        ) from err

    if dt.tzinfo is None:
        if user_timezone:
            try:
                tz = ZoneInfo(user_timezone)
                dt = dt.replace(tzinfo=tz)
            except ZoneInfoNotFoundError:
                dt = dt.replace(tzinfo=UTC)
        else:
            dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def execute_command(
    session: Session,
    subject: str,
    command: CommandPayload,
    user_timezone: str | None = None,
) -> tuple[bool, str]:
    """Execute a structured intent command deterministically against repositories."""
    try:
        if isinstance(command, CreateGoalCommand):
            deadline_dt = _parse_datetime(command.deadline, user_timezone)
            goal_req = GoalCreateRequest(
                title=command.title,
                description=command.description,
                priority=command.priority,
                deadline=deadline_dt,
            )
            goal = create_goal(session=session, subject=subject, request=goal_req)
            desc_suffix = f": {goal.description}" if goal.description else ""
            return True, f"Done — I created the goal '{goal.title}'{desc_suffix}."

        elif isinstance(command, CreateTaskCommand):
            due_at_dt = _parse_datetime(command.due_at, user_timezone)
            task_req = TaskCreateRequest(
                title=command.title,
                description=command.description,
                priority=command.priority,
                due_at=due_at_dt,
            )
            task = create_task(session=session, subject=subject, request=task_req)
            due_suffix = f" due {task.due_at.strftime('%b %d, %Y')}" if task.due_at else ""
            return True, f"Done — I created the task '{task.title}'{due_suffix}."

        elif isinstance(command, CreateTasksCommand):
            from ori_api.repositories.goal import list_goals
            from ori_api.services.conversation import _user_for_subject

            user = _user_for_subject(session, subject)
            matched_goal = None
            if command.goal_title:
                active_goals = list_goals(session=session, user_id=user.id, status="active")
                normalized_target = command.goal_title.strip().lower()
                for g in active_goals:
                    if normalized_target in g.title.lower() or g.title.lower() in normalized_target:
                        matched_goal = g
                        break

            created_tasks = []
            for t in command.tasks:
                due_at_dt = _parse_datetime(t.due_at, user_timezone)
                task_req = TaskCreateRequest(
                    title=t.title,
                    description=t.description,
                    priority=t.priority,
                    due_at=due_at_dt,
                    goal_id=matched_goal.id if matched_goal else None,
                )
                task = create_task(session=session, subject=subject, request=task_req)
                created_tasks.append(task)

            goal_suffix = f" for your goal '{matched_goal.title}'" if matched_goal else ""
            task_list_str = "\n".join(f"{idx}. {t.title}" for idx, t in enumerate(created_tasks, 1))
            return (
                True,
                f"Done — I created {len(created_tasks)} tasks{goal_suffix}:\n{task_list_str}",
            )

        elif isinstance(command, CreateNoteCommand):
            note_req = NoteCreateRequest(
                title=command.title,
                content=command.content,
            )
            note = create_note(session=session, subject=subject, request=note_req)
            return True, f"Done — I saved that as a note '{note.title}'."

        elif isinstance(command, CreateReminderCommand):
            if not command.remind_at:
                return (
                    False,
                    "Could not set reminder: date and time are required. "
                    "When would you like me to set this reminder for?",
                )

            remind_at_dt = _parse_datetime(command.remind_at, user_timezone)
            if remind_at_dt is None:
                return (
                    False,
                    "Could not set reminder: date and time are required. "
                    "When would you like me to set this reminder for?",
                )

            reminder_req = ReminderCreateRequest(
                title=command.title,
                description=command.description,
                remind_at=remind_at_dt,
            )
            reminder = create_reminder(session=session, subject=subject, request=reminder_req)
            if user_timezone:
                try:
                    display_dt = reminder.remind_at.astimezone(ZoneInfo(user_timezone))
                    time_display = display_dt.strftime("%b %d, %Y at %I:%M %p")
                except Exception:
                    time_display = reminder.remind_at.strftime("%b %d, %Y at %I:%M %p UTC")
            else:
                time_display = reminder.remind_at.strftime("%b %d, %Y at %I:%M %p UTC")
            return True, f"Done — I set a reminder for {time_display}: '{reminder.title}'."

        else:
            return False, "This command is not currently supported."

    except (ValueError, ApiError) as exc:
        msg = exc.message if isinstance(exc, ApiError) else str(exc)
        error_code = exc.code if isinstance(exc, ApiError) else "invalid_command_fields"
        logger.warning("Command execution rejected error_code=%s", error_code)
        return False, f"Could not complete action: {msg}"
    except Exception as exc:
        logger.error("Unexpected error executing command error_type=%s", type(exc).__name__)
        return False, "Could not complete action: unexpected error."
