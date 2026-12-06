"""Store generated PZSS PDFs with their competitions."""
from alembic import op
import sqlalchemy as sa

revision = "c8d9e0f1a234"
down_revision = "b7c4f89102ad"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "pzss_communiques",
        sa.Column("competition_id", sa.Integer(), sa.ForeignKey("competitions.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("pdf", sa.LargeBinary(), nullable=False),
    )


def downgrade():
    op.drop_table("pzss_communiques")
