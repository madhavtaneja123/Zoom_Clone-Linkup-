from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    """Manage active WebSocket connections grouped by 11-digit meeting_code."""

    def __init__(self) -> None:
        self.rooms: dict[str, dict[WebSocket, int]] = {}
        self.share_states: dict[str, dict[str, Any]] = {}
        self.whiteboard_states: dict[str, dict[str, Any]] = {}

    def get_whiteboard_state(self, meeting_code: str) -> dict[str, Any]:
        state = self.whiteboard_states.get(meeting_code)
        if not state:
            return {
                "type": "whiteboard_state",
                "open": False,
                "strokes": [],
            }
        return {
            "type": "whiteboard_state",
            "open": bool(state["open"]),
            "strokes": list(state["strokes"]),
        }

    def clear_room_whiteboard(self, meeting_code: str) -> None:
        self.whiteboard_states.pop(meeting_code, None)

    def get_share_state(self, meeting_code: str) -> dict[str, Any]:
        state = self.share_states.get(meeting_code)
        if not state:
            return {
                "type": "share_state",
                "sharer_id": None,
                "allowed_sharer_ids": [],
                "pending_request_ids": [],
            }
        return {
            "type": "share_state",
            "sharer_id": state["sharer_id"],
            "allowed_sharer_ids": sorted(state["allowed_ids"]),
            "pending_request_ids": sorted(state["pending_ids"]),
        }

    def clear_participant_share(
        self, meeting_code: str, participant_id: int
    ) -> bool:
        state = self.share_states.get(meeting_code)
        if not state:
            return False
        changed = False
        if participant_id in state["allowed_ids"]:
            state["allowed_ids"].discard(participant_id)
            changed = True
        if participant_id in state["pending_ids"]:
            state["pending_ids"].discard(participant_id)
            changed = True
        if state["sharer_id"] == participant_id:
            state["sharer_id"] = None
            changed = True
        return changed

    def clear_room_share(self, meeting_code: str) -> None:
        self.share_states.pop(meeting_code, None)

    async def connect(
        self,
        meeting_code: str,
        websocket: WebSocket,
        participant_id: int,
        hello: dict[str, Any] | None = None,
    ) -> None:
        await websocket.accept()
        if hello is not None:
            await websocket.send_json(hello)
        room = self.rooms.setdefault(meeting_code, {})
        room[websocket] = participant_id

    def connected_ids(self, meeting_code: str) -> list[int]:
        room = self.rooms.get(meeting_code, {})
        return sorted(set(room.values()))

    def disconnect(self, meeting_code: str, websocket: WebSocket) -> int | None:
        room = self.rooms.get(meeting_code)
        if not room:
            return None
        participant_id = room.pop(websocket, None)
        if not room:
            self.rooms.pop(meeting_code, None)
        return participant_id

    def has_active_connection(self, meeting_code: str, participant_id: int) -> bool:
        room = self.rooms.get(meeting_code, {})
        return participant_id in room.values()

    async def close_participant(
        self, meeting_code: str, participant_id: int, code: int = 4003
    ) -> None:
        room = self.rooms.get(meeting_code)
        if not room:
            return
        targets = [ws for ws, pid in room.items() if pid == participant_id]
        for ws in targets:
            self.disconnect(meeting_code, ws)
            try:
                await ws.close(code=code)
            except Exception:
                pass

    async def broadcast(self, meeting_code: str, message: dict[str, Any]) -> None:
        room = self.rooms.get(meeting_code)
        if not room:
            return
        dead_sockets: list[WebSocket] = []
        for ws in list(room.keys()):
            try:
                await ws.send_json(message)
            except Exception:
                dead_sockets.append(ws)
        for ws in dead_sockets:
            self.disconnect(meeting_code, ws)

    async def send_to_participant(
        self, meeting_code: str, participant_id: int, message: dict[str, Any]
    ) -> None:
        room = self.rooms.get(meeting_code)
        if not room:
            return
        targets = [ws for ws, pid in room.items() if pid == participant_id]
        for ws in targets:
            try:
                await ws.send_json(message)
            except Exception:
                self.disconnect(meeting_code, ws)


manager = ConnectionManager()
