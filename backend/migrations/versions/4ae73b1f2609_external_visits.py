"""Store anonymous daily counts of external page requests."""
from alembic import op
import sqlalchemy as sa

revision = "4ae73b1f2609"
down_revision = "92b9c7a08f31"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("external_visit_daily",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("path", sa.String(255), nullable=False),
        sa.Column("source", sa.String(253), nullable=False),
        sa.Column("requests", sa.Integer(), nullable=False),
        sa.UniqueConstraint("day", "path", "source", name="uq_external_visit_daily"))
    op.create_index("ix_external_visit_daily_day", "external_visit_daily", ["day"])
    op.create_table("external_visit_cursors",
        sa.Column("file_key", sa.String(100), primary_key=True),
        sa.Column("offset", sa.Integer(), nullable=False),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("last_seen_at", sa.String(40), nullable=False))
    op.create_table("external_visit_state",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("earliest_log_at", sa.String(40)),
        sa.Column("last_scan_at", sa.String(40)),
        sa.Column("last_error", sa.String(255)))


def downgrade():
    op.drop_table("external_visit_state")
    op.drop_table("external_visit_cursors")
    op.drop_index("ix_external_visit_daily_day", table_name="external_visit_daily")
    op.drop_table("external_visit_daily")
