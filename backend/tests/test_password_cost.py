"""Passwords are hashed at full cost outside the tests, where conftest.py makes it cheap."""

import subprocess
import sys
from pathlib import Path


def test_passwords_are_hashed_at_full_cost():
    # A separate process, which does not load conftest.py
    code = "from app.security import get_password_hash; print(get_password_hash('password123'))"
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=Path(__file__).parents[1],
        capture_output=True,
        text=True,
        check=True,
    )
    _, version, cost, _ = result.stdout.strip().split("$")
    assert version == "2b"
    assert int(cost) >= 12
