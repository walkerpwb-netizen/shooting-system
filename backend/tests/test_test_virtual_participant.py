import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import create_engine, insert, select
from sqlalchemy.orm import sessionmaker

from database import Base
from models import Competition, User
from test_event_store import event_metadata

bootstrap_engine = create_engine("sqlite://")
Base.metadata.create_all(bootstrap_engine)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap_engine)):
    import main
bootstrap_engine.dispose()


class VirtualParticipantTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.primary = create_engine(f"sqlite:///{self.directory.name}/primary.db")
        self.isolated = create_engine(f"sqlite:///{self.directory.name}/test.db")
        Base.metadata.create_all(self.primary)
        self.metadata = event_metadata()
        self.metadata.create_all(self.isolated)
        self.owner = User(email="owner@example.test", role="organizer")
        self.previous_engine = getattr(main.app.state, "test_event_engine", None)
        main.app.state.test_event_engine = self.isolated
        self.engine_patch = patch("database.engine", self.primary)
        self.engine_patch.start()
        with self.primary.begin() as c:
            c.execute(insert(Competition.__table__).values(id=1, name="Real", date="2026-12-10", location="Real", created_by=self.owner.email))
        with self.isolated.begin() as c:
            c.execute(insert(self.metadata.tables["competitions"]).values(id=1, name="TEST", date="2026-12-10", location="Test", created_by=self.owner.email, status="published", entry_fee="50"))
            c.execute(insert(self.metadata.tables["test_event_lifetimes"]).values(competition_id=1, expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
            c.execute(insert(self.metadata.tables["disciplines"]).values(id=1, competition_id=1, name="IPSC", scoring_type="points", discipline_type="ipsc-pistol", shots_count=10))

    def tearDown(self):
        self.engine_patch.stop()
        main.app.state.test_event_engine = self.previous_engine
        self.isolated.dispose()
        self.primary.dispose()
        self.directory.cleanup()

    def test_creates_unconfirmed_virtual_shooter_only_in_test_database(self):
        result = main.generate_test_participant(1, self.owner)
        self.assertEqual(result["discipline_ids"], [1])
        with self.isolated.connect() as c:
            participant = c.execute(select(self.metadata.tables["competition_participants"])).mappings().one()
            entry = c.execute(select(self.metadata.tables["participant_disciplines"])).mappings().one()
            self.assertTrue(participant["user_email"].endswith("@test.invalid"))
            self.assertTrue(participant["first_name"].endswith(" Bot"))
            self.assertTrue(participant["last_name"].isalpha())
            self.assertEqual(result["name"], f"{participant['first_name']} {participant['last_name']}")
            self.assertRegex(participant["license_number"], r"^TEST-[0-9A-F]{7}$")
            self.assertEqual((participant["checked_in"], participant["paid"], participant["total_fee"]), (0, 0, "50.00"))
            self.assertIn(entry["division"], main.DYNAMIC_DISCIPLINE_DIVISIONS["ipsc-pistol"])
            self.assertEqual(entry["power_factor"], "minor")
        with self.primary.connect() as c:
            self.assertEqual(c.execute(select(Competition.__table__.c.name)).scalar_one(), "Real")
            self.assertEqual(c.execute(select(main.CompetitionParticipant.__table__)).all(), [])

    def test_manual_entry_is_isolated_confirmed_and_available_for_judging(self):
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["competitions"].update().values(status="started"))
        with sessionmaker(bind=self.primary)() as primary_db:
            primary_db.add(main.PzssCatalogClub(id=1, short_name="Klub", full_name="Klub Testowy", license_number="123", active=True))
            primary_db.commit()
            data = main.ManualParticipantData(first_name="Jan", last_name="Testowy", birth_date="1990-01-01",
                license_number="Brak", club="Klub", catalog_club_id=1,
                disciplines=[main.JoinDisciplineData(discipline_id=1, ammo_type="own", division="Production", power_factor="minor")])
            result = main.add_manual_test_participant(1, data, self.owner, primary_db)
            participant_id = result["participant"]["id"]
            self.assertEqual((result["participant"]["checked_in"], result["participant"]["paid"], result["participant"]["total_fee"]), (True, True, "50.00"))
            detail = main.get_organizer_test_event(1, self.owner, primary_db)
            self.assertEqual(detail["participants"][0]["first_name"], "Jan")
            with patch.object(main, "judge_can_access_discipline", return_value=True):
                shooters = main.get_test_event_judge_shooters(1, 1, self.owner, primary_db)
                self.assertEqual(shooters["shooters"][0]["participant_id"], participant_id)
                saved = main.save_test_event_judge_result(1, 1, main.JudgeResultData(participant_id=participant_id, points="42"), self.owner)
                self.assertEqual(saved["points"], "42")
            self.assertEqual(primary_db.query(main.CompetitionParticipant).count(), 0)
            self.assertEqual(primary_db.query(main.DisciplineResult).count(), 0)
        with self.isolated.connect() as c:
            participant = c.execute(select(self.metadata.tables["competition_participants"])).mappings().one()
            self.assertEqual((participant["catalog_club_id"], participant["club"]), (1, "Klub"))
            self.assertEqual(c.execute(select(self.metadata.tables["discipline_results"].c.points)).scalar_one(), "42")

    def test_manual_entry_in_real_competition_still_uses_real_database(self):
        data = main.ManualParticipantData(first_name="Jan", last_name="Realny", birth_date="1990-01-01",
            license_number="Brak", club="Brak", disciplines=[main.JoinDisciplineData(discipline_id=1, ammo_type="own")])
        with sessionmaker(bind=self.primary)() as primary_db:
            primary_db.get(Competition, 1).status = "started"
            primary_db.add(main.Discipline(id=1, competition_id=1, name="Pistolet", scoring_type="points", shots_count=10))
            primary_db.commit()
            with patch.object(main, "auto_complete_started_competitions"):
                result = main.organizer_add_manual_participant(1, data, self.owner, primary_db)
            self.assertTrue(result["participant"]["paid"])
            self.assertEqual(primary_db.query(main.CompetitionParticipant).one().last_name, "Realny")
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["competition_participants"])).all(), [])

    def test_manual_entry_for_published_event_only_on_event_day_in_both_databases(self):
        today = datetime.now(main.APP_TIMEZONE).date()
        data = main.ManualParticipantData(first_name="Jan", last_name="Testowy", birth_date="1990-01-01",
            license_number="Brak", club="Brak", disciplines=[main.JoinDisciplineData(discipline_id=1, ammo_type="own", division="Production", power_factor="minor")])
        with sessionmaker(bind=self.primary)() as primary_db:
            real = primary_db.get(Competition, 1)
            real.status, real.date = "published", today.isoformat()
            primary_db.add(main.Discipline(id=1, competition_id=1, name="IPSC", scoring_type="points", discipline_type="ipsc-pistol", shots_count=10))
            primary_db.commit()
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["competitions"].update().values(date=today.isoformat(), status="published"))
            with patch.object(main, "auto_complete_started_competitions"):
                self.assertTrue(main.get_organizer_competition(1, self.owner, primary_db)["manual_participant_allowed"])
                self.assertTrue(main.get_organizer_test_event(1, self.owner, primary_db)["manual_participant_allowed"])
                real_result = main.organizer_add_manual_participant(1, data, self.owner, primary_db)
                test_result = main.add_manual_test_participant(1, data, self.owner, primary_db)
            for result in (real_result, test_result):
                self.assertTrue(result["participant"]["paid"] and result["participant"]["checked_in"])
            self.assertEqual(primary_db.query(main.CompetitionParticipant).count(), 1)
            with self.isolated.connect() as c:
                self.assertEqual(len(c.execute(select(self.metadata.tables["competition_participants"])).all()), 1)
            for offset in (-1, 1):
                date_value = (today + timedelta(days=offset)).isoformat()
                real.date = date_value
                primary_db.commit()
                with self.isolated.begin() as c:
                    c.execute(self.metadata.tables["competitions"].update().values(date=date_value))
                with patch.object(main, "auto_complete_started_competitions"):
                    self.assertFalse(main.get_organizer_competition(1, self.owner, primary_db)["manual_participant_allowed"])
                    self.assertFalse(main.get_organizer_test_event(1, self.owner, primary_db)["manual_participant_allowed"])
                    with self.assertRaises(HTTPException):
                        main.organizer_add_manual_participant(1, data, self.owner, primary_db)
                    with self.assertRaises(HTTPException):
                        main.add_manual_test_participant(1, data, self.owner, primary_db)
            for status in ("draft", "completed", "cancelled"):
                real.status, real.date = status, today.isoformat()
                self.assertFalse(main.can_add_manual_participant(real))
            real.status, real.date = "started", (today - timedelta(days=1)).isoformat()
            self.assertTrue(main.can_add_manual_participant(real))

    def test_published_manual_entry_uses_polish_calendar_day(self):
        competition = Competition(date="2026-12-12", status="published", event_type="competition")
        before_midnight = datetime(2026, 12, 11, 22, 59, tzinfo=timezone.utc).astimezone(main.APP_TIMEZONE)
        after_midnight = datetime(2026, 12, 11, 23, 0, tzinfo=timezone.utc).astimezone(main.APP_TIMEZONE)
        with patch.object(main, "datetime", wraps=datetime) as clock:
            clock.now.return_value = before_midnight
            self.assertFalse(main.can_add_manual_participant(competition))
            clock.now.return_value = after_midnight
            self.assertTrue(main.can_add_manual_participant(competition))

    def test_manual_entry_checks_owner_status_expiry_and_limits(self):
        data = main.ManualParticipantData(first_name="Jan", last_name="Testowy", birth_date="1990-01-01",
            license_number="Brak", club="Brak", disciplines=[main.JoinDisciplineData(discipline_id=1, ammo_type="own", division="Production", power_factor="minor")])
        with sessionmaker(bind=self.primary)() as primary_db:
            with self.assertRaises(HTTPException):
                main.add_manual_test_participant(1, data, self.owner, primary_db)
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["competitions"].update().values(status="started", participant_limit=1))
            with self.assertRaises(HTTPException) as denied:
                main.add_manual_test_participant(1, data, User(email="other@example.test", role="organizer"), primary_db)
            self.assertEqual(denied.exception.status_code, 403)
            main.add_manual_test_participant(1, data, self.owner, primary_db)
            with self.assertRaises(HTTPException):
                main.add_manual_test_participant(1, data, self.owner, primary_db)
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
            with self.assertRaises(HTTPException) as expired:
                main.add_manual_test_participant(1, data, self.owner, primary_db)
            self.assertEqual(expired.exception.status_code, 404)

    def test_random_ammo_and_fee_in_published_and_started_events(self):
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["disciplines"].update().values(ammo_price="2.00"))
        for status, ammo_choice, expected_ammo, expected_fee in (
            ("published", 0, "own", "50.00"), ("started", 1, "club", "70.00")
        ):
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["competitions"].update().values(status=status))
            with patch.object(main.secrets, "randbelow", side_effect=[1, ammo_choice]):
                result = main.generate_test_participant(1, self.owner)
            with self.isolated.connect() as c:
                participant = c.execute(select(self.metadata.tables["competition_participants"]).where(
                    self.metadata.tables["competition_participants"].c.id == result["participant_id"])).mappings().one()
                entry = c.execute(select(self.metadata.tables["participant_disciplines"]).where(
                    self.metadata.tables["participant_disciplines"].c.participant_id == result["participant_id"])).mappings().one()
                self.assertEqual((entry["ammo_type"], participant["total_fee"]), (expected_ammo, expected_fee))
        with self.primary.connect() as c:
            self.assertEqual(c.execute(select(main.CompetitionParticipant.__table__)).all(), [])

    def test_generated_license_numbers_use_random_identifiers(self):
        identifiers = [UUID("12345678-0000-4000-8000-000000000000"), UUID("abcdef01-0000-4000-8000-000000000000")]
        with patch.object(main, "uuid4", side_effect=identifiers):
            main.generate_test_participant(1, self.owner)
            main.generate_test_participant(1, self.owner)
        with self.isolated.connect() as c:
            participants = self.metadata.tables["competition_participants"]
            licenses = c.execute(select(participants.c.license_number).order_by(participants.c.id)).scalars().all()
        self.assertEqual(licenses, ["TEST-1234567", "TEST-ABCDEF0"])

    def test_rejects_other_organizer_expired_event_and_full_event(self):
        with self.assertRaises(HTTPException) as denied:
            main.generate_test_participant(1, User(email="other@example.test", role="organizer"))
        self.assertEqual(denied.exception.status_code, 403)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
        with self.assertRaises(HTTPException) as expired:
            main.generate_test_participant(1, self.owner)
        self.assertEqual(expired.exception.status_code, 404)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
            c.execute(self.metadata.tables["competitions"].update().values(participant_limit=1))
        main.generate_test_participant(1, self.owner)
        with self.assertRaises(HTTPException) as full:
            main.generate_test_participant(1, self.owner)
        self.assertEqual(full.exception.status_code, 400)

    def test_generation_during_started_competition(self):
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["competitions"].update().values(status="started"))
        self.test_creates_unconfirmed_virtual_shooter_only_in_test_database()

    def test_draft_and_completed_competitions_are_not_supported(self):
        for status in ("draft", "completed"):
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["competitions"].update().values(status=status))
            with self.assertRaises(HTTPException) as error:
                main.generate_test_participant(1, self.owner)
            self.assertEqual(error.exception.status_code, 400)

    def test_http_route_requires_authentication(self):
        route = next(route for route in main.app.routes if getattr(route, "path", "") == "/test-events/{competition_id}/virtual-participants")
        self.assertIn("POST", route.methods)
        self.assertIn(main.get_current_organizer, [dependency.call for dependency in route.dependant.dependencies])

    def test_generated_clay_shooters_receive_distinct_squad_positions(self):
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["disciplines"].update().values(
                discipline_type="trap", clay_variant="trap-25", clay_series_count=1, shots_count=25
            ))
        with sessionmaker(bind=self.primary)() as primary_db:
            for _ in range(7):
                result = main.generate_test_participant(1, self.owner)
                main.update_test_event_payment_status(1, result["participant_id"], main.ParticipantPaymentStatusData(checked_in=True, paid=True), self.owner, primary_db)
        with self.isolated.connect() as c:
            table = self.metadata.tables["participant_disciplines"]
            positions = c.execute(select(table.c.squad_group_number, table.c.squad_position)).all()
        self.assertEqual(len(set(positions)), 7)
        self.assertEqual(sum(1 for group, _ in positions if group == 1), 6)
        self.assertEqual(sum(1 for group, _ in positions if group == 2), 1)


if __name__ == "__main__":
    unittest.main()
