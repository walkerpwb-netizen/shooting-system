#!/usr/bin/env python3
"""Initialize an empty dedicated test-event database; never print its URL."""

import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from database import engine as production_engine  # noqa: E402
from test_event_database import initialize_test_database, make_test_engine  # noqa: E402


def main():
    isolated = make_test_engine(production_engine, os.getenv("TEST_EVENT_DATABASE_URL", "").strip())
    try:
        initialize_test_database(production_engine, isolated)
        print("Test-event database initialized and schema verified")
    finally:
        isolated.dispose()


if __name__ == "__main__":
    main()
