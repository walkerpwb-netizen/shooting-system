import unittest
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from database import Base
from models import Competition, CompetitionParticipant, PzssCommunique, User

bootstrap_engine = create_engine("sqlite://")
Base.metadata.create_all(bootstrap_engine)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap_engine)):
    import main
bootstrap_engine.dispose()


class PzssCommuniqueStorageTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        event.listen(self.engine, "connect", lambda connection, _: connection.execute("PRAGMA foreign_keys=ON"))
        Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(bind=self.engine)
        self.db = self.sessions()
        self.competition = Competition(id=1, name="Test", date="2026-01-01", location="Test", status="completed", created_by="owner@example.test")
        self.db.add(self.competition)
        self.db.commit()
        self.officials = main.PzssCommuniqueOfficials(technical_delegate=" Jan Kowalski ", rts_chair="Anna Nowak", head_judge=" Maria Sędzia ")

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_pdf_is_saved_once_and_survives_new_session(self):
        with patch.object(main, "build_pzss_communiques_pdf", return_value=b"%PDF-first") as build:
            self.assertEqual(main.generate_and_save_pzss_pdf(self.competition, self.officials, self.db), b"%PDF-first")
            build.assert_called_once_with(self.competition, self.db, "Jan Kowalski", "Anna Nowak", "Maria Sędzia")
        self.db.close()
        self.db = self.sessions()
        competition = self.db.get(Competition, 1)
        with patch.object(main, "build_pzss_communiques_pdf", side_effect=AssertionError("regenerated")):
            self.assertEqual(main.generate_and_save_pzss_pdf(competition, self.officials, self.db), b"%PDF-first")
            self.assertEqual(main.saved_pzss_pdf(1, self.db), b"%PDF-first")

    def test_prefill_and_pdf_use_editable_head_judge(self):
        self.db.add(User(email="judge@example.test", first_name="Jan", last_name="Kowalski", role="judge"))
        self.db.add(CompetitionParticipant(competition_id=1, user_email="judge@example.test", entry_type="judge", is_head_judge=1))
        self.db.commit()
        owner = User(email="owner@example.test", role="organizer")
        with patch.object(main, "auto_complete_started_competitions"):
            detail = main.get_organizer_competition(1, owner, self.db)
        self.assertEqual(detail["head_judge_name"], "Kowalski Jan")
        drawn = []
        original = main.ImageDraw.ImageDraw.text
        def record(draw, xy, text, *args, **kwargs):
            drawn.append(str(text))
            return original(draw, xy, text, *args, **kwargs)
        with patch.object(main.ImageDraw.ImageDraw, "text", autospec=True, side_effect=record):
            pdf = main.generate_and_save_pzss_pdf(self.competition, self.officials, self.db)
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertGreaterEqual(drawn.count("Maria Sędzia"), 2)
        self.assertNotIn("Kowalski Jan", drawn)
        self.assertEqual(main.saved_pzss_pdf(1, self.db), pdf)

    def test_head_judge_is_required_and_may_be_brak(self):
        officials = main.PzssCommuniqueOfficials(technical_delegate="Jan", rts_chair="Anna", head_judge="  ")
        with self.assertRaises(HTTPException):
            officials.cleaned_names()
        officials.head_judge = " Brak "
        self.assertEqual(officials.cleaned_names()[-1], "Brak")
        self.assertEqual(main.organizer_competition_detail_row(self.competition, self.db)["head_judge_name"], "")

    def test_pdf_includes_brak_when_other_judges_exist(self):
        self.db.add(CompetitionParticipant(competition_id=1, user_email="other@example.test", first_name="Ewa", last_name="Nowak", entry_type="judge", is_head_judge=0))
        self.db.commit()
        officials = main.PzssCommuniqueOfficials(technical_delegate="Jan", rts_chair="Anna", head_judge="Brak")
        drawn = []
        original = main.ImageDraw.ImageDraw.text
        def record(draw, xy, text, *args, **kwargs):
            drawn.append(str(text))
            return original(draw, xy, text, *args, **kwargs)
        with patch.object(main.ImageDraw.ImageDraw, "text", autospec=True, side_effect=record):
            main.generate_and_save_pzss_pdf(self.competition, officials, self.db)
        self.assertGreaterEqual(drawn.count("Brak"), 2)
        self.assertIn("Nowak Ewa", drawn)

    def test_missing_and_failed_generation_do_not_save(self):
        with self.assertRaises(HTTPException) as error:
            main.saved_pzss_pdf(1, self.db)
        self.assertEqual(error.exception.status_code, 404)
        with patch.object(main, "build_pzss_communiques_pdf", side_effect=RuntimeError("failure")):
            with self.assertRaises(RuntimeError):
                main.generate_and_save_pzss_pdf(self.competition, self.officials, self.db)
        self.assertIsNone(self.db.get(PzssCommunique, 1))

    def test_download_requires_competition_owner(self):
        self.db.add(PzssCommunique(competition_id=1, pdf=b"%PDF"))
        self.db.commit()
        owner = User(email="owner@example.test", role="organizer")
        other = User(email="other@example.test", role="organizer")
        with patch.object(main, "auto_complete_started_competitions"):
            response = main.get_organizer_pzss_communiques_pdf(1, owner, self.db)
            self.assertEqual(response.body, b"%PDF")
            with self.assertRaises(HTTPException) as error:
                main.get_organizer_pzss_communiques_pdf(1, other, self.db)
            self.assertEqual(error.exception.status_code, 403)

    def test_deleting_competition_deletes_pdf(self):
        self.db.add(PzssCommunique(competition_id=1, pdf=b"%PDF"))
        self.db.commit()
        self.db.delete(self.competition)
        self.db.commit()
        self.assertIsNone(self.db.get(PzssCommunique, 1))


if __name__ == "__main__":
    unittest.main()
