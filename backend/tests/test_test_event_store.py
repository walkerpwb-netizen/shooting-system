import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import create_engine, event, insert, select

from test_event_cleanup import cleanup_once
from test_event_store import assert_separate_databases, create_test_event, delete_expired_events, event_metadata


class TestEventStoreTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.main_path = Path(self.directory.name) / "main.db"
        self.main = create_engine(f"sqlite:///{self.main_path}")
        self.test = create_engine(f"sqlite:///{self.directory.name}/test.db")
        event.listen(self.test, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
        self.metadata = event_metadata()
        self.metadata.create_all(self.test)
        self.now = datetime(2026, 12, 10, tzinfo=timezone.utc)

    def tearDown(self):
        self.main.dispose()
        self.test.dispose()
        self.directory.cleanup()

    def seed(self, conn, event_id, expiry):
        tables = self.metadata.tables
        conn.execute(insert(tables["competitions"]).values(
            id=event_id, name="TEST zawody", date="2026-12-10", location="Test", created_by="organizer@example.test"
        ))
        conn.execute(insert(tables["test_event_lifetimes"]).values(competition_id=event_id, expires_at=expiry))
        conn.execute(insert(tables["disciplines"]).values(
            id=event_id, competition_id=event_id, name="Pistolet", scoring_type="points", shots_count=10
        ))
        conn.execute(insert(tables["competition_participants"]).values(
            id=event_id, competition_id=event_id, user_email="real@example.test", entry_type="shooter"
        ))
        conn.execute(insert(tables["participant_disciplines"]).values(
            id=event_id, participant_id=event_id, discipline_id=event_id, ammo_type="own"
        ))
        conn.execute(insert(tables["discipline_results"]).values(
            id=event_id, competition_id=event_id, participant_id=event_id, discipline_id=event_id,
            judge_email="judge@example.test", points="10"
        ))
        conn.execute(insert(tables["judge_invitations"]).values(
            id=event_id, competition_id=event_id, discipline_id=event_id, judge_email="judge@example.test"
        ))
        conn.execute(insert(tables["competition_stages"]).values(
            id=event_id, competition_id=event_id, discipline_id=event_id, stage_number=1, name="Tor"
        ))
        conn.execute(insert(tables["stage_scores"]).values(
            id=event_id, competition_id=event_id, discipline_id=event_id, stage_id=event_id,
            competitor_id=event_id, shooter_id=1234, time_seconds="20"
        ))
        conn.execute(insert(tables["pzss_communiques"]).values(competition_id=event_id, pdf=b"test"))

    def test_schema_contains_only_event_data(self):
        self.assertNotIn("users", self.metadata.tables)
        self.assertNotIn("ranking_entries", self.metadata.tables)
        self.assertNotIn("achievements", self.metadata.tables)
        assert_separate_databases(self.main, self.test)

    def test_rejects_same_database_even_with_two_engines(self):
        other = create_engine(f"sqlite:///{self.main_path}")
        try:
            with self.assertRaises(ValueError):
                assert_separate_databases(self.main, other)
        finally:
            other.dispose()

    def test_expiry_removes_only_expired_event_with_its_dependents(self):
        with self.test.begin() as conn:
            self.seed(conn, 1, self.now)
            self.seed(conn, 2, self.now + timedelta(seconds=1))
            self.assertEqual(delete_expired_events(conn, self.metadata, self.now), 1)
            for name in ("competitions", "test_event_lifetimes", "disciplines", "competition_participants",
                         "participant_disciplines", "discipline_results", "judge_invitations", "pzss_communiques",
                         "competition_stages", "stage_scores"):
                self.assertEqual(len(conn.execute(select(self.metadata.tables[name])).all()), 1, name)
            self.assertEqual(conn.execute(select(self.metadata.tables["competitions"].c.id)).scalars().all(), [2])
            self.assertEqual(delete_expired_events(conn, self.metadata, self.now), 0)

    def test_expiry_rolls_back_atomically(self):
        with self.test.begin() as conn:
            self.seed(conn, 1, self.now)
        with self.assertRaisesRegex(RuntimeError, "rollback"):
            with self.test.begin() as conn:
                delete_expired_events(conn, self.metadata, self.now)
                raise RuntimeError("rollback")
        with self.test.connect() as conn:
            self.assertEqual(conn.execute(select(self.metadata.tables["competitions"].c.id)).scalars().all(), [1])
            self.assertEqual(len(conn.execute(select(self.metadata.tables["discipline_results"])).all()), 1)

    def test_cleanup_checks_isolation_and_removes_expired_event(self):
        with self.test.begin() as conn:
            self.seed(conn, 1, self.now)
            self.seed(conn, 2, self.now + timedelta(seconds=1))
        self.assertEqual(cleanup_once(self.main, self.test, self.now), 1)
        with self.test.connect() as conn:
            self.assertEqual(conn.execute(select(self.metadata.tables["competitions"].c.id)).scalars().all(), [2])
        with self.assertRaises(ValueError):
            cleanup_once(self.test, self.test, self.now)
        with self.test.connect() as conn:
            self.assertEqual(conn.execute(select(self.metadata.tables["competitions"].c.id)).scalars().all(), [2])

    def test_naive_time_is_rejected(self):
        with self.test.begin() as conn:
            with self.assertRaises(ValueError):
                delete_expired_events(conn, self.metadata, datetime(2026, 12, 10))

    def test_creation_sets_prefix_and_48_hour_expiry_atomically(self):
        values = {"name": "Zawody", "date": "2026-12-12", "location": "Test", "created_by": "o@example.test"}
        with self.test.begin() as conn:
            event_id, expires_at = create_test_event(conn, self.metadata, values, self.now)
            self.assertEqual(expires_at, self.now + timedelta(hours=48))
            row = conn.execute(select(self.metadata.tables["competitions"])).mappings().one()
            self.assertEqual((row["id"], row["name"]), (event_id, "TEST Zawody"))
            self.assertEqual(len(conn.execute(select(self.metadata.tables["test_event_lifetimes"])).all()), 1)
        with self.assertRaisesRegex(RuntimeError, "rollback"):
            with self.test.begin() as conn:
                create_test_event(conn, self.metadata, values, self.now)
                raise RuntimeError("rollback")
        with self.test.connect() as conn:
            self.assertEqual(len(conn.execute(select(self.metadata.tables["competitions"])).all()), 1)
            self.assertEqual(len(conn.execute(select(self.metadata.tables["test_event_lifetimes"])).all()), 1)

    def test_creation_rejects_dates_outside_local_48_hour_period(self):
        values = {"name": "Zawody", "date": "2026-12-13", "location": "Test", "created_by": "o@example.test"}
        with self.test.begin() as conn:
            with self.assertRaises(ValueError):
                create_test_event(conn, self.metadata, values, self.now)
            self.assertEqual(conn.execute(select(self.metadata.tables["competitions"])).all(), [])

    def test_creation_uses_warsaw_date_and_actual_48_hours_across_dst(self):
        now = datetime(2026, 3, 28, 22, 30, tzinfo=timezone.utc)
        values = {"name": "TEST Zawody", "date": "2026-03-31", "location": "Test", "created_by": "o@example.test"}
        with self.test.begin() as conn:
            event_id, expires_at = create_test_event(conn, self.metadata, values, now)
            self.assertEqual(expires_at - now, timedelta(hours=48))
            name = conn.execute(select(self.metadata.tables["competitions"].c.name).where(
                self.metadata.tables["competitions"].c.id == event_id
            )).scalar_one()
            self.assertEqual(name, "TEST Zawody")


if __name__ == "__main__":
    unittest.main()
