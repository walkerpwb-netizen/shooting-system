import json
import os
import tempfile
import time
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import availability_monitor
import main
from sqlalchemy import create_engine


class MonitoringStatusTests(unittest.TestCase):
    def test_availability_reports_stale_observation_and_failed_run(self):
        now = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
        run = {"id": 123, "created_at": (now - timedelta(hours=2)).isoformat(), "status": "completed", "conclusion": "success"}
        with patch.object(availability_monitor, "github_json", side_effect=[{"workflow_runs": [run]}, {"jobs": [{"name": "Observation: outage (7 URLs)", "conclusion": "success"}]}]):
            result = availability_monitor.latest_observation(now)
        self.assertEqual(result["phase"], "outage")
        self.assertTrue(result["stale"])
        self.assertEqual(result["age_seconds"], 7200)
        run["conclusion"] = "failure"
        with patch.object(availability_monitor, "github_json", return_value={"workflow_runs": [run]}):
            self.assertEqual(availability_monitor.latest_observation(now)["phase"], "unknown")
        with patch.object(availability_monitor, "github_json", side_effect=OSError("offline")):
            self.assertTrue(availability_monitor.latest_observation(now)["stale"])

    def test_pm2_requires_named_frontend_to_be_online(self):
        for processes, expected in [([], False), ([{"name": "other", "pm2_env": {"status": "online"}}], False),
                                    ([{"name": "shooting-frontend", "pm2_env": {"status": "stopped"}}], False),
                                    ([{"name": "shooting-frontend", "pm2_env": {"status": "online"}}], True)]:
            with self.subTest(processes=processes), patch.object(main, "run_monitoring_command", return_value={"ok": True, "stdout": json.dumps(processes)}):
                self.assertEqual(main.pm2_status()["ok"], expected)

    def test_backup_requires_recent_file_and_successful_job(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(main, "BACKUP_DIR", Path(folder)):
            backup = Path(folder) / "shooting-system-test.dump"
            backup.touch()
            with patch.object(main, "run_monitoring_command", return_value={"ok": True, "stdout": "success"}):
                self.assertTrue(main.backup_status()["ok"])
                old = time.time() - 37 * 3600
                os.utime(backup, (old, old))
                self.assertFalse(main.backup_status()["ok"])
            backup.touch()
            with patch.object(main, "run_monitoring_command", return_value={"ok": True, "stdout": "failed"}):
                self.assertFalse(main.backup_status()["ok"])

    def test_test_event_cleanup_requires_a_recent_success(self):
        engine = create_engine("sqlite://")
        task = SimpleNamespace(done=lambda: False)
        state = SimpleNamespace(test_event_engine=engine, test_event_cleanup_task=task,
                                test_event_cleanup_state={"last_success": datetime.now(timezone.utc).isoformat(), "failed": False})
        with patch.object(main, "app", SimpleNamespace(state=state)), patch.dict(os.environ, {"TEST_EVENT_DATABASE_URL": "configured"}):
            self.assertTrue(main.test_event_monitor()["ok"])
            state.test_event_cleanup_state["last_success"] = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
            self.assertFalse(main.test_event_monitor()["ok"])
            state.test_event_cleanup_state.update(last_success=datetime.now(timezone.utc).isoformat(), failed=True)
            self.assertFalse(main.test_event_monitor()["ok"])
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
