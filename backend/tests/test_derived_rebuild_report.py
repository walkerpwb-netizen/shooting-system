import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from database import Base
import main


class DerivedRebuildReportTests(unittest.TestCase):
    def test_result_is_saved_and_remains_available_in_new_session(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(engine)
        factory = sessionmaker(bind=engine, autoflush=False)
        issue = {"achievement_id": 1, "competition_id": 4, "category_id": "pistol", "reason": "stale_result"}
        with factory() as db:
            self.assertIsNone(main.admin_last_derived_cache_rebuild(admin=None, db=db))
            with patch.object(main, "refresh_ranking_and_achievement_entries", return_value={"ranking_entries_count": 5, "achievement_entries_count": 3}), patch.object(main, "achievement_consistency_issues", return_value=[issue]):
                result = main.admin_rebuild_derived_cache(admin=None, db=db)
            self.assertTrue(result["completed_at"])
        with factory() as db:
            self.assertEqual(main.admin_last_derived_cache_rebuild(admin=None, db=db), result)
            self.assertEqual(result["achievement_consistency_issues"], [issue])
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
