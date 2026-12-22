import hashlib
import os
import threading
import time
from collections import OrderedDict, deque
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from .. import database, models, schemas, security
from ..services.path_auth import record_audit_event

router = APIRouter(prefix="/auth", tags=["auth"])

_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: "OrderedDict[str, deque[float]]" = OrderedDict()
_RATE_WINDOW_SECONDS = 60.0
_MAX_RATE_BUCKETS = 10_000

# Failed passwords per account, whatever address they come from.
_FAILURE_BUCKETS: "OrderedDict[str, deque[float]]" = OrderedDict()
_FAILURE_WINDOW_SECONDS = 300.0
_MAX_ACCOUNT_FAILURES = 10


def _registration_allowed() -> bool:
    raw = os.environ.get("RESOFLOW_ALLOW_REGISTRATION", "true").strip().lower()
    return raw not in ("0", "false", "no", "off")


def _auth_rate_limit_per_min() -> int:
    raw = os.environ.get("RESOFLOW_AUTH_RATE_LIMIT_PER_MIN", "30").strip()
    try:
        return max(0, int(raw))
    except ValueError:
        return 30


def _client_key(request: Request, action: str) -> str:
    """Derive a non-spoofable rate-limit key from the verified peer address.

    Never trust the leftmost X-Forwarded-For entry directly, because clients can
    prepend arbitrary values before the reverse proxy appends the real IP.
    Uvicorn's ``--proxy-headers --forwarded-allow-ips`` safely rewrites
    ``request.client.host`` only when the immediate peer is a trusted proxy.
    """
    return f"{action}:{_client_ip(request)}"


def _prune_rate_buckets_locked(now: float) -> None:
    stale_keys = [
        k for k, q in _RATE_BUCKETS.items()
        if not q or (now - q[-1]) > _RATE_WINDOW_SECONDS
    ]
    for k in stale_keys:
        _RATE_BUCKETS.pop(k, None)
    while len(_RATE_BUCKETS) >= _MAX_RATE_BUCKETS:
        _RATE_BUCKETS.popitem(last=False)


def _enforce_auth_rate_limit(request: Request, action: str) -> None:
    limit = _auth_rate_limit_per_min()
    if limit <= 0:
        return
    key = _client_key(request, action)
    now = time.monotonic()
    with _RATE_LOCK:
        bucket = _RATE_BUCKETS.get(key)
        if bucket is None:
            if len(_RATE_BUCKETS) >= _MAX_RATE_BUCKETS:
                _prune_rate_buckets_locked(now)
            bucket = deque()
            _RATE_BUCKETS[key] = bucket
        else:
            _RATE_BUCKETS.move_to_end(key)
        while bucket and now - bucket[0] > _RATE_WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many authentication attempts. Please wait a minute and try again.",
            )
        bucket.append(now)


def _client_ip(request: Request) -> str:
    return request.client.host if (request.client and request.client.host) else "unknown"


def _account_key(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode("utf-8", "replace")).hexdigest()


def _account_is_throttled(email: str) -> bool:
    if _auth_rate_limit_per_min() <= 0:
        return False
    key, now = _account_key(email), time.monotonic()
    with _RATE_LOCK:
        bucket = _FAILURE_BUCKETS.get(key)
        while bucket and now - bucket[0] > _FAILURE_WINDOW_SECONDS:
            bucket.popleft()
        return bool(bucket) and len(bucket) >= _MAX_ACCOUNT_FAILURES


def _note_failure(email: str) -> None:
    key = _account_key(email)
    with _RATE_LOCK:
        if key not in _FAILURE_BUCKETS and len(_FAILURE_BUCKETS) >= _MAX_RATE_BUCKETS:
            _FAILURE_BUCKETS.popitem(last=False)
        _FAILURE_BUCKETS.setdefault(key, deque()).append(time.monotonic())
        _FAILURE_BUCKETS.move_to_end(key)


def _clear_failures(email: str) -> None:
    with _RATE_LOCK:
        _FAILURE_BUCKETS.pop(_account_key(email), None)


def _audit(db: Session, request: Request, event_type: str, decision: str, user, reason=None) -> None:
    """Audit an account event. An unknown email is not stored: it may be a mistyped password."""
    record_audit_event(
        db,
        event_type=event_type,
        decision=decision,
        actor_user_id=user.id if user else None,
        subject_user_id=user.id if user else None,
        reason=reason,
        details={"client_ip": _client_ip(request)},
        commit=True,
    )


def _reject_throttled_account(db: Session, request: Request, email: str, user) -> None:
    if _account_is_throttled(email):
        _audit(db, request, "login_throttled", "deny", user, "too_many_failures")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed attempts for this account. Please wait a few minutes and try again.",
        )


def _issue_token(user: models.User) -> str:
    return security.create_access_token(
        data={"sub": user.email, "tv": int(user.token_version or 1)},
        expires_delta=timedelta(minutes=security.ACCESS_TOKEN_EXPIRE_MINUTES),
    )


@router.post("/register", response_model=schemas.User)
def register(
    user: schemas.UserCreate,
    request: Request,
    db: Session = Depends(database.get_db),
):
    _enforce_auth_rate_limit(request, "register")
    if not _registration_allowed():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-registration is disabled on this server. Contact an administrator.",
        )
    db_user = db.query(models.User).filter(models.User.email == user.email).first()
    if db_user:
        raise HTTPException(status_code=400, detail="Registration failed. Please check your details or contact an administrator.")
    try:
        hashed_password = security.get_password_hash(user.password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    db_user = models.User(email=user.email, hashed_password=hashed_password, full_name=user.full_name)
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user


@router.post("/login", response_model=schemas.Token)
def login(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(database.get_db),
):
    _enforce_auth_rate_limit(request, "login")
    user = db.query(models.User).filter(models.User.email == form_data.username).first()
    _reject_throttled_account(db, request, form_data.username, user)
    # Always spend one bcrypt check, so response time does not reveal which emails exist.
    password_ok = security.verify_password(
        form_data.password, user.hashed_password if user else security.dummy_password_hash()
    )
    if not user or not password_ok or not user.is_active:
        _note_failure(form_data.username)
        reason = "unknown_account" if not user else ("inactive" if password_ok else "wrong_password")
        _audit(db, request, "login_failed", "deny", user, reason)
        raise HTTPException(status_code=400, detail="Incorrect email or password")

    _clear_failures(user.email)
    _audit(db, request, "login_succeeded", "allow", user)
    return {"access_token": _issue_token(user), "token_type": "bearer"}


@router.post("/change-password", response_model=schemas.Token)
def change_own_password(
    payload: schemas.OwnPasswordChange,
    request: Request,
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Change your own password. Signs out every other session and returns a new token."""
    _enforce_auth_rate_limit(request, "change-password")
    _reject_throttled_account(db, request, current_user.email, current_user)
    if not security.verify_password(payload.current_password, current_user.hashed_password):
        _note_failure(current_user.email)
        _audit(db, request, "password_change_failed", "deny", current_user, "wrong_password")
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.hashed_password = security.get_password_hash(payload.new_password)
    current_user.token_version = int(current_user.token_version or 1) + 1
    _clear_failures(current_user.email)
    _audit(db, request, "password_changed", "mutated", current_user)
    db.refresh(current_user)
    return {"access_token": _issue_token(current_user), "token_type": "bearer"}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Invalidate all active bearer tokens for the current user."""
    current_user.token_version = int(current_user.token_version or 1) + 1
    db.commit()
    return None
