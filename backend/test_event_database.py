"""Configuration and schema guard for the separate test-event database."""

import hashlib

from sqlalchemy import Column, MetaData, String, Table, create_engine, inspect, insert, select
from sqlalchemy.schema import CreateIndex, CreateTable
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from test_event_store import assert_separate_databases, event_metadata


def schema_metadata():
    metadata = event_metadata()
    Table("test_event_schema", metadata, Column("fingerprint", String(64), primary_key=True))
    return metadata


def schema_fingerprint(metadata, dialect):
    # A change in the event model must be accompanied by an explicit migration;
    # create_all alone does not update columns in an existing database.
    statements = []
    for table in metadata.sorted_tables:
        statements.append(str(CreateTable(table).compile(dialect=dialect)))
        statements.extend(sorted(str(CreateIndex(index).compile(dialect=dialect)) for index in table.indexes))
    return hashlib.sha256("\n".join(statements).encode()).hexdigest()


def make_test_engine(production, database_url):
    if not database_url:
        raise ValueError("TEST_EVENT_DATABASE_URL is not configured")
    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        assert_separate_databases(production, engine)
    except Exception:
        engine.dispose()
        raise
    return engine


def initialize_test_database(production, isolated):
    """Initialize an empty database or check an already initialized one."""
    assert_separate_databases(production, isolated)
    metadata = schema_metadata()
    with isolated.begin() as connection:
        existing = set(inspect(connection).get_table_names())
        if not existing:
            metadata.create_all(connection)
            connection.execute(insert(metadata.tables["test_event_schema"]).values(
                fingerprint=schema_fingerprint(metadata, connection.dialect)
            ))
        else:
            validate_test_schema(connection, metadata, existing)


def validate_test_schema(connection, metadata=None, existing=None):
    """Refuse missing, foreign, or model-incompatible schemas."""
    metadata = metadata or schema_metadata()
    existing = existing if existing is not None else set(inspect(connection).get_table_names())
    if existing != set(metadata.tables):
        raise RuntimeError("Test-event database has missing or unexpected tables")
    rows = connection.execute(select(metadata.tables["test_event_schema"].c.fingerprint)).scalars().all()
    if rows != [schema_fingerprint(metadata, connection.dialect)]:
        raise RuntimeError("Test-event database schema needs an explicit migration")
    context = MigrationContext.configure(connection, opts={
        "compare_type": True,
        # SQLite normalizes an empty-string default differently from SQLAlchemy.
        "compare_server_default": connection.dialect.name != "sqlite",
    })
    if compare_metadata(context, metadata):
        raise RuntimeError("Test-event database schema does not match the expected structure")


def verify_test_database(production, isolated):
    assert_separate_databases(production, isolated)
    with isolated.connect() as connection:
        validate_test_schema(connection)
