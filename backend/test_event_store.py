"""Isolated persistence primitives for test events.

This module is not connected to the production API yet.  In particular, account
lookup and routing must stay in the main application and must never be inferred
from an event's numeric ID alone.
"""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import Column, DateTime, ForeignKey, Integer, MetaData, Table, delete, insert, select
from sqlalchemy.engine import Engine

from database import Base
import models  # noqa: F401 -- register the application tables in Base.metadata


EVENT_TABLES = (
    "competitions", "disciplines", "competition_participants",
    "participant_disciplines", "judge_invitations", "discipline_results",
    "competition_stages", "stage_scores", "pzss_communiques",
)
TEST_EVENT_DURATION = timedelta(hours=48)
EVENT_TIMEZONE = ZoneInfo("Europe/Warsaw")


def event_metadata():
    """Copy event tables without creating account or shared catalog tables.

    References within the test database remain real foreign keys. References to
    shared production data are identifiers only: validation and lookups must be
    performed against the production database by the caller.
    """
    metadata = MetaData()
    for name in EVENT_TABLES:
        Base.metadata.tables[name].to_metadata(metadata)

    for table in list(metadata.tables.values()):
        for constraint in list(table.foreign_key_constraints):
            if any(fk.target_fullname.split(".")[0] not in EVENT_TABLES for fk in constraint.elements):
                table.constraints.remove(constraint)
                for fk in constraint.elements:
                    table.foreign_keys.remove(fk)
                    fk.parent.foreign_keys.remove(fk)

    Table(
        "test_event_lifetimes", metadata,
        Column("competition_id", Integer, ForeignKey("competitions.id", ondelete="CASCADE"), primary_key=True),
        Column("expires_at", DateTime(timezone=True), nullable=False, index=True),
    )
    return metadata


def assert_separate_databases(production: Engine, test: Engine):
    """Fail closed if both engines identify the same physical database."""
    if production is test:
        raise ValueError("Test events require a separate database")
    if production.dialect.name != test.dialect.name:
        return
    if production.dialect.name == "postgresql":
        from sqlalchemy import text

        # Database name and server start time identify a database even when
        # the connection URLs use different usernames or host aliases.
        query = text("SELECT current_database(), current_setting('port'), pg_postmaster_start_time()")
        with production.connect() as primary, test.connect() as isolated:
            if primary.execute(query).one() == isolated.execute(query).one():
                raise ValueError("Test events require a separate database")
    elif production.dialect.name == "sqlite":
        from pathlib import Path

        primary_path, test_path = production.url.database, test.url.database
        if primary_path not in (None, "", ":memory:") and test_path not in (None, "", ":memory:"):
            if Path(primary_path).resolve() == Path(test_path).resolve():
                raise ValueError("Test events require a separate database")
    else:
        raise ValueError("Unsupported database for test events")


def create_test_event(connection, metadata, values, now=None):
    """Insert an already-authorized and validated event with a fixed lifetime.

    The caller must run this inside a transaction. The event and its expiry are
    inserted together, so a failed insert cannot create an immortal test event.
    """
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("Creation requires a timezone-aware time")
    now = now.astimezone(timezone.utc)
    expires_at = now + TEST_EVENT_DURATION
    try:
        event_date = date.fromisoformat(values["date"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid event date") from exc
    if not now.astimezone(EVENT_TIMEZONE).date() <= event_date <= expires_at.astimezone(EVENT_TIMEZONE).date():
        raise ValueError("Event date must fall within the 48-hour test period")
    name = str(values.get("name") or "").strip()
    if not name:
        raise ValueError("Event name is required")
    name = name if name.upper().startswith("TEST ") else f"TEST {name}"
    event_values = dict(values, name=name)
    competition = metadata.tables["competitions"]
    event_id = connection.execute(insert(competition).values(**event_values).returning(competition.c.id)).scalar_one()
    connection.execute(insert(metadata.tables["test_event_lifetimes"]).values(
        competition_id=event_id, expires_at=expires_at,
    ))
    return event_id, expires_at


def delete_event(connection, metadata, competition_id):
    """Delete one test event and all its event-owned records in one transaction."""
    tables = metadata.tables
    participants = select(tables["competition_participants"].c.id).where(
        tables["competition_participants"].c.competition_id == competition_id
    )
    for name in ("stage_scores", "discipline_results", "competition_stages", "judge_invitations", "pzss_communiques"):
        table = tables[name]
        connection.execute(delete(table).where(table.c.competition_id == competition_id))
    table = tables["participant_disciplines"]
    connection.execute(delete(table).where(table.c.participant_id.in_(participants)))
    for name in ("competition_participants", "disciplines", "test_event_lifetimes"):
        table = tables[name]
        connection.execute(delete(table).where(table.c.competition_id == competition_id))
    table = tables["competitions"]
    connection.execute(delete(table).where(table.c.id == competition_id))


def delete_expired_events(connection, metadata, now=None):
    """Remove expired events; caller controls the transaction and scheduling."""
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("Expiry checks require a timezone-aware time")
    lifetime = metadata.tables["test_event_lifetimes"]
    expired_ids = connection.execute(
        select(lifetime.c.competition_id).where(lifetime.c.expires_at <= now).with_for_update(skip_locked=True)
    ).scalars().all()
    for competition_id in expired_ids:
        delete_event(connection, metadata, competition_id)
    return len(expired_ids)
