import unittest
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from database import Base
from models import Competition, PzssCommunique, User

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
        self.officials = main.PzssCommuniqueOfficials(technical_delegate=" Jan Kowalski ", rts_chair="Anna Nowak")

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_pdf_is_saved_once_and_survives_new_session(self):
        with patch.object(main, "build_pzss_communiques_pdf", return_value=b"%PDF-first") as build:
            self.assertEqual(main.generate_and_save_pzss_pdf(self.competition, self.officials, self.db), b"%PDF-first")
            build.assert_called_once_with(self.competition, self.db, "Jan Kowalski", "Anna Nowak")
        self.db.close()
        self.db = self.sessions()
        competition = self.db.get(Competition, 1)
        with patch.object(main, "build_pzss_communiques_pdf", side_effect=AssertionError("regenerated")):
            self.assertEqual(main.generate_and_save_pzss_pdf(competition, self.officials, self.db), b"%PDF-first")
            self.assertEqual(main.saved_pzss_pdf(1, self.db), b"%PDF-first")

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
