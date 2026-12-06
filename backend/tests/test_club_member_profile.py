import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from database import Base
from models import CompetitionParticipant, User

bootstrap_engine = create_engine("sqlite://")
Base.metadata.create_all(bootstrap_engine)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap_engine)):
    import main
bootstrap_engine.dispose()


class ClubMemberProfileTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.club = User(email="club@example.test", account_type="pzss_club", pzss_club_status="approved", is_active=1)
        self.other_club = User(email="other@example.test", account_type="pzss_club", pzss_club_status="approved", is_active=1)
        self.db.add_all([self.club, self.other_club])
        self.db.flush()
        self.member = User(email="member@example.test", first_name="Jan", last_name="Kowalski", phone_number="123456789", birth_date="2000-01-01", license_number="123", verified_club_id=self.club.id, club_membership_status="pending")
        self.db.add(self.member)
        self.db.commit()
        for item in [patch("main.user_achievements", return_value=[]), patch("main.user_license_starts", return_value={})]:
            item.start()
            self.addCleanup(item.stop)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_access_is_limited_to_approved_owning_club_and_revoked_on_removal(self):
        def profile(viewer):
            return main.get_user_profile(self.member.id, current_user=viewer, db=self.db)

        self.assertEqual(profile(self.club)["phone_number"], "123456789")
        self.assertEqual(profile(self.club)["birth_date"], "2000-01-01")
        self.assertEqual(profile(self.other_club)["phone_number"], "")
        self.assertEqual(profile(None)["license_number"], "")
        self.club.pzss_club_status = "pending"
        self.assertFalse(profile(self.club)["can_view_private"])
        self.club.pzss_club_status = "approved"
        self.club.is_active = 0
        self.assertFalse(profile(self.club)["can_view_private"])
        self.club.is_active = 1
        self.member.verified_club_id = None
        self.assertFalse(profile(self.club)["can_view_private"])

    def test_participant_profile_obeys_same_membership_rule(self):
        participant = CompetitionParticipant(competition_id=1, user_email=self.member.email)
        self.db.add(participant)
        self.db.commit()
        public_data = {"first_name": "Jan", "last_name": "Kowalski", "club": "Klub"}
        with patch("main.public_participant", return_value=public_data), patch("main.can_view_participant_private_fields", return_value=False):
            own = main.get_participant_profile(participant.id, current_user=self.club, db=self.db)
            other = main.get_participant_profile(participant.id, current_user=self.other_club, db=self.db)
        self.assertTrue(own["can_view_private"])
        self.assertEqual(own["phone_number"], "123456789")
        self.assertFalse(other["can_view_private"])
        self.assertEqual(other["phone_number"], "")


if __name__ == "__main__":
    unittest.main()
