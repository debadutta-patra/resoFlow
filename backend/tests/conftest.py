"""Setup shared by all tests."""

import os
import tempfile

import bcrypt

# Importing app.main creates the tables of the default database. Each test process gets a file
# of its own: processes that start together would create the same tables at the same time, and
# the default is the development database. This must run before anything imports the app.
_database_dir = tempfile.TemporaryDirectory(prefix="resoflow-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_database_dir.name}/test.db"

_gensalt = bcrypt.gensalt


def _cheap_gensalt(rounds: int = 4, prefix: bytes = b"2b") -> bytes:
    return _gensalt(rounds, prefix)


# Password hashing is slow on purpose, about 0.25 s each, and most API tests create accounts.
# test_password_cost.py checks the real cost.
bcrypt.gensalt = _cheap_gensalt


def pytest_unconfigure() -> None:
    _database_dir.cleanup()
