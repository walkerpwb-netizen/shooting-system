import os
import subprocess
import sys
import tempfile
import unittest
from sqlalchemy import create_engine, inspect, text

from test_event_database import initialize_test_database, make_test_engine, verify_test_database


class TestEventDatabaseTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.primary = create_engine(f"sqlite:///{self.directory.name}/primary.db")
        self.test_url = f"sqlite:///{self.directory.name}/test.db"
        self.test = make_test_engine(self.primary, self.test_url)

    def tearDown(self):
        self.test.dispose()
        self.primary.dispose()
        self.directory.cleanup()

    def test_initialize_and_verify_are_idempotent(self):
        initialize_test_database(self.primary, self.test)
        verify_test_database(self.primary, self.test)
        initialize_test_database(self.primary, self.test)
        self.assertNotIn("users", inspect(self.test).get_table_names())

    def test_never_initializes_the_production_database(self):
        with self.assertRaises(ValueError):
            initialize_test_database(self.primary, self.primary)
        with self.assertRaises(ValueError):
            make_test_engine(self.primary, str(self.primary.url))
        self.assertEqual(inspect(self.primary).get_table_names(), [])

    def test_rejects_nonempty_unrelated_database(self):
        with self.test.begin() as conn:
            conn.execute(text("CREATE TABLE unrelated (id INTEGER PRIMARY KEY)"))
        with self.assertRaises(RuntimeError):
            initialize_test_database(self.primary, self.test)
        self.assertEqual(inspect(self.test).get_table_names(), ["unrelated"])

    def test_refuses_schema_drift_and_changed_fingerprint(self):
        initialize_test_database(self.primary, self.test)
        with self.test.begin() as conn:
            conn.execute(text("ALTER TABLE competitions ADD COLUMN unexpected TEXT"))
        with self.assertRaises(RuntimeError):
            verify_test_database(self.primary, self.test)
        with self.test.begin() as conn:
            conn.execute(text("UPDATE test_event_schema SET fingerprint = 'old'"))
        with self.assertRaises(RuntimeError):
            verify_test_database(self.primary, self.test)

    def test_schema_fingerprint_is_stable_across_process_hash_seeds(self):
        code = ("from sqlalchemy import create_engine; "
                "from test_event_database import schema_fingerprint,schema_metadata; "
                "print(schema_fingerprint(schema_metadata(), create_engine('sqlite://').dialect))")
        values = []
        for seed in ("1", "2", "random"):
            environment = dict(os.environ, PYTHONHASHSEED=seed, DATABASE_URL="sqlite://", TEST_EVENT_DATABASE_URL="")
            values.append(subprocess.check_output([sys.executable, "-c", code], env=environment, text=True).strip())
        self.assertEqual(len(set(values)), 1)


if __name__ == "__main__":
    unittest.main()
