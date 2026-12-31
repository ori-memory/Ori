"""update_turn_events_type_constraint

Revision ID: 65cd356d83ba
Revises: 1e421f3221eb
Create Date: 2026-08-30 15:21:32.958141
"""

from collections.abc import Sequence

from alembic import op

revision: str = "65cd356d83ba"
down_revision: str | None = "1e421f3221eb"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        return
    op.drop_constraint("ck_turn_events_type", "turn_events", type_="check")
    op.create_check_constraint(
        "ck_turn_events_type",
        "turn_events",
        "event_type IN ('turn.started', 'assistant.delta', 'assistant.citation', "
        "'turn.completed', 'turn.failed')",
    )


def downgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        return
    op.drop_constraint("ck_turn_events_type", "turn_events", type_="check")
    op.create_check_constraint(
        "ck_turn_events_type",
        "turn_events",
        "event_type IN ('turn.started', 'assistant.delta', 'turn.completed', 'turn.failed')",
    )
