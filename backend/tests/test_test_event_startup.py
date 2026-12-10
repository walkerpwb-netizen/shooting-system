import asyncio
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import create_engine, insert, select
from sqlalchemy.orm import sessionmaker

from database import Base
from test_event_database import initialize_test_database
from test_event_store import event_metadata


bootstrap_engine = create_engine("sqlite://")
Base.metadata.create_all(bootstrap_engine)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap_engine)):
    import main
bootstrap_engine.dispose()


class TestEventStartupTests(unittest.IsolatedAsyncioTestCase):
    async def test_startup_runs_cleanup_and_shutdown_stops_it(self):
        with tempfile.TemporaryDirectory() as directory:
            primary = create_engine(f"sqlite:///{directory}/primary.db")
            isolated_url = f"sqlite:///{directory}/test.db"
            isolated = create_engine(isolated_url)
            try:
                initialize_test_database(primary, isolated)
                metadata = event_metadata()
                with isolated.begin() as conn:
                    conn.execute(insert(metadata.tables["competitions"]).values(
                        id=1, name="TEST", date="2026-12-10", location="Test", created_by="o@example.test"
                    ))
                    conn.execute(insert(metadata.tables["test_event_lifetimes"]).values(
                        competition_id=1, expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)
                    ))
                with patch("database.engine", primary), patch.dict(os.environ, {"TEST_EVENT_DATABASE_URL": isolated_url}):
                    await main.start_test_event_cleanup()
                    try:
                        for _ in range(100):
                            with isolated.connect() as conn:
                                if not conn.execute(select(metadata.tables["competitions"])).all():
                                    break
                            await asyncio.sleep(0.02)
                        else:
                            self.fail("Startup worker did not delete the expired event")
                    finally:
                        await main.stop_test_event_cleanup()
            finally:
                isolated.dispose()
                primary.dispose()


if __name__ == "__main__":
    unittest.main()
