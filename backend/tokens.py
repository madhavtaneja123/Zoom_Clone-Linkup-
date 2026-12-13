import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any

from backend.auth import get_auth_secret

_TOKEN_TTL_SECONDS = 60 * 60 * 12  # 12 hours


def _signing_secret() -> str:
    return os.environ.get("LINKUP_TOKEN_SECRET", "").strip() or get_auth_secret()


def _b64_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_room_token(
    *,
    meeting_code: str,
    participant_id: int,
    display_name: str,
    role: str,
    user_id: str,
) -> str:
    """Create an HMAC-SHA256 signed room token bound to participant_id and user_id."""
    payload: dict[str, Any] = {
        "meeting_code": meeting_code,
        "participant_id": participant_id,
        "display_name": display_name,
        "role": role,
        "user_id": user_id,
        "exp": int(time.time()) + _TOKEN_TTL_SECONDS,
    }
    encoded_payload = _b64_encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    )
    sig = hmac.new(
        _signing_secret().encode("utf-8"),
        encoded_payload.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{encoded_payload}.{_b64_encode(sig)}"


def verify_room_token(token: str) -> dict[str, Any]:
    """Verify HMAC signature and expiry of a room token, returning its payload."""
    parts = token.split(".")
    if len(parts) != 2:
        raise ValueError("Malformed room token.")

    encoded_payload, encoded_sig = parts
    expected_sig = hmac.new(
        _signing_secret().encode("utf-8"),
        encoded_payload.encode("ascii"),
        hashlib.sha256,
    ).digest()

    try:
        actual_sig = _b64_decode(encoded_sig)
    except Exception as exc:
        raise ValueError("Invalid token encoding.") from exc

    if not hmac.compare_digest(expected_sig, actual_sig):
        raise ValueError("Invalid token signature.")

    try:
        payload = json.loads(_b64_decode(encoded_payload).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Invalid token payload.") from exc

    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("Room token has expired.")

    return payload
