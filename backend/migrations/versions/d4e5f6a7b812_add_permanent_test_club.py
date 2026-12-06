"""Add the permanent local KTSS test club.

Revision ID: d4e5f6a7b812
Revises: c8d9e0f1a234
"""
from alembic import op
import sqlalchemy as sa

revision = "d4e5f6a7b812"
down_revision = "c8d9e0f1a234"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("pzss_catalog_clubs", sa.Column("is_permanent", sa.Boolean(), nullable=False, server_default=sa.false()))
    conn = op.get_bind()
    existing = conn.execute(sa.text("SELECT id FROM pzss_catalog_clubs WHERE lower(trim(short_name)) = 'ktss'")).fetchall()
    if existing:
        raise RuntimeError("KTSS already exists in the catalog; its identity must be checked before migration")
    accounts = conn.execute(sa.text("""
        SELECT id, catalog_club_id, pzss_club_full_name, pzss_club_license_number, email, phone_number
        FROM users WHERE account_type = 'pzss_club' AND lower(trim(pzss_club_short_name)) = 'ktss'
    """)).mappings().all()
    if len(accounts) > 1 or (accounts and accounts[0]["catalog_club_id"] is not None):
        raise RuntimeError("KTSS has ambiguous or existing catalog links; check the account before migration")
    account = accounts[0] if accounts else None
    clubs = sa.table("pzss_catalog_clubs", sa.column("id"), sa.column("short_name"), sa.column("full_name"),
                     sa.column("license_number"), sa.column("voivodeship"), sa.column("address"), sa.column("wzss"),
                     sa.column("phone"), sa.column("email"), sa.column("website"), sa.column("active"), sa.column("is_permanent"))
    club_id = conn.execute(clubs.insert().values(
        short_name="KTSS", full_name=(account["pzss_club_full_name"] or "KTSS") if account else "KTSS",
        license_number=(account["pzss_club_license_number"] or "") if account else "",
        phone=(account["phone_number"] or "") if account else "", email=(account["email"] or "") if account else "",
        voivodeship="", address="", wzss="", website="", active=True, is_permanent=True,
    ).returning(clubs.c.id)).scalar_one()
    if account:
        conn.execute(sa.text("UPDATE users SET catalog_club_id = :club_id WHERE id = :user_id"),
                     {"club_id": club_id, "user_id": account["id"]})


def downgrade():
    # Keep the club and account link: deleting them would discard user data.
    op.drop_column("pzss_catalog_clubs", "is_permanent")
