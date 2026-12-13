import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

os.environ.setdefault("AUTH_SECRET", "test-auth-secret-for-pytest-only")

from backend.auth import reset_rate_limiter
from backend.database import SessionLocal
from backend.main import app
from backend.models import Meeting, User
from backend.seed import seed_sample_data
from backend.tokens import verify_room_token
from backend.ws import manager as ws_manager


@pytest.fixture(scope="module")
def client():
    """Provide a TestClient that triggers FastAPI lifespan startup."""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def _clear_rate_limits():
    reset_rate_limiter()


def _signup_and_headers(
    client: TestClient, name: str, email: str, password: str = "Pass1234!"
) -> tuple[dict[str, str], dict]:
    resp = client.post(
        "/auth/signup",
        json={"name": name, "email": email, "password": password},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]


def _cleanup_meeting(code: str) -> None:
    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def _cleanup_user(email: str) -> None:
    db = SessionLocal()
    try:
        u = db.scalar(select(User).where(User.email == email))
        if u:
            db.delete(u)
            db.commit()
    finally:
        db.close()


def test_health_and_sqlite_pragmas(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"

    db = SessionLocal()
    try:
        fk = db.execute(text("PRAGMA foreign_keys")).scalar()
        jm = db.execute(text("PRAGMA journal_mode")).scalar()
        assert fk == 1
        assert str(jm).lower() == "wal"
    finally:
        db.close()


def test_requires_auth_on_protected_endpoints(client: TestClient) -> None:
    assert client.get("/auth/me").status_code == 401
    assert client.get("/me").status_code == 401
    assert client.get("/meetings/live").status_code == 401
    assert client.get("/meetings/upcoming").status_code == 401
    assert client.get("/meetings/recent").status_code == 401
    assert client.post("/meetings/instant", json={}).status_code == 401
    assert client.get("/meetings/12345678901").status_code == 401
    assert client.post("/meetings/12345678901/join", json={}).status_code == 401


def test_signup_login_unique_nocase_and_logout_revocation(client: TestClient) -> None:
    # Weak passwords rejected -> 422
    for weak in ("Ab1!x", "alllowercase1!", "ALLUPPERCASE1!", "NoDigitsHere!", "NoSpecial123"):
        weak_resp = client.post(
            "/auth/signup",
            json={"name": "Weak", "email": "weak@example.com", "password": weak},
        )
        assert weak_resp.status_code == 422

    headers, user = _signup_and_headers(client, "Alice Auth", "AliceAuth@example.com")
    assert user["name"] == "Alice Auth"

    # Duplicate email with different case -> 409
    dup = client.post(
        "/auth/signup",
        json={"name": "Alice Dup", "email": "aliceauth@example.com", "password": "Pass1234!"},
    )
    assert dup.status_code == 409

    # Login works and /auth/me succeeds
    login_resp = client.post(
        "/auth/login",
        json={"email": "ALICEAUTH@example.com", "password": "Pass1234!"},
    )
    assert login_resp.status_code == 200
    login_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}
    assert client.get("/auth/me", headers=login_headers).status_code == 200

    # Logout revokes session immediately
    assert client.post("/auth/logout", headers=login_headers).status_code == 200
    assert client.get("/auth/me", headers=login_headers).status_code == 401
    # Original signup session still valid until it logs out
    assert client.get("/auth/me", headers=headers).status_code == 200

    _cleanup_user("aliceauth@example.com")


def test_auth_rate_limiting(client: TestClient) -> None:
    for _ in range(15):
        client.post(
            "/auth/login",
            json={"email": "nobody@example.com", "password": "wrong"},
        )
    limited = client.post(
        "/auth/login",
        json={"email": "nobody@example.com", "password": "wrong"},
    )
    assert limited.status_code == 429


def test_scoped_meetings_and_scheduled_lifecycle(client: TestClient) -> None:
    h_a, _ = _signup_and_headers(client, "Alice Scope", "alicescope@example.com")
    h_b, _ = _signup_and_headers(client, "Bob Scope", "bobscope@example.com")

    inst = client.post("/meetings/instant", json={"title": "Alice Sync"}, headers=h_a)
    assert inst.status_code == 201
    code = inst.json()["meeting_code"]
    host_token = inst.json()["host_token"]

    assert any(m["meeting_code"] == code for m in client.get("/meetings/live", headers=h_a).json())
    assert not any(m["meeting_code"] == code for m in client.get("/meetings/live", headers=h_b).json())

    # Bob joins -> now visible in Bob's live meetings
    assert client.post(f"/meetings/{code}/join", json={}, headers=h_b).status_code == 200
    assert any(m["meeting_code"] == code for m in client.get("/meetings/live", headers=h_b).json())

    # End meeting -> moves to recent
    assert (
        client.post(
            f"/meetings/{code}/end", headers={**h_a, "X-Room-Token": host_token}
        ).status_code
        == 200
    )
    assert any(m["meeting_code"] == code for m in client.get("/meetings/recent", headers=h_a).json())

    # Scheduled meeting
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    sched = client.post(
        "/meetings/schedule",
        json={"title": "Future", "scheduled_start": future, "duration_minutes": 30},
        headers=h_a,
    )
    assert sched.status_code == 201
    sc_code = sched.json()["meeting_code"]
    assert client.post(f"/meetings/{sc_code}/host-token", headers=h_b).status_code == 403
    ht = client.post(f"/meetings/{sc_code}/host-token", headers=h_a)
    assert ht.status_code == 200
    assert ht.json()["meeting"]["status"] == "live"

    _cleanup_meeting(code)
    _cleanup_meeting(sc_code)
    _cleanup_user("alicescope@example.com")
    _cleanup_user("bobscope@example.com")


def test_one_participant_per_user_and_removed_cannot_rejoin(client: TestClient) -> None:
    h_host, _ = _signup_and_headers(client, "Host U", "hostu@example.com")
    h_guest, _ = _signup_and_headers(client, "Guest U", "guestu@example.com")

    inst = client.post("/meetings/instant", json={"title": "Unique"}, headers=h_host).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    j1 = client.post(f"/meetings/{code}/join", json={}, headers=h_guest)
    j2 = client.post(f"/meetings/{code}/join", json={"mic_on": False}, headers=h_guest)
    assert j1.status_code == 200 and j2.status_code == 200
    pid = j1.json()["participant"]["id"]
    assert j2.json()["participant"]["id"] == pid

    rem = client.post(
        f"/meetings/{code}/participants/{pid}/remove",
        headers={**h_host, "X-Room-Token": host_token},
    )
    assert rem.status_code == 200
    assert client.post(f"/meetings/{code}/join", json={}, headers=h_guest).status_code == 403

    _cleanup_meeting(code)
    _cleanup_user("hostu@example.com")
    _cleanup_user("guestu@example.com")


def test_host_and_cohost_permissions(client: TestClient) -> None:
    h_host, _ = _signup_and_headers(client, "Host P", "hostp@example.com")
    h_p1, _ = _signup_and_headers(client, "Cohost P1", "p1p@example.com")
    h_p2, _ = _signup_and_headers(client, "Guest P2", "p2p@example.com")

    inst = client.post("/meetings/instant", json={"title": "Perms"}, headers=h_host).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_pid = inst["participants"][0]["id"]

    p1 = client.post(f"/meetings/{code}/join", json={}, headers=h_p1).json()
    p2 = client.post(f"/meetings/{code}/join", json={}, headers=h_p2).json()
    p1_id, p1_token = p1["participant"]["id"], p1["token"]
    p2_id, p2_token = p2["participant"]["id"], p2["token"]

    # Regular participant P2 cannot mute/remove/end/chat-toggle
    assert (
        client.post(
            f"/meetings/{code}/participants/{p1_id}/mute",
            headers={**h_p2, "X-Room-Token": p2_token},
        ).status_code
        == 403
    )

    # Host promotes P1 to cohost
    coh = client.post(
        f"/meetings/{code}/participants/{p1_id}/cohost",
        headers={**h_host, "X-Room-Token": host_token},
    )
    assert coh.status_code == 200
    assert coh.json()["role"] == "cohost"
    p1_refreshed = client.post(
        f"/meetings/{code}/refresh-token",
        headers={**h_p1, "X-Room-Token": p1_token},
    ).json()["token"]

    # Co-host can mute P2, toggle chat, turn P2 camera off, but CANNOT end meeting, assign cohost, or mute/remove host
    assert (
        client.post(
            f"/meetings/{code}/participants/{p2_id}/mute",
            headers={**h_p1, "X-Room-Token": p1_refreshed},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{host_pid}/mute",
            headers={**h_p1, "X-Room-Token": p1_refreshed},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/end",
            headers={**h_p1, "X-Room-Token": p1_refreshed},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{p2_id}/cohost",
            headers={**h_p1, "X-Room-Token": p1_refreshed},
        ).status_code
        == 403
    )

    _cleanup_meeting(code)
    _cleanup_user("hostp@example.com")
    _cleanup_user("p1p@example.com")
    _cleanup_user("p2p@example.com")


def test_ws_chat_share_and_whiteboard(client: TestClient) -> None:
    h_host, _ = _signup_and_headers(client, "Host WS", "hostws@example.com")
    h_guest, _ = _signup_and_headers(client, "Guest WS", "guestws@example.com")

    inst = client.post("/meetings/instant", json={"title": "WS"}, headers=h_host).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={}, headers=h_guest).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        assert ws_host.receive_json()["type"] == "ice_servers"
        assert ws_host.receive_json() == {"type": "peer_reset", "participant_id": host_id}
        assert ws_host.receive_json()["type"] == "participants_update"
        assert ws_host.receive_json()["type"] == "share_state"
        assert ws_host.receive_json() == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            ws_guest.send_json({"type": "share_start"})
            assert ws_guest.receive_json()["type"] == "share_error"

            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # Chat message uses body field
            msg_resp = client.post(
                f"/meetings/{code}/messages",
                json={"body": "Hello room"},
                headers={**h_guest, "X-Room-Token": g1_token},
            )
            assert msg_resp.status_code == 201
            assert msg_resp.json()["body"] == "Hello room"
            assert ws_host.receive_json()["type"] == "chat_message"
            assert ws_guest.receive_json()["type"] == "chat_message"

            # Host opens whiteboard and draws; end clears
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            assert (
                client.post(
                    f"/meetings/{code}/end",
                    headers={**h_host, "X-Room-Token": host_token},
                ).status_code
                == 200
            )
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    _cleanup_meeting(code)
    _cleanup_user("hostws@example.com")
    _cleanup_user("guestws@example.com")


def test_seed_sample_data_idempotent_on_empty_db(client: TestClient) -> None:
    os.environ["SEED_PASSWORD"] = "SeedPass123!"
    from sqlalchemy import func
    db = SessionLocal()
    try:
        existing_users = db.scalar(select(func.count(User.id))) or 0
        if existing_users == 0:
            assert seed_sample_data(db) is True
        # Running on non-empty DB must be a no-op
        assert seed_sample_data(db) is False
    finally:
        db.close()

    if existing_users == 0:
        for code in ("11111111111", "22222222222", "33333333333"):
            _cleanup_meeting(code)
        for email in ("alice@linkup.local", "bob@linkup.local", "clara@linkup.local"):
            _cleanup_user(email)
