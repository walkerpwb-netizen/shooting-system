import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO
from unittest.mock import patch

from fastapi import HTTPException
from openpyxl import load_workbook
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

    def test_finish_check_reads_only_the_test_database(self):
        from models import CompetitionParticipant
        created = main.create_isolated_test_event(self.data(), None, self.owner, self.db)
        event_id = created["competition_id"]
        with sessionmaker(bind=self.isolated)() as test_db:
            test_db.get(Competition, event_id).status = "started"
            test_db.add(CompetitionParticipant(competition_id=event_id, user_email="test@example.test", entry_type="shooter"))
            test_db.commit()
        self.assertEqual(main.check_test_event_finish(event_id, self.owner), {"unjudged_count": 1})
        self.assertEqual(self.db.query(CompetitionParticipant).count(), 0)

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

    def test_organizer_views_use_real_profiles_and_isolated_events(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        self.db.add(User(email="shooter@example.test", first_name="Jan", last_name="Kowalski", role="user"))
        self.db.commit()
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["competition_participants"].insert().values(
                competition_id=event_id, user_email="shooter@example.test", entry_type="shooter"
            ))
        listing = main.get_my_test_events(None, self.owner, self.db)
        self.assertEqual(len(listing), 1)
        self.assertEqual((listing[0]["id"], listing[0]["is_test"], listing[0]["shooters_count"]), (event_id, True, 1))
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertTrue(detail["is_test"])
        self.assertEqual(detail["participants"][0]["first_name"], "Jan")
        self.assertEqual(self.db.query(Competition).one().name, "Prawdziwe")
        other = User(email="other@example.test", role="organizer")
        self.assertEqual(main.get_my_test_events(None, other, self.db), [])
        with self.assertRaises(HTTPException) as denied:
            main.get_organizer_test_event(event_id, other, self.db)
        self.assertEqual(denied.exception.status_code, 403)

    def test_expired_events_are_hidden_even_before_cleanup(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(
                expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)
            ))
        self.assertEqual(main.get_my_test_events(None, self.owner, self.db), [])
        with self.assertRaises(HTTPException) as expired:
            main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual(expired.exception.status_code, 404)

    def test_test_event_lifecycle_never_updates_real_rankings(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        with self.assertRaises(HTTPException):
            main.publish_test_event(event_id, self.owner)
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        created = main.add_test_event_discipline(event_id, discipline, self.owner)
        self.assertGreater(created["discipline_id"], 0)
        self.assertEqual(main.publish_test_event(event_id, self.owner)["status"], "published")
        generated = main.generate_test_participant(event_id, self.owner)
        self.assertEqual(generated["discipline_ids"], [created["discipline_id"]])
        self.assertEqual(main.start_test_event(event_id, self.owner)["status"], "started")
        with patch.object(main, "refresh_ranking_and_achievement_entries", side_effect=AssertionError("ranking used")):
            self.assertEqual(main.finish_test_event(event_id, self.owner)["status"], "completed")
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual(detail["status"], "completed")
        self.assertEqual(len(detail["participants"]), 1)
        self.assertEqual(self.db.query(Competition).one().name, "Prawdziwe")

    def test_test_publication_never_sends_push_but_real_publication_still_does(self):
        competition_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        main.add_test_event_discipline(competition_id, discipline, self.owner)
        training_id = main.create_isolated_test_event(
            self.data(event_type="training", description="Program szkolenia", shooting_range_id=None),
            None, self.owner, self.db,
        )["competition_id"]
        real_event = self.db.query(Competition).one()
        real_event.event_type = "training"
        self.db.commit()

        with patch.object(main, "notify_new_published_event") as notify, \
             patch.object(main, "send_push_notifications") as send, \
             patch.object(main, "auto_complete_started_competitions"):
            self.assertEqual(main.publish_test_event(competition_id, self.owner)["status"], "published")
            self.assertEqual(main.publish_test_event(training_id, self.owner)["status"], "published")
            main.unpublish_test_event(competition_id, self.owner)
            main.publish_test_event(competition_id, self.owner)
            notify.assert_not_called()
            send.assert_not_called()

            main.publish_competition(real_event.id, self.owner, self.db)
            notify.assert_called_once()
            self.assertEqual(notify.call_args.args[0].name, "Prawdziwe")

    def test_lifecycle_rejects_other_organizer_and_expired_event(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        other = User(email="other@example.test", role="organizer")
        with self.assertRaises(HTTPException) as denied:
            main.publish_test_event(event_id, other)
        self.assertEqual(denied.exception.status_code, 403)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
        with self.assertRaises(HTTPException) as expired:
            main.publish_test_event(event_id, self.owner)
        self.assertEqual(expired.exception.status_code, 404)

    def test_edit_preserves_test_prefix_and_expiry_and_supports_discipline_changes(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        with self.isolated.connect() as c:
            original_expiry = c.execute(select(self.metadata.tables["test_event_lifetimes"].c.expires_at)).scalar_one()
        main.update_test_event(event_id, self.data(name="Poprawione"), self.owner, self.db)
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual(detail["name"], "TEST Poprawione")
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["test_event_lifetimes"].c.expires_at)).scalar_one(), original_expiry)
        invalid_date = (original_expiry.date() + timedelta(days=1)).isoformat()
        with self.assertRaises(HTTPException):
            main.update_test_event(event_id, self.data(date=invalid_date), self.owner, self.db)
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.publish_test_event(event_id, self.owner)
        main.unpublish_test_event(event_id, self.owner)
        discipline.name = "Poprawiona konkurencja"
        main.update_test_event_discipline(event_id, discipline_id, discipline, self.owner)
        self.assertEqual(main.get_organizer_test_event(event_id, self.owner, self.db)["disciplines"][0]["name"], discipline.name)
        main.delete_test_event_discipline(event_id, discipline_id, self.owner)
        self.assertEqual(main.get_organizer_test_event(event_id, self.owner, self.db)["disciplines"], [])

    def test_remove_test_judge_assignment_preserves_other_assignments_and_real_data(self):
        judge = User(email="judge@example.test", first_name="Anna", last_name="Nowak", role="judge", is_active=1)
        self.db.add(judge)
        self.db.add(main.Discipline(id=1, competition_id=1, name="Realna", scoring_type="points", shots_count=10))
        self.db.add(main.CompetitionParticipant(id=1, competition_id=1, user_email=judge.email, entry_type="judge"))
        self.db.add(main.JudgeInvitation(id=1, competition_id=1, judge_email=judge.email, discipline_id=1))
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        self.assertEqual(event_id, 1)
        discipline = main.DisciplineData(name="Testowa", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        first = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        second = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.invite_test_event_judge(event_id, main.JudgeInvitationData(judge_email=judge.email, discipline_ids=[first, second]), self.owner, self.db)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["competitions"].update().values(status="started"))
            c.execute(self.metadata.tables["competition_participants"].insert().values(id=10, competition_id=event_id,
                user_email="shooter@example.test", entry_type="shooter"))
            c.execute(self.metadata.tables["discipline_results"].insert().values(competition_id=event_id, discipline_id=first,
                participant_id=10, judge_email=judge.email, points="95"))
        removal = main.JudgeAssignmentRemovalData(judge_email=judge.email, discipline_id=first)
        with self.assertRaises(HTTPException) as denied:
            main.remove_test_event_judge_assignment(event_id, removal, User(email="other@example.test", role="organizer"))
        self.assertEqual(denied.exception.status_code, 403)
        main.remove_test_event_judge_assignment(event_id, removal, self.owner)
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual([row["discipline_id"] for row in detail["judge_assignments"]], [second])
        with sessionmaker(bind=self.isolated)() as test_db:
            self.assertFalse(main.judge_can_access_discipline(judge, event_id, first, test_db))
            self.assertTrue(main.judge_can_access_discipline(judge, event_id, second, test_db))
            self.assertEqual(test_db.query(main.DisciplineResult).one().points, "95")
        main.remove_test_event_judge_assignment(event_id, main.JudgeAssignmentRemovalData(judge_email=judge.email, discipline_id=second), self.owner)
        self.assertEqual(main.get_organizer_test_event(event_id, self.owner, self.db)["judge_assignments"], [])
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["discipline_results"].c.points)).scalar_one(), "95")
            self.assertEqual(c.execute(select(self.metadata.tables["competition_participants"].c.user_email)).scalars().all(), ["shooter@example.test"])
        self.assertEqual(self.db.query(main.JudgeInvitation).one().judge_email, judge.email)
        self.assertEqual(self.db.query(main.CompetitionParticipant).one().user_email, judge.email)

    def test_remove_test_head_judge_checks_expiry_and_revokes_assignment(self):
        judge = User(email="head@example.test", first_name="Adam", last_name="Nowak", role="judge", is_active=1)
        self.db.add(judge)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        main.invite_test_event_judge(event_id, main.JudgeInvitationData(judge_email=judge.email, is_head_judge=True), self.owner, self.db)
        data = main.JudgeAssignmentRemovalData(judge_email=judge.email)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
        with self.assertRaises(HTTPException) as expired:
            main.remove_test_event_judge_assignment(event_id, data, self.owner)
        self.assertEqual(expired.exception.status_code, 404)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["test_event_lifetimes"].update().values(expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
        main.remove_test_event_judge_assignment(event_id, data, self.owner)
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual(detail["head_judge_name"], "")
        self.assertEqual(detail["judges"], [])

    def test_judge_uses_real_account_and_assignment_stays_in_test_database(self):
        judge = User(email="judge@example.test", first_name="Anna", last_name="Nowak", role="judge", is_active=1)
        self.db.add(judge)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        search = main.search_test_event_judges(event_id, "Anna Now", self.owner, self.db)
        self.assertEqual(len(search), 1)
        with self.assertRaises(HTTPException) as denied_search:
            main.search_test_event_judges(event_id, "Anna", User(email="other@example.test", role="organizer"), self.db)
        self.assertEqual(denied_search.exception.status_code, 403)
        invitation = main.JudgeInvitationData(judge_email=judge.email, discipline_ids=[discipline_id])
        main.invite_test_event_judge(event_id, invitation, self.owner, self.db)
        detail = main.get_organizer_test_event(event_id, self.owner, self.db)
        self.assertEqual(detail["judges"][0]["first_name"], "Anna")
        with sessionmaker(bind=self.isolated)() as test_db:
            self.assertTrue(main.judge_can_access_discipline(judge, event_id, discipline_id, test_db))
        self.assertEqual(self.db.query(main.JudgeInvitation).count(), 0)
        with self.assertRaises(HTTPException):
            main.invite_test_event_judge(event_id, invitation, self.owner, self.db)
        main.publish_test_event(event_id, self.owner)
        main.start_test_event(event_id, self.owner)
        virtual = main.generate_test_participant(event_id, self.owner)
        main.update_test_event_payment_status(event_id, virtual["participant_id"], main.ParticipantPaymentStatusData(checked_in=True, paid=True), self.owner, self.db)
        listed = main.get_judge_test_events(judge)
        self.assertEqual((len(listed), listed[0]["id"], listed[0]["is_test"]), (1, event_id, True))
        self.assertEqual(main.get_judge_test_events(User(email="other@example.test", role="judge")), [])
        shooters = main.get_test_event_judge_shooters(event_id, discipline_id, judge, self.db)
        self.assertEqual(shooters["shooters"][0]["participant_id"], virtual["participant_id"])
        counts = main.get_judge_test_events(judge)[0]["disciplines"][0]
        self.assertEqual((counts["scored_shooters_count"], counts["shooters_count"]), (0, 1))
        score = main.JudgeResultData(participant_id=virtual["participant_id"], points="95")
        with self.assertRaises(HTTPException) as denied:
            main.save_test_event_judge_result(event_id, discipline_id, score, User(email="other@example.test", role="judge"))
        self.assertEqual(denied.exception.status_code, 403)
        saved = main.save_test_event_judge_result(event_id, discipline_id, score, judge)
        self.assertEqual(saved["points"], "95")
        counts = main.get_judge_test_events(judge)[0]["disciplines"][0]
        self.assertEqual((counts["scored_shooters_count"], counts["shooters_count"]), (1, 1))
        self.assertEqual(main.judge_competitions_for_user(judge, self.db), [])
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["discipline_results"].c.points)).scalar_one(), "95")
        self.assertEqual(self.db.query(main.DisciplineResult).count(), 0)
        with self.assertRaises(HTTPException) as premium_required:
            main.get_live_test_competitions(self.owner)
        self.assertEqual(premium_required.exception.status_code, 403)
        with patch.object(main, "require_active_premium"):
            events = main.get_live_test_competitions(self.owner)
            self.assertEqual([(event["id"], event["is_test"]) for event in events], [(event_id, True)])
            detail = main.get_live_test_competition(event_id, self.owner)
            self.assertEqual(detail["categories"][0]["id"], f"discipline-{discipline_id}")
            results = main.get_live_test_category(event_id, f"discipline-{discipline_id}", self.owner, self.db)
            self.assertTrue(results["competition"]["is_test"])
            self.assertEqual(results["shooters"][0]["points"], "95")
            self.assertEqual(results["shooters"][0]["participant_id"], virtual["participant_id"])
            with self.isolated.begin() as c:
                c.execute(self.metadata.tables["test_event_lifetimes"].update().values(
                    expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
            self.assertEqual(main.get_live_test_competitions(self.owner), [])
            with self.assertRaises(HTTPException) as expired:
                main.get_live_test_category(event_id, f"discipline-{discipline_id}", self.owner, self.db)
            self.assertEqual(expired.exception.status_code, 404)

    def test_completed_test_event_exports_are_isolated_and_match_normal_layout(self):
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.publish_test_event(event_id, self.owner)
        participant_id = main.generate_test_participant(event_id, self.owner)["participant_id"]
        main.start_test_event(event_id, self.owner)
        main.update_test_event_payment_status(event_id, participant_id, main.ParticipantPaymentStatusData(checked_in=True, paid=True), self.owner, self.db)
        with self.assertRaises(HTTPException) as not_completed:
            main.download_test_event_results_pdf(event_id, self.owner, self.db)
        self.assertEqual(not_completed.exception.status_code, 400)
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["discipline_results"].insert().values(
                competition_id=event_id, discipline_id=discipline_id, participant_id=participant_id,
                judge_email="judge@example.test", points="95"))
        main.finish_test_event(event_id, self.owner)
        other = User(email="other@example.test", role="organizer")
        with self.assertRaises(HTTPException) as denied:
            main.download_test_event_results_excel(event_id, other, self.db)
        self.assertEqual(denied.exception.status_code, 403)

        pdf = main.download_test_event_results_pdf(event_id, self.owner, self.db)
        self.assertTrue(pdf.body.startswith(b"%PDF"))
        self.assertIn(b"TEST", pdf.body)
        self.assertIn(b"95", pdf.body)
        excel = main.download_test_event_results_excel(event_id, self.owner, self.db)
        sheet = load_workbook(BytesIO(excel.body)).active
        self.assertEqual(sheet.title, "Pistolet")
        self.assertEqual(sheet["F2"].value, 95)
        self.assertRegex(sheet["E2"].value, r"^TEST-[0-9A-F]{7}$")
        officials = main.PzssCommuniqueOfficials(technical_delegate="Jan Nowak", rts_chair="Anna Kowalska", head_judge="Zmieniony Sędzia")
        self.db.add_all([
            User(email="testjudge@example.test", first_name="Maria", last_name="Testowa", role="judge"),
            User(email="realjudge@example.test", first_name="Adam", last_name="Rzeczywisty", role="judge"),
            main.CompetitionParticipant(competition_id=1, user_email="realjudge@example.test", entry_type="judge", is_head_judge=1),
        ])
        self.db.commit()
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["competition_participants"].insert().values(
                competition_id=event_id, user_email="testjudge@example.test", entry_type="judge", is_head_judge=1))
        self.assertEqual(main.get_organizer_test_event(event_id, self.owner, self.db)["head_judge_name"], "Testowa Maria")
        with self.isolated.begin() as c:
            c.execute(self.metadata.tables["pzss_communiques"].insert().values(competition_id=event_id, pdf=b"%PDF-old-format"))
        with self.assertRaises(HTTPException) as obsolete:
            main.get_test_event_pzss_pdf(event_id, self.owner)
        self.assertEqual(obsolete.exception.status_code, 409)
        drawn_text = []
        original_draw_text = main.ImageDraw.ImageDraw.text
        def record_text(draw, xy, text, *args, **kwargs):
            drawn_text.append(str(text))
            return original_draw_text(draw, xy, text, *args, **kwargs)
        with patch.object(main.ImageDraw.ImageDraw, "text", autospec=True, side_effect=record_text), \
             patch.object(main, "build_test_results_template_pdf", wraps=main.build_test_results_template_pdf) as build:
            report = main.generate_test_event_pzss_pdf(event_id, officials, self.owner, self.db)
            self.assertFalse(build.call_args.kwargs["test_mode"])
            self.assertTrue(build.call_args.kwargs["pzss_license_only"])
        self.assertIn(sheet["E2"].value, drawn_text)
        self.assertGreaterEqual(drawn_text.count("Zmieniony Sędzia"), 2)
        self.assertNotIn("Testowa Maria", drawn_text)
        self.assertTrue(report.body.startswith(b"%PDF"))
        self.assertEqual(main.get_test_event_pzss_pdf(event_id, self.owner).body, report.body)
        self.assertEqual(self.db.query(main.PzssCommunique).count(), 0)
        main.delete_isolated_test_event(event_id, self.owner)
        with self.isolated.connect() as c:
            self.assertEqual(c.execute(select(self.metadata.tables["pzss_communiques"])).all(), [])
        self.assertEqual(self.db.query(Competition).one().name, "Prawdziwe")

    def test_real_shooter_must_acknowledge_free_test_event_and_never_writes_to_real_event(self):
        shooter = User(email="shooter@example.test", first_name="Jan", last_name="Kowalski", role="shooter",
                       is_active=1, birth_date="1990-01-01", voivodeship="mazowieckie", no_club=1, no_license=1)
        self.db.add(shooter)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(entry_fee="100"), None, self.owner, self.db)["competition_id"]
        self.assertEqual(main.get_public_test_events("competition"), [])
        with self.assertRaises(HTTPException) as draft:
            main.get_public_test_event(event_id, None, self.db)
        self.assertEqual(draft.exception.status_code, 404)
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.publish_test_event(event_id, self.owner)
        public = main.get_public_test_event(event_id, None, self.db)
        self.assertTrue(public["is_test"])
        self.assertEqual(public["name"], "TEST Nowe zawody")
        self.assertEqual(len(main.get_public_test_events("competition")), 1)
        selection = [main.JoinDisciplineData(discipline_id=discipline_id, ammo_type="own")]
        with self.assertRaises(HTTPException):
            main.join_test_event(event_id, main.JoinTestEventData(disciplines=selection), shooter)
        result = main.join_test_event(event_id, main.JoinTestEventData(disciplines=selection, test_acknowledged=True), shooter)
        self.assertEqual((result["fee"], result["discipline_ids"]), ("100.00", [discipline_id]))
        self.assertEqual(main.get_my_test_event_entry(event_id, shooter)["discipline_ids"], [discipline_id])
        public = main.get_public_test_event(event_id, None, self.db)
        self.assertEqual(public["participants"][0]["first_name"], "Jan")
        self.assertEqual(public["participants"][0]["user_email"], "")
        with self.isolated.connect() as c:
            participant = c.execute(select(self.metadata.tables["competition_participants"])).mappings().one()
            self.assertEqual((participant["user_email"], participant["total_fee"]), (shooter.email, "100.00"))
        self.assertEqual(self.db.query(main.CompetitionParticipant).count(), 0)
        with self.assertRaises(HTTPException):
            main.join_test_event(event_id, main.JoinTestEventData(disciplines=selection, test_acknowledged=True), shooter)
        self.assertEqual(main.get_my_test_event_entries(shooter), {str(event_id): "shooter"})
        main.leave_test_event(event_id, shooter, self.db)
        self.assertEqual(main.get_my_test_event_entries(shooter), {})
        self.assertEqual(self.db.query(main.CompetitionParticipant).count(), 0)

    def test_organizer_adds_real_shooter_only_to_test_event(self):
        shooter = User(email="added@example.test", first_name="Jan", last_name="Kowalski", role="shooter",
                       is_active=1, birth_date="1990-01-01", voivodeship="mazowieckie", no_club=1, no_license=1)
        self.db.add(shooter)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m",
                                         scoring_type="points", shots_count=10, ammo_type="own", ammo_price="")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.publish_test_event(event_id, self.owner)
        self.assertEqual(main.search_test_event_participants(event_id, "Jan Kow", self.owner, self.db)[0]["id"], shooter.id)
        with self.assertRaises(HTTPException):
            main.search_test_event_participants(event_id, "Jan", User(email="other@example.test", role="organizer"), self.db)
        selection = main.JoinCompetitionData(disciplines=[main.JoinDisciplineData(discipline_id=discipline_id, ammo_type="own")])
        with self.assertRaises(HTTPException):
            main.add_real_test_event_participant(event_id, shooter.id, selection, User(email="other@example.test", role="organizer"), self.db)
        self.assertEqual(main.add_real_test_event_participant(event_id, shooter.id, selection, self.owner, self.db)["fee"], "0.00")
        self.assertEqual(main.get_my_test_event_entry(event_id, shooter)["discipline_ids"], [discipline_id])
        self.assertEqual(self.db.query(main.CompetitionParticipant).count(), 0)

    def test_test_payment_simulates_normal_fees_and_changes_only_test_records(self):
        shooter = User(email="fees@example.test", first_name="Jan", last_name="Kowalski", role="shooter",
                       is_active=1, birth_date="1990-01-01", voivodeship="mazowieckie", no_club=1, no_license=1)
        self.db.add(shooter)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(entry_fee="100"), None, self.owner, self.db)["competition_id"]
        discipline = main.DisciplineData(name="Pistolet", description="", discipline_type="pistol-air-10m", scoring_type="points",
                                         shots_count=10, ammo_type="club", ammo_price="2")
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        second = main.DisciplineData(name="Druga", description="", discipline_type="pistol-air-10m", scoring_type="points",
                                     shots_count=5, ammo_type="club", ammo_price="3")
        second_id = main.add_test_event_discipline(event_id, second, self.owner)["discipline_id"]
        main.publish_test_event(event_id, self.owner)
        selection = [main.JoinDisciplineData(discipline_id=discipline_id, ammo_type="club")]
        participant = main.join_test_event(event_id, main.JoinTestEventData(disciplines=selection, test_acknowledged=True), shooter)
        self.assertEqual(participant["fee"], "120.00")
        listing = main.get_test_event_payments(event_id, self.owner, self.db)
        self.assertEqual((listing["participants"][0]["total_fee"], listing["participants"][0]["paid"], listing["participants"][0]["checked_in"]), ("120.00", False, False))
        with self.assertRaises(HTTPException):
            main.update_test_event_payment_status(event_id, participant["participant_id"], main.ParticipantPaymentStatusData(paid=True), User(email="other@example.test", role="organizer"), self.db)
        updated = main.update_test_event_payment_status(event_id, participant["participant_id"], main.ParticipantPaymentStatusData(paid=True, checked_in=True), self.owner, self.db)
        self.assertTrue(updated["participant"]["paid"] and updated["participant"]["checked_in"])
        entry = main.get_my_test_event_entry(event_id, shooter)
        self.assertTrue(entry["paid"] and entry["checked_in"])
        main.start_test_event(event_id, self.owner)
        extra = main.add_test_event_participant_discipline(event_id, participant["participant_id"], main.ParticipantDisciplineAddData(discipline_id=second_id, ammo_type="club"), self.owner, self.db)
        self.assertEqual((extra["fee_difference"], extra["participant"]["total_fee"]), ("15.00", "135.00"))
        self.assertEqual(self.db.query(main.CompetitionParticipant).count(), 0)

    def test_judge_can_score_a_dynamic_stage_without_changing_real_results(self):
        judge = User(email="judge@example.test", first_name="Anna", last_name="Nowak", role="judge", is_active=1)
        self.db.add(judge)
        self.db.commit()
        event_id = main.create_isolated_test_event(self.data(), None, self.owner, self.db)["competition_id"]
        stage = main.CompetitionStageData(stage_number=1, name="Stage", poppers=7, popper_points=10, min_rounds=7,
            penalty_miss="0", penalty_procedural="-20", penalty_extra_shot="-30",
            custom_penalties=[main.CustomPenaltyData(name="Kara", value="-5")])
        discipline = main.DisciplineData(name="IPSC", description="", discipline_type="ipsc-pistol",
            scoring_type="points", shots_count=7, ammo_type="own", ammo_price="", stages=[stage])
        discipline_id = main.add_test_event_discipline(event_id, discipline, self.owner)["discipline_id"]
        main.invite_test_event_judge(event_id, main.JudgeInvitationData(judge_email=judge.email, discipline_ids=[discipline_id]), self.owner, self.db)
        main.publish_test_event(event_id, self.owner)
        virtual = main.generate_test_participant(event_id, self.owner)
        main.start_test_event(event_id, self.owner)
        with self.isolated.connect() as c:
            stage_id = c.execute(select(self.metadata.tables["competition_stages"].c.id)).scalar_one()
        score = main.StageScoreData(competitor_id=virtual["participant_id"], time_seconds="10", popper_hits=7,
            procedurals=1, extra_shots=1, custom_penalties=[main.StageScoreCustomPenaltyData(name="Kara", count=1, value="-5")])
        result = main.save_test_event_stage_score(event_id, discipline_id, stage_id, score, judge, self.db)
        self.assertEqual(result["score"]["competitor_id"], virtual["participant_id"])
        self.assertEqual(float(result["score"]["penalty_points"]), -55)
        self.assertEqual(float(result["score"]["final_points"]), 15)
        self.assertEqual(float(result["score"]["hit_factor"]), 1.5)
        self.assertEqual(len(result["classification"]), 1)
        self.assertEqual(main.get_test_event_stage(event_id, discipline_id, stage_id, judge)["id"], stage_id)
        self.assertEqual(len(main.get_test_event_stages(event_id, discipline_id, judge)), 1)
        self.assertEqual(len(main.get_test_event_stage_classification(event_id, discipline_id, stage_id, judge, self.db)), 1)
        self.assertEqual(len(main.get_test_event_dynamic_classification(event_id, discipline_id, judge, self.db)), 1)
        with self.assertRaises(HTTPException) as denied:
            main.get_test_event_stages(event_id, discipline_id, User(email="other@example.test", role="judge"))
        self.assertEqual(denied.exception.status_code, 403)
        self.assertEqual(self.db.query(main.StageScore).count(), 0)
        self.assertEqual(self.db.query(main.DisciplineResult).count(), 0)


if __name__ == "__main__":
    unittest.main()
