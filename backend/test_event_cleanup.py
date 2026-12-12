"""Periodic cleanup for the isolated test-event database.

Not started by the application until the test database and its schema are
configured. The cleanup must never be pointed at the production database.
"""

import asyncio
import logging

from datetime import datetime, timezone

from sqlalchemy.engine import Engine

from test_event_store import assert_separate_databases, delete_expired_events, event_metadata

logger = logging.getLogger(__name__)
DEFAULT_CLEANUP_INTERVAL = 5


def cleanup_once(production: Engine, test: Engine, now=None):
    """Validate isolation and atomically remove all currently expired events."""
    assert_separate_databases(production, test)
    metadata = event_metadata()
    with test.begin() as connection:
        return delete_expired_events(connection, metadata, now)


async def cleanup_loop(production: Engine, test: Engine, *, interval=DEFAULT_CLEANUP_INTERVAL, state=None):
    """Run immediately on startup and retry after failures without stopping."""
    if interval <= 0:
        raise ValueError("Cleanup interval must be positive")
    while True:
        try:
            deleted = await asyncio.to_thread(cleanup_once, production, test)
            if state is not None:
                state.update(last_success=datetime.now(timezone.utc).isoformat(), failed=False)
            if deleted:
                logger.info("Deleted %s expired test events", deleted)
        except Exception:
            if state is not None:
                state.update(last_failure=datetime.now(timezone.utc).isoformat(), failed=True)
            logger.exception("Failed to delete expired test events; will retry")
        await asyncio.sleep(interval)
