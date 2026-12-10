import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from database import Base
from models import Competition, ShootingRange, User
from test_event_store import event_metadata

bootstrap = create_engine("sqlite://")
Base.metadata.create_all(bootstrap)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap)):
    import main
bootstrap.dispose()


class TestEventCreationTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.primary = create_engine(f"sqlite:///{self.directory.name}/primary.db")
        self.isolated = create_engine(f"sqlite:///{self.directory.name}/test.db")
        Base.metadata.create_all(self.primary)
        self.metadata = event_metadata()
        self.metadata.create_all(self.isolated)
        self.db = sessionmaker(bind=self.primary)()
        self.owner = User(email="organizer@example.test", role="organizer", organizer_name="Organizator")
        self.previous_engine = getattr(main.app.state, "test_event_engine", None)
        main.app.state.test_event_engine = self.isolated
        self.engine_patch = patch("database.engine", self.primary)
        self.engine_patch.start()
        self.db.add(ShootingRange(id=1, range_id="range-1", name="Strzelnica", phone="", website="", latitude=52, longitude=21,
                                  created_at="2026-01-01", updated_at="2026-01-01"))
        self.db.add(Competition(id=1, name="Prawdziwe", date="2026-12-10", location="Real", created_by=self.owner.email))
        self.db.commit()

    def tearDown(self):
        self.engine_patch.stop()
        main.app.state.test_event_engine = self.previous_engine
        self.db.close()
        self.isolated.dispose()
        self.primary.dispose()
        self.directory.cleanup()

    def data(self, **kwargs):
        values = {"name": "Nowe zawody", "date": datetime.now(main.APP_TIMEZONE).date().isoformat(),
                  "location": "Dowolne", "shooting_range_id": 1, "requires_licensed_judge": False}
        values.update(kwargs)
        return main.CompetitionData(**values)

    def test_draft_and_expiry_are_saved_only_in_test_database(self):
        before = datetime.now(timezone.utc)
        result = main.create_isolated_test_event(self.data(pzss_license_calendar=True), None, self.owner, self.db)
        after = datetime.now(timezone.utc)
        self.assertTrue(result["is_test"])
        deadline = datetime.fromisoformat(result["expires_at"])
        self.assertLessEqual(before + timedelta(hours=48), deadline)
        self.assertLessEqual(deadline, after + timedelta(hours=48))
        with self.isolated.connect() as c:
            event = c.execute(select(self.metadata.tables["competitions"])).mappings().one()
            self.assertEqual((event["name"], event["location"], event["status"]), ("TEST Nowe zawody", "Strzelnica", "draft"))
            self.assertEqual(event["pzss_license_calendar"], 0)
            self.assertEqual(len(c.execute(select(self.metadata.tables["test_event_lifetimes"])).all()), 1)
        self.assertEqual(self.db.query(Competition).one().name, "Prawdziwe")

    def test_rejects_date_beyond_48_hours_without_writes(self):
        later = (datetime.now(main.APP_TIMEZONE).date() + timedelta(days=4)).isoformat()
        with self.assertRaises(HTTPException) as error:
            main.create_isolated_test_event(self.data(date=later), None, self.owner, self.db)
        self.assertEqual(error.exception.status_code, 400)
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["competitions"])).all(), [])

    def test_training_requires_description_and_organizer(self):
        with self.assertRaises(HTTPException):
            main.create_isolated_test_event(self.data(event_type="training", description=""), None, self.owner, self.db)
        result = main.create_isolated_test_event(self.data(event_type="training", description="Program szkolenia", shooting_range_id=None), None, self.owner, self.db)
        self.assertTrue(result["is_test"])

    def test_endpoint_requires_organizer_dependency(self):
        route = next(route for route in main.app.routes if getattr(route, "path", "") == "/test-events")
        self.assertIn(main.get_current_organizer, [dependency.call for dependency in route.dependant.dependencies])

    def test_rejects_another_club_context_and_invalid_logo(self):
        with self.assertRaises(HTTPException) as unauthorized:
            main.create_isolated_test_event(self.data(), 123, self.owner, self.db)
        self.assertEqual(unauthorized.exception.status_code, 403)
        with self.assertRaises(HTTPException) as bad_logo:
            main.create_isolated_test_event(self.data(organizer_logo="data:image/png;base64,bm90YW5pbWFnZQ=="), None, self.owner, self.db)
        self.assertEqual(bad_logo.exception.status_code, 400)
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["competitions"])).all(), [])

    def test_owner_can_delete_test_event_in_every_status_without_touching_real_event(self):
        for status in ("draft", "published", "started", "completed", "cancelled"):
            with self.subTest(status=status):
                event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
                with self.isolated.begin() as c:
                    table = self.metadata.tables["competitions"]
                    c.execute(table.update().where(table.c.id == event_id).values(status=status))
                with self.assertRaises(HTTPException) as denied:
                    main.delete_isolated_test_event(event_id, User(email="other@example.test", role="organizer"))
                self.assertEqual(denied.exception.status_code, 403)
                main.delete_isolated_test_event(event_id, self.owner)
                with self.isolated.connect() as c:
                    self.assertEqual(c.execute(select(self.metadata.tables["competitions"])).all(), [])
                    self.assertEqual(c.execute(select(self.metadata.tables["test_event_lifetimes"])).all(), [])
                self.assertEqual(self.db.query(Competition).one().name, "Prawdziwe")


if __name__ == "__main__":
    unittest.main()
