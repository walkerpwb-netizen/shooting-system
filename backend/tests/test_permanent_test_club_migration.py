import importlib.util
from pathlib import Path
import unittest

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text


path = Path(__file__).resolve().parents[1] / "migrations/versions/d4e5f6a7b812_add_permanent_test_club.py"
spec = importlib.util.spec_from_file_location("test_club_migration", path)
migration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(migration)


class PermanentTestClubMigrationTests(unittest.TestCase):
    def test_existing_club_account_is_linked_and_its_details_are_used(self):
        engine = create_engine("sqlite://")
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE pzss_catalog_clubs (id INTEGER PRIMARY KEY, short_name TEXT NOT NULL, full_name TEXT NOT NULL, license_number TEXT NOT NULL, voivodeship TEXT NOT NULL, address TEXT NOT NULL, wzss TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL, website TEXT NOT NULL, active BOOLEAN NOT NULL)"))
            conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, catalog_club_id INTEGER, account_type TEXT, pzss_club_short_name TEXT, pzss_club_full_name TEXT, pzss_club_license_number TEXT, email TEXT, phone_number TEXT)"))
            conn.execute(text("INSERT INTO users VALUES (1, NULL, 'pzss_club', 'KTSS', 'Klub testowy', 'LK-TEST', 'test@example.test', '')"))
            with Operations.context(MigrationContext.configure(conn)):
                migration.upgrade()
            club = conn.execute(text("SELECT * FROM pzss_catalog_clubs")).mappings().one()
            account = conn.execute(text("SELECT catalog_club_id FROM users WHERE id = 1")).scalar_one()
            self.assertEqual((club["short_name"], club["full_name"], club["license_number"], club["email"]),
                             ("KTSS", "Klub testowy", "LK-TEST", "test@example.test"))
            self.assertTrue(club["active"] and club["is_permanent"])
            self.assertEqual(account, club["id"])
        engine.dispose()
