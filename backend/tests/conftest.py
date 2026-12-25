"""Setup shared by all tests."""

import bcrypt

_gensalt = bcrypt.gensalt


def _cheap_gensalt(rounds: int = 4, prefix: bytes = b"2b") -> bytes:
    return _gensalt(rounds, prefix)


# Password hashing is slow on purpose, about 0.25 s each. Most API tests create accounts, so
# the default cost took a quarter of the whole run. test_password_cost.py checks the real one.
bcrypt.gensalt = _cheap_gensalt
