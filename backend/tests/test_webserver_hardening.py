"""Tests for webserver and application security hardening."""

from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import database, models, security
from app.cli import cli_create_user
from app.main import app
from app.routers import auth as auth_router
from app.services.export import zip_export
from app.services.fitting.statistics_engine import load_replicates_or_fallback
from app.services.reporting.formatting import format_subscript_html, format_with_error
from app.services.reporting.render import _make_safe_url_fetcher, _rate_html


@pytest.fixture
def web_client(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "web_hardening.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    models.Base.metadata.create_all(bind=engine)

    def _override_get_db():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[database.get_db] = _override_get_db
    monkeypatch.setattr(database, "get_db", _override_get_db)
    auth_router._RATE_BUCKETS.clear()
    auth_router._FAILURE_BUCKETS.clear()

    try:
        yield TestClient(app), TestingSession
    finally:
        auth_router._RATE_BUCKETS.clear()
        auth_router._FAILURE_BUCKETS.clear()
        app.dependency_overrides.pop(database.get_db, None)


def test_health_endpoint_is_minimal(web_client, monkeypatch):
    client, _ = web_client
    monkeypatch.setenv("RESOFLOW_PATH_SCOPING_MODE", "multi_user")
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
    assert "path_scoping_mode" not in res.json()


def test_registration_can_be_disabled(web_client, monkeypatch):
    client, _ = web_client
    monkeypatch.setenv("RESOFLOW_ALLOW_REGISTRATION", "false")
    res = client.post(
        "/auth/register",
        json={"email": "stranger@example.com", "password": "strong-password", "full_name": "Stranger"},
    )
    assert res.status_code == 403
    assert "disabled" in res.json()["detail"].lower()


def test_password_and_email_validation(web_client, monkeypatch):
    client, _ = web_client
    monkeypatch.setenv("RESOFLOW_ALLOW_REGISTRATION", "true")

    # Too short password
    r_short = client.post(
        "/auth/register",
        json={"email": "user@example.com", "password": "short", "full_name": "User"},
    )
    assert r_short.status_code == 422

    # >72 byte password (must return 422, never 500 from bcrypt)
    r_long = client.post(
        "/auth/register",
        json={"email": "user@example.com", "password": "a" * 80, "full_name": "User"},
    )
    assert r_long.status_code == 422

    # Invalid email
    r_email = client.post(
        "/auth/register",
        json={"email": "not-an-email", "password": "strong-password", "full_name": "User"},
    )
    assert r_email.status_code == 422


def test_login_rate_limiting_ignores_spoofed_xff(web_client, monkeypatch):
    client, _ = web_client
    monkeypatch.setenv("RESOFLOW_AUTH_RATE_LIMIT_PER_MIN", "3")
    for idx in range(3):
        r = client.post(
            "/auth/login",
            data={"username": "nobody@lab.edu", "password": "wrong"},
            headers={"X-Forwarded-For": f"203.0.113.{idx + 1}"},
        )
        assert r.status_code == 400
    r4 = client.post(
        "/auth/login",
        data={"username": "nobody@lab.edu", "password": "wrong"},
        headers={"X-Forwarded-For": "198.51.100.99"},
    )
    assert r4.status_code == 429


def test_login_does_not_enumerate_inactive_accounts(web_client):
    client, Session = web_client
    s = Session()
    try:
        s.add(
            models.User(
                email="pending@lab.edu",
                hashed_password=security.get_password_hash("strong-password"),
                full_name="Pending User",
                is_active=False,
            )
        )
        s.commit()
    finally:
        s.close()

    r_pending = client.post("/auth/login", data={"username": "pending@lab.edu", "password": "strong-password"})
    r_wrong = client.post("/auth/login", data={"username": "missing@lab.edu", "password": "strong-password"})
    assert r_pending.status_code == 400
    assert r_pending.json() == r_wrong.json()


def test_logout_and_password_reset_revoke_jwt(web_client):
    client, Session = web_client
    s = Session()
    try:
        admin = models.User(
            email="admin@lab.edu",
            hashed_password=security.get_password_hash("admin-password"),
            full_name="Admin",
            is_active=True,
            is_superuser=True,
        )
        user = models.User(
            email="alice@lab.edu",
            hashed_password=security.get_password_hash("alice-password"),
            full_name="Alice",
            is_active=True,
            is_superuser=False,
        )
        s.add_all([admin, user])
        s.commit()
        user_id = user.id
    finally:
        s.close()

    # Login as Alice and confirm token works
    tok1 = client.post("/auth/login", data={"username": "alice@lab.edu", "password": "alice-password"}).json()["access_token"]
    assert client.get("/api/users/me/dashboard", headers={"Authorization": f"Bearer {tok1}"}).status_code == 200

    # Logout revokes tok1 immediately
    assert client.post("/auth/logout", headers={"Authorization": f"Bearer {tok1}"}).status_code == 204
    assert client.get("/api/users/me/dashboard", headers={"Authorization": f"Bearer {tok1}"}).status_code == 401

    # Re-login as Alice, then admin resets password -> revokes tok2 immediately
    tok2 = client.post("/auth/login", data={"username": "alice@lab.edu", "password": "alice-password"}).json()["access_token"]
    admin_tok = client.post("/auth/login", data={"username": "admin@lab.edu", "password": "admin-password"}).json()["access_token"]
    assert client.put(
        f"/api/admin/users/{user_id}/password",
        json={"new_password": "new-alice-password"},
        headers={"Authorization": f"Bearer {admin_tok}"},
    ).status_code == 200
    assert client.get("/api/users/me/dashboard", headers={"Authorization": f"Bearer {tok2}"}).status_code == 401


def test_cli_create_user_works_when_registration_disabled(web_client, monkeypatch):
    client, Session = web_client
    monkeypatch.setenv("RESOFLOW_ALLOW_REGISTRATION", "false")
    rc = cli_create_user(
        email="invited@lab.edu",
        password="strong-password",
        full_name="Invited User",
        is_superuser=False,
        is_active=True,
        principal="invited_unix",
    )
    assert rc == 0

    s = Session()
    try:
        u = s.query(models.User).filter_by(email="invited@lab.edu").first()
        assert u is not None
        assert u.is_active is True
        assert u.external_principal == "invited_unix"
        assert security.verify_password("strong-password", u.hashed_password)
    finally:
        s.close()

    r_login = client.post("/auth/login", data={"username": "invited@lab.edu", "password": "strong-password"})
    assert r_login.status_code == 200
    assert "access_token" in r_login.json()


def test_report_html_escaping_and_safe_weasyprint_fetcher(tmp_path: Path):
    xss = '<img src=x onerror="alert(1)">_sub'
    escaped = format_subscript_html(xss)
    assert "<img" not in escaped
    assert "&lt;img" in escaped

    unit_html = format_with_error(1.23, 0.05, unit='<script>x</script>', style="html")
    assert "<script>" not in unit_html
    assert "&lt;script&gt;" in unit_html

    class _DummyRecord:
        rates_by_field = {
            "r2a": [("500<script>1</script>", 5.0), ("800", 7.0)],
        }

    rate_html = _rate_html(_DummyRecord(), "r2a", "r2a")
    assert "<script>" not in rate_html
    assert "&lt;SCRIPT&gt;" in rate_html

    allowed_dir = tmp_path / "static"
    allowed_dir.mkdir()
    outside = tmp_path / "secret.txt"
    outside.write_text("secret", encoding="utf-8")

    fetcher = _make_safe_url_fetcher(allowed_dir)
    with pytest.raises(ValueError):
        fetcher("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        fetcher(f"file://{outside}")
    with pytest.raises(ValueError):
        fetcher("data:text/html,<script>alert(1)</script>")

    (allowed_dir / "style.css").write_text("body{}", encoding="utf-8")
    assert fetcher(f"file://{allowed_dir}/style.css").read() == b"body{}"
    assert fetcher("data:image/png;base64,AAAA").read() == bytes(3)


def test_statistics_engine_rejects_pickled_npz(tmp_path: Path):
    method_dir = tmp_path / "MonteCarlo"
    method_dir.mkdir()
    npz_file = method_dir / "replicates.npz"
    obj_arr = np.array([{"evil": 1}], dtype=object)
    np.savez(npz_file, replicates=obj_arr, parameter_names=np.array(["p"], dtype=str))

    # allow_pickle=False causes np.load to fail safely and return None (no fallback TSV)
    assert load_replicates_or_fallback(method_dir, "monte_carlo") is None


def test_export_token_domain_separation_and_type_enforcement():
    tok = zip_export.generate_export_token(
        project_uuid="proj-1",
        analysis_uuid="an-1",
        user_id=7,
        options={"type": "plots"},
        validity_seconds=60,
    )
    # Wrong expected_type must be rejected without consuming valid token for wrong endpoint
    ok_wrong, _, _, _ = zip_export.verify_export_token_with_user(tok, "proj-1", "an-1", expected_type="report")
    assert ok_wrong is False

    # Correct expected_type succeeds once, then replay is rejected
    ok_right, _, uid, _ = zip_export.verify_export_token_with_user(tok, "proj-1", "an-1", expected_type="plots")
    assert ok_right is True
    assert uid == 7
    ok_replay, _, _, _ = zip_export.verify_export_token_with_user(tok, "proj-1", "an-1", expected_type="plots")
    assert ok_replay is False

    # A token signed with raw SECRET_KEY (without domain separation) must be rejected
    payload_str = json.dumps({"p": "proj-1", "a": "an-1", "u": 7, "exp": 9999999999, "opt": {}}, sort_keys=True)
    raw_sig = hmac.new(security.SECRET_KEY.encode("utf-8"), payload_str.encode("utf-8"), hashlib.sha256).hexdigest()
    forged = f"{payload_str.encode('utf-8').hex()}.{raw_sig}"
    ok_forged, _, _, _ = zip_export.verify_export_token_with_user(forged, "proj-1", "an-1")
    assert ok_forged is False


def _add_user(Session, email: str, password: str, **kwargs) -> int:
    s = Session()
    try:
        user = models.User(
            email=email, hashed_password=security.get_password_hash(password), is_active=True, **kwargs
        )
        s.add(user)
        s.commit()
        return user.id
    finally:
        s.close()


def _login(client, email: str, password: str):
    return client.post("/auth/login", data={"username": email, "password": password})


def test_failed_logins_are_limited_per_account(web_client, monkeypatch):
    client, Session = web_client
    monkeypatch.setenv("RESOFLOW_AUTH_RATE_LIMIT_PER_MIN", "1000")
    _add_user(Session, "alice@lab.edu", "alice-password")
    _add_user(Session, "bob@lab.edu", "bob-password")
    for _ in range(auth_router._MAX_ACCOUNT_FAILURES):
        assert _login(client, "alice@lab.edu", "wrong").status_code == 400
    assert _login(client, "alice@lab.edu", "alice-password").status_code == 429
    assert _login(client, "bob@lab.edu", "bob-password").status_code == 200


def test_successful_login_clears_earlier_failures(web_client, monkeypatch):
    client, Session = web_client
    monkeypatch.setenv("RESOFLOW_AUTH_RATE_LIMIT_PER_MIN", "1000")
    _add_user(Session, "alice@lab.edu", "alice-password")
    for _ in range(3):
        for _ in range(auth_router._MAX_ACCOUNT_FAILURES - 1):
            assert _login(client, "alice@lab.edu", "wrong").status_code == 400
        assert _login(client, "alice@lab.edu", "alice-password").status_code == 200


def test_unknown_email_costs_a_password_check(web_client, monkeypatch):
    client, _ = web_client
    checked = []
    real = security.verify_password
    monkeypatch.setattr(security, "verify_password", lambda p, h: checked.append(h) or real(p, h))
    assert _login(client, "nobody@lab.edu", "whatever").status_code == 400
    assert len(checked) == 1 and checked[0].startswith("$2")


def test_change_own_password(web_client):
    client, Session = web_client
    _add_user(Session, "alice@lab.edu", "alice-password")
    old = {"Authorization": f"Bearer {_login(client, 'alice@lab.edu', 'alice-password').json()['access_token']}"}
    url = "/auth/change-password"

    wrong = client.post(url, json={"current_password": "nope", "new_password": "another-password"}, headers=old)
    assert wrong.status_code == 400
    weak = client.post(url, json={"current_password": "alice-password", "new_password": "short"}, headers=old)
    assert weak.status_code == 422
    done = client.post(
        url, json={"current_password": "alice-password", "new_password": "another-password"}, headers=old
    )
    assert done.status_code == 200
    new = {"Authorization": f"Bearer {done.json()['access_token']}"}
    assert client.get("/api/users/me/dashboard", headers=old).status_code == 401
    assert client.get("/api/users/me/dashboard", headers=new).status_code == 200
    assert _login(client, "alice@lab.edu", "alice-password").status_code == 400
    assert _login(client, "alice@lab.edu", "another-password").status_code == 200


def test_account_events_are_audited(web_client):
    client, Session = web_client
    _add_user(Session, "admin@lab.edu", "admin-password", is_superuser=True)
    alice = _add_user(Session, "alice@lab.edu", "alice-password")
    _login(client, "typed-my-password-here", "x")
    _login(client, "alice@lab.edu", "wrong")
    token = _login(client, "admin@lab.edu", "admin-password").json()["access_token"]
    for flag in (True, True, False):
        client.put(
            f"/api/admin/users/{alice}/status",
            json={"is_superuser": flag},
            headers={"Authorization": f"Bearer {token}"},
        )
    s = Session()
    try:
        events = s.query(models.PathAuditEvent).order_by(models.PathAuditEvent.id).all()
        assert [(e.event_type, e.reason) for e in events] == [
            ("login_failed", "unknown_account"),
            ("login_failed", "wrong_password"),
            ("login_succeeded", None),
            ("user_promoted", None),
            ("user_demoted", None),
        ]
        assert "typed-my-password-here" not in json.dumps([[e.path, e.details] for e in events])
    finally:
        s.close()


def test_cli_create_user_rejects_a_weak_password(web_client):
    rc = cli_create_user(
        email="x@lab.edu", password="short", full_name=None, is_superuser=False, is_active=True, principal=None
    )
    assert rc == 1
