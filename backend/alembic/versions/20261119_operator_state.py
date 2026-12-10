"""Operator state (role changes, acknowledgements, attack story, flown routes) survives a backend restart. Creates one new table only (WRITTEN, NOT APPLIED to the real PostgreSQL database; SQLite creates it itself)."""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261119_operator_state"
down_revision: Union[str, Sequence[str], None] = "20261115_experiment_results"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "operator_state",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("deployment_id", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("key", sa.String(64), nullable=False, server_default=""),
        sa.Column("data_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    for column in ("deployment_id", "kind"):
        op.create_index(f"ix_operator_state_{column}", "operator_state", [column])


def downgrade() -> None:
    op.drop_table("operator_state")
