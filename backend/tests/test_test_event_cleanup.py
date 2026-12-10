import asyncio
import unittest
from unittest.mock import patch

from test_event_cleanup import cleanup_loop


class TestEventCleanupLoopTests(unittest.IsolatedAsyncioTestCase):
    async def test_runs_immediately_and_retries_after_failure(self):
        loop = asyncio.get_running_loop()
        succeeded = asyncio.Event()
        attempts = []

        def cleanup(primary, isolated):
            attempts.append((primary, isolated))
            if len(attempts) == 1:
                raise RuntimeError("temporary failure")
            loop.call_soon_threadsafe(succeeded.set)
            return 0

        with patch("test_event_cleanup.cleanup_once", side_effect=cleanup), self.assertLogs("test_event_cleanup", level="ERROR"):
            task = asyncio.create_task(cleanup_loop("primary", "isolated", interval=0.01))
            try:
                await asyncio.wait_for(succeeded.wait(), timeout=2)
            finally:
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
        self.assertGreaterEqual(len(attempts), 2)
        self.assertEqual(attempts[0], ("primary", "isolated"))

    async def test_rejects_invalid_interval(self):
        with self.assertRaises(ValueError):
            await cleanup_loop(None, None, interval=0)


if __name__ == "__main__":
    unittest.main()
