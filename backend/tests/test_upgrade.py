"""Upgrading the database of the last release keeps its data.

Runs on SQLite, and also on Postgres, which installations use, if TEST_DATABASE_URL names one.
"""

import os
import pathlib
from datetime import UTC, datetime

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, create_engine, inspect, select, text

from app.database import normalize_database_url
from app.models import Base

MIGRATIONS = pathlib.Path(__file__).resolve().parents[1] / "migrations"
# The newest migration in the last release, 2026.12.0. Move it on after each release.
LAST_RELEASE = "a7b8c9d0e1f2"

LOST = "Analysis queued but never started by worker"
# name: (status, error message, has a log file and a task, status after the upgrade)
ANALYSES = {
    "never run": ("PENDING", None, False, "NOT_STARTED"),
    "never run, seen on the dashboard": ("FAILED", LOST, False, "NOT_STARTED"),
    "queued": ("PENDING", None, True, "PENDING"),
    "lost in the queue": ("FAILED", LOST, True, "FAILED"),
    "failed mapping": ("FAILED", "No R1 data", False, "FAILED"),
    "done": ("COMPLETED", None, True, "COMPLETED"),
}


@pytest.fixture(params=["sqlite", "postgres"])
def database(request, tmp_path, monkeypatch):
    """The address of an empty database."""
    if request.param == "sqlite":
        monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/old.db")
        yield os.environ["DATABASE_URL"]
        return
    if not os.environ.get("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL not set")
    server = create_engine(normalize_database_url(os.environ["TEST_DATABASE_URL"]), isolation_level="AUTOCOMMIT")
    name = f"upgrade_test_{os.getpid()}"
    with server.connect() as connection:
        connection.execute(text(f"CREATE DATABASE {name}"))
    monkeypatch.setenv("DATABASE_URL", server.url.set(database=name).render_as_string(hide_password=False))
    yield os.environ["DATABASE_URL"]
    with server.connect() as connection:
        connection.execute(text(f"DROP DATABASE {name}"))
    server.dispose()


def _migrate(step, revision: str) -> None:
    config = Config()  # without alembic.ini, which would switch off the log messages other tests read
    config.set_main_option("script_location", str(MIGRATIONS))
    step(config, revision)


def _read(engine) -> dict[str, list[dict]]:
    tables = MetaData()
    tables.reflect(engine)
    with engine.connect() as connection:
        return {
            name: [dict(row) for row in connection.execute(select(table).order_by(*table.primary_key)).mappings()]
            for name, table in tables.tables.items()
            if name != "alembic_version"
        }


def _fill(engine) -> None:
    tables = MetaData()
    tables.reflect(engine)

    def add(connection, table, **values):
        connection.execute(tables.tables[table].insert().values(**values))

    with engine.begin() as connection:
        add(connection, "users", id=1, email="ann@example.org", hashed_password="x", full_name="Änn", is_active=True,
            preferences={"method_templates": ["två"]})
        add(connection, "projects", id=1, project_uuid="p", name="protein", user_id=1, settings={"structure_viewer": {}})
        add(connection, "spectra", id=1, spectrum_uuid="s", name="t1", project_id=1, excluded_residues=["23"],
            x_shift_offset=-0.031)
        add(connection, "jobs", id=1, job_uuid="j", status="COMPLETED", project_id=1, spectrum_id=1)
        for number, (name, (status, error, ran, _)) in enumerate(ANALYSES.items(), start=1):
            add(connection, "analyses", id=number, analysis_uuid=name, name=name, status=status, error_message=error,
                completed_at=None if status == "PENDING" else datetime(2026, 12, 12, tzinfo=UTC),
                project_id=1, log_path="/data/run.log" if ran else None, celery_task_id="task" if ran else None)
            add(connection, "analysis_spectra", analysis_id=number, spectrum_id=1)


def test_upgrade_from_the_last_release(database):
    engine = create_engine(normalize_database_url(database))
    try:
        _migrate(command.upgrade, LAST_RELEASE)
        _fill(engine)
        old = _read(engine)
        _migrate(command.upgrade, "head")
        new = _read(engine)

        assert {a["name"]: a["status"] for a in new["analyses"]} == {name: a[3] for name, a in ANALYSES.items()}
        assert [(a["error_message"], a["completed_at"]) for a in new["analyses"]][:2] == [(None, None)] * 2
        # Everything else is as it was.
        for table, rows in old.items():
            for before, after in zip(rows, new[table], strict=True):
                changed = {key for key in before if before[key] != after[key]}
                never_run = table == "analyses" and after["status"] == "NOT_STARTED"
                assert changed <= ({"status", "error_message", "completed_at"} if never_run else set()), (table, before)

        # The app finds every table and column it uses.
        found = inspect(engine)
        for table in Base.metadata.sorted_tables:
            assert {c.name for c in table.columns} == {c["name"] for c in found.get_columns(table.name)}

        _migrate(command.downgrade, LAST_RELEASE)
        back = _read(engine)
        assert {a["name"]: a["status"] for a in back["analyses"]}["never run"] == "PENDING"
        assert back.keys() == old.keys() and back["users"] == old["users"] and back["spectra"] == old["spectra"]
    finally:
        engine.dispose()
