from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

from backend.database import SessionLocal
from backend.main import app
from backend.models import Meeting, Participant, User
from backend.seed import seed_mock_data
from backend.tokens import verify_room_token


@pytest.fixture(scope="module")
def client():
    """Provide a TestClient that triggers FastAPI lifespan startup."""
    with TestClient(app) as test_client:
        yield test_client


def test_health(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_get_me(client: TestClient) -> None:
    resp = client.get("/me")
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Alex Rivera"
    assert data["email"] == "alex.rivera@linkup.app"


def test_get_live_meetings(client: TestClient) -> None:
    resp = client.get("/meetings/live")
    assert resp.status_code == 200
    meetings = resp.json()
    test_room = next((m for m in meetings if m["meeting_code"] == "11111111111"), None)
    assert test_room is not None
    assert test_room["status"] == "live"
    assert test_room["participant_count"] == 3


def test_get_upcoming_meetings(client: TestClient) -> None:
    resp = client.get("/meetings/upcoming")
    assert resp.status_code == 200
    meetings = resp.json()
    assert len(meetings) >= 3
    assert all(m["status"] == "scheduled" for m in meetings)


def test_get_recent_meetings(client: TestClient) -> None:
    resp = client.get("/meetings/recent")
    assert resp.status_code == 200
    meetings = resp.json()
    assert len(meetings) >= 4
    assert all(m["status"] == "ended" for m in meetings)


def test_get_meeting_details_by_code_and_formatted_code(client: TestClient) -> None:
    for code in ("11111111111", "111 1111 1111"):
        resp = client.get(f"/meetings/{code}")
        assert resp.status_code == 200
        data = resp.json()
        assert data["meeting_code"] == "11111111111"
        assert data["host"]["email"] == "alex.rivera@linkup.app"
        participants = data["participants"]
        assert len(participants) == 3
        assert sum(1 for p in participants if p["is_muted"]) == 1
        assert all(p["is_mock"] for p in participants)


def test_get_meeting_details_not_found(client: TestClient) -> None:
    resp = client.get("/meetings/99999999999")
    assert resp.status_code == 404
    assert "not found" in resp.json()["detail"].lower()


def test_seed_is_idempotent(client: TestClient) -> None:
    db = SessionLocal()
    try:
        before_users = db.scalar(select(func.count(User.id)))
        before_meetings = db.scalar(select(func.count(Meeting.id)))
        seed_mock_data(db)
        after_users = db.scalar(select(func.count(User.id)))
        after_meetings = db.scalar(select(func.count(Meeting.id)))
        assert after_users == before_users == 1
        assert after_meetings == before_meetings
    finally:
        db.close()


def test_create_instant_meeting(client: TestClient) -> None:
    resp = client.post(
        "/meetings/instant",
        json={
            "title": "Ad-hoc Sync",
            "description": "Review sprint blockers",
            "mic_on": False,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    code = data["meeting_code"]
    assert len(code) == 11 and code.isdigit()
    assert data["status"] == "live"
    assert data["type"] == "instant"
    assert data["description"] == "Review sprint blockers"
    assert data["host"]["email"] == "alex.rivera@linkup.app"
    assert len(data["participants"]) == 1
    assert data["participants"][0]["role"] == "host"
    assert data["participants"][0]["is_muted"] is True

    # Host can end meeting for all
    end_resp = client.post(f"/meetings/{code}/end")
    assert end_resp.status_code == 200
    ended = end_resp.json()
    assert ended["status"] == "ended"
    assert ended["ended_at"] is not None

    # Cleanup created test meeting
    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_create_scheduled_meeting_and_validation(client: TestClient) -> None:
    # Reject empty title
    future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    bad_title = client.post(
        "/meetings/schedule",
        json={"title": "   ", "scheduled_start": future, "duration_minutes": 30},
    )
    assert bad_title.status_code == 422

    # Reject past time
    past = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    bad_time = client.post(
        "/meetings/schedule",
        json={"title": "Past Call", "scheduled_start": past, "duration_minutes": 30},
    )
    assert bad_time.status_code == 422

    # Valid scheduled meeting
    resp = client.post(
        "/meetings/schedule",
        json={
            "title": "Design Handoff",
            "description": "Review tokens",
            "scheduled_start": future,
            "duration_minutes": 45,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    code = data["meeting_code"]
    assert len(code) == 11 and code.isdigit()
    assert data["status"] == "scheduled"
    assert data["type"] == "scheduled"
    assert data["duration_minutes"] == 45

    # Appears in upcoming
    upcoming = client.get("/meetings/upcoming").json()
    assert any(m["meeting_code"] == code for m in upcoming)

    # Cannot end a scheduled (not-yet-live) meeting
    end_scheduled = client.post(f"/meetings/{code}/end")
    assert end_scheduled.status_code == 400

    # Cleanup created test meeting
    db = SessionLocal()
    try:
        db.execute(delete(Meeting).where(Meeting.meeting_code == code))
        db.commit()
    finally:
        db.close()


def test_guest_join_validation_tokens_no_duplicate_and_ws(client: TestClient) -> None:
    # 1. Invalid ID format -> 400
    assert client.get("/meetings/abc").status_code == 400
    assert (
        client.post("/meetings/123/join", json={"display_name": "Guest"}).status_code
        == 400
    )

    # 2. Unknown ID -> 404
    assert (
        client.post(
            "/meetings/99999999999/join", json={"display_name": "Guest"}
        ).status_code
        == 404
    )

    # 3. Ended meeting -> 400
    recent = client.get("/meetings/recent").json()
    ended_code = recent[0]["meeting_code"]
    ended_join = client.post(
        f"/meetings/{ended_code}/join", json={"display_name": "Guest"}
    )
    assert ended_join.status_code == 400
    assert "ended" in ended_join.json()["detail"].lower()

    # 4. Empty display name -> 422
    assert (
        client.post(
            "/meetings/11111111111/join", json={"display_name": "   "}
        ).status_code
        == 422
    )

    # 5. Create fresh instant meeting -> host gets host_token
    inst = client.post("/meetings/instant", json={"title": "WS Test Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    assert host_token
    assert verify_room_token(host_token)["role"] == "host"

    # 6. Guest joins -> gets participant token; guest token cannot end meeting
    join_resp = client.post(
        f"/meetings/{code}/join", json={"display_name": "Guest Priya"}
    )
    assert join_resp.status_code == 200
    join_data = join_resp.json()
    guest_token = join_data["token"]
    guest_id = join_data["participant"]["id"]
    assert join_data["participant"]["role"] == "participant"
    assert verify_room_token(guest_token)["role"] == "participant"

    assert (
        client.post(
            f"/meetings/{code}/end", headers={"X-Room-Token": guest_token}
        ).status_code
        == 403
    )

    # 7. Re-joining with X-Room-Token does not create duplicate participant
    rejoin = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Priya"},
        headers={"X-Room-Token": guest_token},
    )
    assert rejoin.status_code == 200
    assert rejoin.json()["participant"]["id"] == guest_id

    # 8. WebSocket sends ice_servers hello, peer_reset, and live participants_update
    with client.websocket_connect(f"/ws/meetings/{code}?token={guest_token}") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "ice_servers"
        assert isinstance(hello["ice_servers"], list)
        reset_msg = ws.receive_json()
        assert reset_msg == {"type": "peer_reset", "participant_id": guest_id}
        msg = ws.receive_json()
        assert msg["type"] == "participants_update"
        assert guest_id in msg["connected_ids"]
        names = [p["display_name"] for p in msg["participants"]]
        assert "Guest Priya" in names

    # Host ends meeting
    assert (
        client.post(
            f"/meetings/{code}/end", headers={"X-Room-Token": host_token}
        ).status_code
        == 200
    )

    # Cleanup
    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_websocket_rejects_disallowed_origin(client: TestClient) -> None:
    from starlette.websockets import WebSocketDisconnect

    inst = client.post("/meetings/instant", json={"title": "Origin Test"}).json()
    code = inst["meeting_code"]
    token = inst["host_token"]

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f"/ws/meetings/{code}?token={token}",
            headers={"origin": "https://evil.example.com"},
        ):
            pass

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_controls_cohost_handoff_and_remove_blocks_reconnect(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Controls Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest Two"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    g2_id, g2_token = g2["participant"]["id"], g2["token"]

    # 1. Guest cannot call mute-all or remove -> 403
    assert (
        client.post(f"/meetings/{code}/mute-all", headers={"X-Room-Token": g1_token}).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g2_id}/remove",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # 2. Participant can mute self, cannot mute another participant or host -> 403
    self_mute = client.post(
        f"/meetings/{code}/participants/{g1_id}/mute",
        headers={"X-Room-Token": g1_token},
    )
    assert self_mute.status_code == 200
    assert self_mute.json()["is_muted"] is True

    host_id = inst["participants"][0]["id"]
    assert (
        client.post(
            f"/meetings/{code}/participants/{host_id}/mute",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g2_id}/mute",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host can mute Guest Two -> 200
    mute_resp = client.post(
        f"/meetings/{code}/participants/{g2_id}/mute",
        headers={"X-Room-Token": host_token},
    )
    assert mute_resp.status_code == 200
    assert mute_resp.json()["is_muted"] is True

    # 3. Host assigns Guest One as co-host
    cohost_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/cohost",
        headers={"X-Room-Token": host_token},
    )
    assert cohost_resp.status_code == 200
    assert cohost_resp.json()["role"] == "cohost"

    # Refresh co-host token to carry cohost role
    g1_cohost_token = client.post(
        f"/meetings/{code}/refresh-token", headers={"X-Room-Token": g1_token}
    ).json()["token"]
    assert verify_room_token(g1_cohost_token)["role"] == "cohost"

    # While main host is active, co-host cannot mute-all
    assert (
        client.post(
            f"/meetings/{code}/mute-all", headers={"X-Room-Token": g1_cohost_token}
        ).status_code
        == 403
    )

    # 4. Main host leaves -> co-host becomes acting host and CAN mute-all
    assert (
        client.post(f"/meetings/{code}/leave", headers={"X-Room-Token": host_token}).status_code
        == 200
    )
    assert (
        client.post(
            f"/meetings/{code}/mute-all", headers={"X-Room-Token": g1_cohost_token}
        ).status_code
        == 200
    )

    # 5. Main host rejoins -> main host regains control and co-host reverts
    rejoin_host = client.post(f"/meetings/{code}/host-token").json()
    new_host_token = rejoin_host["token"]
    assert (
        client.post(
            f"/meetings/{code}/mute-all", headers={"X-Room-Token": g1_cohost_token}
        ).status_code
        == 403
    )

    # 6. Host removes Guest Two -> Guest Two cannot reconnect with same token
    assert (
        client.post(
            f"/meetings/{code}/participants/{g2_id}/remove",
            headers={"X-Room-Token": new_host_token},
        ).status_code
        == 200
    )
    reconnect = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Two"},
        headers={"X-Room-Token": g2_token},
    )
    assert reconnect.status_code == 403

    # Cleanup
    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_websocket_rejects_disallowed_origin(client: TestClient) -> None:
    from starlette.websockets import WebSocketDisconnect

    inst = client.post("/meetings/instant", json={"title": "Origin Test"}).json()
    code = inst["meeting_code"]
    token = inst["host_token"]

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f"/ws/meetings/{code}?token={token}",
            headers={"origin": "https://evil.example.com"},
        ):
            pass

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_chat_controls_enforcement_persistence_and_ws(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Chat Controls Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    assert inst["chat_enabled"] is True

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest A"}).json()
    g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest B"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    g2_token = g2["token"]
    assert g1["participant"]["can_chat"] is True

    # 1. Guest cannot call host chat controls -> 403
    assert (
        client.post(f"/meetings/{code}/chat-toggle", headers={"X-Room-Token": g1_token}).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/chat",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # 2. Guest A can send when chat_enabled and can_chat are both True
    msg1 = client.post(
        f"/meetings/{code}/messages",
        json={"content": "Hello everyone!"},
        headers={"X-Room-Token": g1_token},
    )
    assert msg1.status_code == 201
    assert msg1.json()["content"] == "Hello everyone!"

    # 3. Host disables chat for everyone -> Guest A blocked (403), Host still allowed (201)
    with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws:
        _ = ws.receive_json()  # ice_servers hello
        _ = ws.receive_json()  # peer_reset
        _ = ws.receive_json()  # initial participants_update
        _ = ws.receive_json()  # initial share_state
        _ = ws.receive_json()  # initial whiteboard_state

        toggle_off = client.post(
            f"/meetings/{code}/chat-toggle", headers={"X-Room-Token": host_token}
        )
        assert toggle_off.status_code == 200
        assert toggle_off.json()["chat_enabled"] is False

        ws_event = ws.receive_json()
        assert ws_event["type"] == "chat_settings_update"
        assert ws_event["chat_enabled"] is False

        blocked_global = client.post(
            f"/meetings/{code}/messages",
            json={"content": "Blocked msg"},
            headers={"X-Room-Token": g1_token},
        )
        assert blocked_global.status_code == 403

        host_msg = client.post(
            f"/meetings/{code}/messages",
            json={"content": "Host announcement"},
            headers={"X-Room-Token": host_token},
        )
        assert host_msg.status_code == 201
        ws_chat = ws.receive_json()
        assert ws_chat["type"] == "chat_message"
        assert ws_chat["message"]["content"] == "Host announcement"

        # 4. Host re-enables global chat, then disables chat for Guest A only
        assert (
            client.post(f"/meetings/{code}/chat-toggle", headers={"X-Room-Token": host_token}).json()[
                "chat_enabled"
            ]
            is True
        )
        assert ws.receive_json()["type"] == "chat_settings_update"

        disable_g1 = client.post(
            f"/meetings/{code}/participants/{g1_id}/chat",
            headers={"X-Room-Token": host_token},
        )
        assert disable_g1.status_code == 200
        assert disable_g1.json()["can_chat"] is False

        ws_p_update = ws.receive_json()
        assert ws_p_update["type"] == "participants_update"

        # Guest A is blocked (403), Guest B can still send (201)
        assert (
            client.post(
                f"/meetings/{code}/messages",
                json={"content": "Still blocked"},
                headers={"X-Room-Token": g1_token},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/meetings/{code}/messages",
                json={"content": "Guest B here"},
                headers={"X-Room-Token": g2_token},
            ).status_code
            == 201
        )

    # 5. Settings & messages survive refresh/reconnect
    with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_reconnected:
        _ = ws_reconnected.receive_json()  # ice_servers hello
        _ = ws_reconnected.receive_json()  # peer_reset
        rejoined = ws_reconnected.receive_json()
        assert rejoined["type"] == "participants_update"
        g1_after = next(p for p in rejoined["participants"] if p["id"] == g1_id)
        assert g1_after["can_chat"] is False

    detail = client.get(f"/meetings/{code}").json()
    assert detail["chat_enabled"] is True
    assert [m["content"] for m in detail["messages"]] == [
        "Hello everyone!",
        "Host announcement",
        "Guest B here",
    ]

    # Cleanup
    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_websocket_rejects_disallowed_origin(client: TestClient) -> None:
    from starlette.websockets import WebSocketDisconnect

    inst = client.post("/meetings/instant", json={"title": "Origin Test"}).json()
    code = inst["meeting_code"]
    token = inst["host_token"]

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f"/ws/meetings/{code}?token={token}",
            headers={"origin": "https://evil.example.com"},
        ):
            pass

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_host_camera_controls_and_block(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Camera Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(
        f"/meetings/{code}/join",
        json={"display_name": "Guest Cam", "mic_on": True, "video_on": True},
    ).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]
    assert g1["participant"]["is_video_on"] is True
    assert g1["participant"]["can_video"] is True

    # Guest cannot call host camera controls -> 403
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-off",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/meetings/{code}/participants/{g1_id}/video-permission",
            headers={"X-Room-Token": g1_token},
        ).status_code
        == 403
    )

    # Host turns guest camera off (guest can still turn it back on when can_video=True)
    off_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-off",
        headers={"X-Room-Token": host_token},
    )
    assert off_resp.status_code == 200
    assert off_resp.json()["is_video_on"] is False

    on_again = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert on_again.status_code == 200
    assert on_again.json()["is_video_on"] is True

    # Host blocks guest camera -> turns off & blocks turning back on (403)
    block_resp = client.post(
        f"/meetings/{code}/participants/{g1_id}/video-permission",
        headers={"X-Room-Token": host_token},
    )
    assert block_resp.status_code == 200
    assert block_resp.json()["can_video"] is False
    assert block_resp.json()["is_video_on"] is False

    blocked_attempt = client.post(
        f"/meetings/{code}/participants/{g1_id}/video",
        headers={"X-Room-Token": g1_token},
    )
    assert blocked_attempt.status_code == 403

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_screen_share_permissions_and_override(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "Share Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]
    host_id = inst["participants"][0]["id"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Guest One"}).json()
    g1_id, g1_token = g1["participant"]["id"], g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        _ = ws_host.receive_json()  # ice_servers
        _ = ws_host.receive_json()  # peer_reset
        _ = ws_host.receive_json()  # participants_update
        init_share = ws_host.receive_json()
        assert init_share["type"] == "share_state"
        assert init_share["sharer_id"] is None
        init_wb = ws_host.receive_json()
        assert init_wb == {"type": "whiteboard_state", "open": False, "strokes": []}

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            _ = ws_guest.receive_json()  # ice_servers
            _ = ws_guest.receive_json()  # peer_reset
            _ = ws_guest.receive_json()  # participants_update
            _ = ws_guest.receive_json()  # share_state
            _ = ws_guest.receive_json()  # whiteboard_state

            # Drain host notifications for guest connect
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Guest cannot share without approval or approve themselves
            ws_guest.send_json({"type": "share_start"})
            err1 = ws_guest.receive_json()
            assert err1["type"] == "share_error"

            ws_guest.send_json({"type": "share_approve", "target_id": g1_id})
            err2 = ws_guest.receive_json()
            assert err2["type"] == "share_error"

            # 2. Guest requests -> Host approves -> Guest starts sharing
            ws_guest.send_json({"type": "share_request"})
            req_state = ws_guest.receive_json()
            assert req_state["type"] == "share_state"
            assert g1_id in req_state["pending_request_ids"]
            assert ws_host.receive_json()["pending_request_ids"] == [g1_id]

            ws_host.send_json({"type": "share_approve", "target_id": g1_id})
            app_state_h = ws_host.receive_json()
            app_state_g = ws_guest.receive_json()
            assert g1_id in app_state_h["allowed_sharer_ids"]
            assert g1_id in app_state_g["allowed_sharer_ids"]

            ws_guest.send_json({"type": "share_start"})
            start_h = ws_host.receive_json()
            start_g = ws_guest.receive_json()
            assert start_h["sharer_id"] == g1_id
            assert start_g["sharer_id"] == g1_id

            # 3. Host starting share overrides current sharer
            ws_host.send_json({"type": "share_start"})
            override_h = ws_host.receive_json()
            override_g = ws_guest.receive_json()
            assert override_h["sharer_id"] == host_id
            assert override_g["sharer_id"] == host_id

            # 4. Host stops and revokes guest permission
            ws_host.send_json({"type": "share_stop"})
            assert ws_host.receive_json()["sharer_id"] is None
            assert ws_guest.receive_json()["sharer_id"] is None

            ws_host.send_json({"type": "share_revoke", "target_id": g1_id})
            rev_h = ws_host.receive_json()
            rev_g = ws_guest.receive_json()
            assert rev_h["allowed_sharer_ids"] == []
            assert rev_g["allowed_sharer_ids"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()


def test_whiteboard_permissions_and_state(client: TestClient) -> None:
    inst = client.post("/meetings/instant", json={"title": "WB Room"}).json()
    code = inst["meeting_code"]
    host_token = inst["host_token"]

    g1 = client.post(f"/meetings/{code}/join", json={"display_name": "Viewer"}).json()
    g1_token = g1["token"]

    with client.websocket_connect(f"/ws/meetings/{code}?token={host_token}") as ws_host:
        for _ in range(5):
            _ = ws_host.receive_json()

        with client.websocket_connect(f"/ws/meetings/{code}?token={g1_token}") as ws_guest:
            for _ in range(5):
                _ = ws_guest.receive_json()
            _ = ws_host.receive_json()  # peer_reset
            _ = ws_host.receive_json()  # participants_update

            # 1. Non-host cannot open or draw on whiteboard
            ws_guest.send_json({"type": "wb_open"})
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            ws_guest.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s-bad",
                            "tool": "pen",
                            "color": "#ffffff",
                            "width": 4,
                            "points": [[0.1, 0.2]],
                        }
                    ],
                }
            )
            assert ws_guest.receive_json()["type"] == "whiteboard_error"

            # 2. Host opens whiteboard and sends batched stroke
            ws_host.send_json({"type": "wb_open"})
            assert ws_host.receive_json() == {"type": "wb_visibility", "open": True}
            assert ws_guest.receive_json() == {"type": "wb_visibility", "open": True}

            ws_host.send_json(
                {
                    "type": "wb_strokes",
                    "strokes": [
                        {
                            "id": "s1",
                            "tool": "pen",
                            "color": "#38bdf8",
                            "width": 4,
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                        }
                    ],
                }
            )
            assert ws_host.receive_json()["type"] == "wb_strokes"
            assert ws_guest.receive_json()["type"] == "wb_strokes"

            # 3. Late joiner receives open whiteboard and strokes
            g2 = client.post(f"/meetings/{code}/join", json={"display_name": "Late"}).json()
            with client.websocket_connect(f"/ws/meetings/{code}?token={g2['token']}") as ws_late:
                _ = ws_late.receive_json()  # ice_servers
                _ = ws_late.receive_json()  # peer_reset
                _ = ws_late.receive_json()  # participants_update
                _ = ws_late.receive_json()  # share_state
                wb_state = ws_late.receive_json()
                assert wb_state["type"] == "whiteboard_state"
                assert wb_state["open"] is True
                assert len(wb_state["strokes"]) == 1
                assert wb_state["strokes"][0]["id"] == "s1"

            # 4. Undo removes stroke; end_meeting_for_all clears board state
            ws_host.send_json({"type": "wb_undo"})
            while True:
                undo_h = ws_host.receive_json()
                if undo_h.get("type") == "whiteboard_state":
                    break
            while True:
                undo_g = ws_guest.receive_json()
                if undo_g.get("type") == "whiteboard_state":
                    break
            assert undo_h["strokes"] == []
            assert undo_g["strokes"] == []

            assert (
                client.post(f"/meetings/{code}/end", headers={"X-Room-Token": host_token}).status_code
                == 200
            )
            from backend.ws import manager as ws_manager
            assert ws_manager.get_whiteboard_state(code)["open"] is False
            assert ws_manager.get_whiteboard_state(code)["strokes"] == []

    db = SessionLocal()
    try:
        m = db.scalar(select(Meeting).where(Meeting.meeting_code == code))
        if m:
            db.delete(m)
            db.commit()
    finally:
        db.close()
