import os
import threading
import time
from collections import OrderedDict, deque
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from .. import database, models, schemas, security

router = APIRouter(prefix="/auth", tags=["auth"])

_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: "OrderedDict[str, deque[float]]" = OrderedDict()
_RATE_WINDOW_SECONDS = 60.0
_MAX_RATE_BUCKETS = 10_000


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
    ip = request.client.host if (request.client and request.client.host) else "unknown"
    return f"{action}:{ip}"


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
    if not user or not security.verify_password(form_data.password, user.hashed_password) or not user.is_active:
        raise HTTPException(status_code=400, detail="Incorrect email or password")

    access_token_expires = timedelta(minutes=security.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = security.create_access_token(
        data={"sub": user.email, "tv": int(user.token_version or 1)},
        expires_delta=access_token_expires,
    )
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    current_user: models.User = Depends(security.get_current_user),
    db: Session = Depends(database.get_db),
):
    """Invalidate all active bearer tokens for the current user."""
    current_user.token_version = int(current_user.token_version or 1) + 1
    db.commit()
    return None
