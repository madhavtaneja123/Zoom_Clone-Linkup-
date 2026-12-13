import os
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request, status

_PASSWORD_HASHER = PasswordHasher()
_ACCESS_TOKEN_TTL_HOURS = 24 * 7  # 7 days
_DEV_FALLBACK_SECRET = "linkup-dev-auth-secret-change-in-production"

_RATE_LIMIT_WINDOW_SECONDS = 60
_RATE_LIMIT_MAX_ATTEMPTS = 15
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def is_production() -> bool:
    return bool(
        os.environ.get("RENDER", "").strip()
        or os.environ.get("ENVIRONMENT", "").strip().lower() == "production"
    )


def get_auth_secret() -> str:
    secret = os.environ.get("AUTH_SECRET", "").strip()
    if secret:
        return secret
    if is_production():
        raise RuntimeError("AUTH_SECRET environment variable is required in production.")
    return _DEV_FALLBACK_SECRET


def hash_password(password: str) -> str:
    return _PASSWORD_HASHER.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _PASSWORD_HASHER.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def create_access_token(
    *, user_id: str, session_id: str, ttl_hours: int = _ACCESS_TOKEN_TTL_HOURS
) -> tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=ttl_hours)
    payload: dict[str, Any] = {
        "sub": user_id,
        "sid": session_id,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, get_auth_secret(), algorithm="HS256")
    return token, expires_at


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, get_auth_secret(), algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise ValueError("Invalid or expired authentication token.") from exc


def enforce_auth_rate_limit(request: Request, action: str) -> None:
    """Sliding-window rate limiter per client IP and auth action."""
    client_ip = request.client.host if request.client else "unknown"
    key = f"{action}:{client_ip}"
    now = time.monotonic()
    bucket = _rate_buckets[key]
    while bucket and now - bucket[0] > _RATE_LIMIT_WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= _RATE_LIMIT_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a minute and try again.",
        )
    bucket.append(now)


def reset_rate_limiter() -> None:
    """Clear in-memory rate limit buckets (used in tests)."""
    _rate_buckets.clear()
