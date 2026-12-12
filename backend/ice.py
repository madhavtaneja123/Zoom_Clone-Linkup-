import os
from typing import Any

STUN_SERVER: dict[str, Any] = {"urls": "stun:stun.cloudflare.com:3478"}


async def get_ice_servers() -> list[dict[str, Any]]:
    """Return STUN plus generic TURN ICE server configuration from environment variables."""
    raw_urls = os.environ.get("TURN_URLS", "")
    username = os.environ.get("TURN_USERNAME", "").strip()
    credential = os.environ.get("TURN_CREDENTIAL", "").strip()

    urls = [u.strip() for u in raw_urls.split(",") if u.strip()]
    if not urls or not username or not credential:
        return [STUN_SERVER]

    return [
        STUN_SERVER,
        {
            "urls": urls,
            "username": username,
            "credential": credential,
        },
    ]
