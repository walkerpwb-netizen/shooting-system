"""Add PZSS catalog.

Revision ID: b7c4f89102ad
Revises: 4ae73b1f2609
"""
from alembic import op
import sqlalchemy as sa

revision = "b7c4f89102ad"
down_revision = "4ae73b1f2609"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "pzss_catalog_clubs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("short_name", sa.String(), nullable=False),
        sa.Column("full_name", sa.String(), nullable=False),
        sa.Column("license_number", sa.String(), nullable=False),
        *(sa.Column(name, sa.String(), nullable=False, server_default="") for name in
          ("voivodeship", "address", "wzss", "phone", "email", "website")),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column("users", sa.Column("catalog_club_id", sa.Integer(), sa.ForeignKey("pzss_catalog_clubs.id"), nullable=True))
    op.create_index("ix_users_catalog_club_id", "users", ["catalog_club_id"])
    op.add_column("competitions", sa.Column("club_discount_catalog_ids", sa.Text(), nullable=True))
    op.add_column("competition_participants", sa.Column("catalog_club_id", sa.Integer(), sa.ForeignKey("pzss_catalog_clubs.id"), nullable=True))


def downgrade():
    op.drop_column("competition_participants", "catalog_club_id")
    op.drop_column("competitions", "club_discount_catalog_ids")
    op.drop_index("ix_users_catalog_club_id", table_name="users")
    op.drop_column("users", "catalog_club_id")
    op.drop_table("pzss_catalog_clubs")
