import json
import os
import re
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import (
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, text
from sqlalchemy.orm import Session, joinedload

from backend.database import Base, SessionLocal, engine, get_db
from backend.deps import get_current_user
from backend.ice import get_ice_servers
from backend.models import ChatMessage, Meeting, Participant, User
from backend.schemas import (
    ChatMessageCreate,
    ChatMessageOut,
    InstantMeetingCreate,
    JoinMeetingRequest,
    MeetingDetailOut,
    MeetingOut,
    ParticipantOut,
    RoomSessionOut,
    ScheduledMeetingCreate,
    UserOut,
)
from backend.seed import seed_mock_data
from backend.tokens import create_room_token, verify_room_token
from backend.ws import manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database tables and seed idempotent mock data on startup."""
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        p_cols = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(participants)")).fetchall()
        ]
        if "is_removed" not in p_cols:
            conn.execute(
                text(
                    "ALTER TABLE participants ADD COLUMN is_removed BOOLEAN NOT NULL DEFAULT 0"
                )
            )
        if "can_chat" not in p_cols:
            conn.execute(
                text(
                    "ALTER TABLE participants ADD COLUMN can_chat BOOLEAN NOT NULL DEFAULT 1"
                )
            )
        if "is_video_on" not in p_cols:
            conn.execute(
                text(
                    "ALTER TABLE participants ADD COLUMN is_video_on BOOLEAN NOT NULL DEFAULT 1"
                )
            )
        if "can_video" not in p_cols:
            conn.execute(
                text(
                    "ALTER TABLE participants ADD COLUMN can_video BOOLEAN NOT NULL DEFAULT 1"
                )
            )
        m_cols = [
            row[1]
            for row in conn.execute(text("PRAGMA table_info(meetings)")).fetchall()
        ]
        if "chat_enabled" not in m_cols:
            conn.execute(
                text(
                    "ALTER TABLE meetings ADD COLUMN chat_enabled BOOLEAN NOT NULL DEFAULT 1"
                )
            )
    db = SessionLocal()
    try:
        seed_mock_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="LINKUP API",
    description="Backend API for LINKUP video conferencing platform",
    version="0.4.0",
    lifespan=lifespan,
)

def _parse_allowed_origins() -> list[str]:
    raw = os.environ.get(
        "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    )
    origins = {
        o.strip().rstrip("/") for o in raw.split(",") if o.strip()
    }
    origins.update({"http://localhost:3000", "http://127.0.0.1:3000"})
    return sorted(origins)


ALLOWED_ORIGINS = _parse_allowed_origins()

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _normalize_and_validate_code(raw_code: str) -> str:
    """Strip spaces/hyphens and verify an 11-digit numeric meeting code."""
    normalized = re.sub(r"[\s-]+", "", raw_code)
    if not re.fullmatch(r"\d{11}", normalized):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Meeting ID. Please enter an 11-digit numeric code.",
        )
    return normalized


def _generate_unique_meeting_code(db: Session) -> str:
    """Generate a unique 11-digit numeric meeting code."""
    for _ in range(10):
        code = str(secrets.randbelow(90_000_000_000) + 10_000_000_000)
        exists = db.scalar(select(Meeting.id).where(Meeting.meeting_code == code))
        if exists is None:
            return code
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Failed to generate a unique meeting code.",
    )


def _active_participants(meeting: Meeting) -> list[Participant]:
    return [
        p
        for p in meeting.participants
        if p.left_at is None and not p.is_removed
    ]


def _acting_host_participant(meeting: Meeting) -> Participant | None:
    """Return the main host if active, otherwise the active co-host if present."""
    active = _active_participants(meeting)
    main_host = next(
        (p for p in active if p.user_id == meeting.host_id and p.role == "host"),
        None,
    )
    if main_host is not None:
        return main_host
    return next((p for p in active if p.role == "cohost"), None)


def _authorize_host_action(
    db: Session,
    meeting: Meeting,
    x_room_token: str | None,
    current_user: User | None = None,
) -> Participant | None:
    """Verify host or acting-cohost authority via signed token role (or demo host)."""
    acting_host = _acting_host_participant(meeting)
    if x_room_token:
        try:
            claims = verify_room_token(x_room_token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
            ) from exc

        if claims.get("meeting_code") != meeting.meeting_code:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Token does not match this meeting.",
            )

        actor = db.get(Participant, claims.get("participant_id"))
        if actor is None or actor.is_removed or actor.left_at is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Participant is no longer active in this meeting.",
            )

        token_role = claims.get("role")
        if token_role == "host" and actor.role == "host":
            return actor
        if (
            token_role == "cohost"
            and actor.role == "cohost"
            and acting_host is not None
            and acting_host.id == actor.id
        ):
            return actor

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Host permission required for this action.",
        )

    if current_user is not None and meeting.host_id == current_user.id:
        return acting_host

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Host permission required for this action.",
    )


def _to_meeting_out(meeting: Meeting) -> MeetingOut:
    """Convert an ORM Meeting with loaded host & participants into MeetingOut."""
    active = _active_participants(meeting)
    return MeetingOut(
        id=meeting.id,
        meeting_code=meeting.meeting_code,
        host_id=meeting.host_id,
        title=meeting.title,
        description=meeting.description,
        type=meeting.type,
        status=meeting.status,
        scheduled_start=meeting.scheduled_start,
        duration_minutes=meeting.duration_minutes,
        started_at=meeting.started_at,
        ended_at=meeting.ended_at,
        chat_enabled=meeting.chat_enabled,
        created_at=meeting.created_at,
        host=UserOut.model_validate(meeting.host),
        participant_count=len(active),
    )


def _to_meeting_detail_out(
    meeting: Meeting, host_token: str | None = None
) -> MeetingDetailOut:
    base = _to_meeting_out(meeting)
    active = _active_participants(meeting)
    sorted_msgs = sorted(meeting.messages, key=lambda m: m.created_at)
    return MeetingDetailOut(
        **base.model_dump(),
        participants=[ParticipantOut.model_validate(p) for p in active],
        messages=[ChatMessageOut.model_validate(m) for m in sorted_msgs],
        host_token=host_token,
    )


def _load_meeting_or_404(db: Session, meeting_code: str) -> Meeting:
    normalized = _normalize_and_validate_code(meeting_code)
    stmt = (
        select(Meeting)
        .options(
            joinedload(Meeting.host),
            joinedload(Meeting.participants),
            joinedload(Meeting.messages),
        )
        .where(Meeting.meeting_code == normalized)
    )
    meeting = db.scalars(stmt).unique().first()
    if meeting is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Meeting '{meeting_code}' not found.",
        )
    return meeting


async def _broadcast_participants(db: Session, meeting_code: str) -> None:
    """Query active participants and broadcast them to all WS clients in room."""
    stmt = (
        select(Meeting)
        .options(joinedload(Meeting.participants))
        .where(Meeting.meeting_code == meeting_code)
    )
    meeting = db.scalars(stmt).unique().first()
    if meeting is None:
        return
    active = _active_participants(meeting)
    acting = _acting_host_participant(meeting)
    serialized = [
        ParticipantOut.model_validate(p).model_dump(mode="json") for p in active
    ]
    await manager.broadcast(
        meeting_code,
        {
            "type": "participants_update",
            "participants": serialized,
            "acting_host_id": acting.id if acting else None,
            "connected_ids": manager.connected_ids(meeting_code),
        },
    )


@app.get("/health")
def health_check() -> dict[str, str]:
    """Return service health status for readiness checks."""
    return {"status": "ok", "service": "linkup-backend"}


@app.get("/me", response_model=UserOut)
def read_current_user(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return the currently active demo user."""
    return UserOut.model_validate(current_user)


@app.get("/meetings/live", response_model=list[MeetingOut])
def list_live_meetings(db: Session = Depends(get_db)) -> list[MeetingOut]:
    """Return all currently live meetings ordered by most recently started."""
    stmt = (
        select(Meeting)
        .options(joinedload(Meeting.host), joinedload(Meeting.participants))
        .where(Meeting.status == "live")
        .order_by(Meeting.started_at.desc())
    )
    meetings = db.scalars(stmt).unique().all()
    return [_to_meeting_out(m) for m in meetings]


@app.get("/meetings/upcoming", response_model=list[MeetingOut])
def list_upcoming_meetings(db: Session = Depends(get_db)) -> list[MeetingOut]:
    """Return scheduled upcoming meetings ordered by scheduled start time."""
    stmt = (
        select(Meeting)
        .options(joinedload(Meeting.host), joinedload(Meeting.participants))
        .where(Meeting.status == "scheduled")
        .order_by(Meeting.scheduled_start.asc())
    )
    meetings = db.scalars(stmt).unique().all()
    return [_to_meeting_out(m) for m in meetings]


@app.get("/meetings/recent", response_model=list[MeetingOut])
def list_recent_meetings(db: Session = Depends(get_db)) -> list[MeetingOut]:
    """Return ended meetings ordered by most recently ended."""
    stmt = (
        select(Meeting)
        .options(joinedload(Meeting.host), joinedload(Meeting.participants))
        .where(Meeting.status == "ended")
        .order_by(Meeting.ended_at.desc())
    )
    meetings = db.scalars(stmt).unique().all()
    return [_to_meeting_out(m) for m in meetings]


@app.post(
    "/meetings/instant",
    response_model=MeetingDetailOut,
    status_code=status.HTTP_201_CREATED,
)
def create_instant_meeting(
    payload: InstantMeetingCreate | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MeetingDetailOut:
    """Create a live instant meeting with the current user as host."""
    now = datetime.now(timezone.utc)
    title = (
        payload.title.strip()
        if payload and payload.title and payload.title.strip()
        else f"{current_user.name}'s Instant Meeting"
    )
    duration = payload.duration_minutes if payload else 60
    description = (
        payload.description.strip()
        if payload and payload.description and payload.description.strip()
        else None
    )
    mic_on = payload.mic_on if payload else True
    video_on = payload.video_on if payload else True

    meeting = Meeting(
        meeting_code=_generate_unique_meeting_code(db),
        host_id=current_user.id,
        title=title,
        description=description,
        type="instant",
        status="live",
        scheduled_start=None,
        duration_minutes=duration,
        started_at=now,
        ended_at=None,
    )
    db.add(meeting)
    db.flush()

    host_participant = Participant(
        meeting_id=meeting.id,
        user_id=current_user.id,
        display_name=current_user.name,
        role="host",
        is_muted=not mic_on,
        is_video_on=video_on,
        can_video=True,
        is_mock=False,
        joined_at=now,
    )
    db.add(host_participant)
    db.commit()

    created = _load_meeting_or_404(db, meeting.meeting_code)
    host_token = create_room_token(
        meeting_code=created.meeting_code,
        participant_id=host_participant.id,
        display_name=host_participant.display_name,
        role="host",
    )
    return _to_meeting_detail_out(created, host_token=host_token)


@app.post(
    "/meetings/schedule",
    response_model=MeetingOut,
    status_code=status.HTTP_201_CREATED,
)
def create_scheduled_meeting(
    payload: ScheduledMeetingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MeetingOut:
    """Schedule a future meeting stored in UTC."""
    meeting = Meeting(
        meeting_code=_generate_unique_meeting_code(db),
        host_id=current_user.id,
        title=payload.title,
        description=payload.description.strip() if payload.description else None,
        type="scheduled",
        status="scheduled",
        scheduled_start=payload.scheduled_start,
        duration_minutes=payload.duration_minutes,
        started_at=None,
        ended_at=None,
    )
    db.add(meeting)
    db.commit()

    created = _load_meeting_or_404(db, meeting.meeting_code)
    return _to_meeting_out(created)


@app.post("/meetings/{meeting_code}/join", response_model=RoomSessionOut)
async def join_meeting_as_guest(
    meeting_code: str,
    payload: JoinMeetingRequest,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> RoomSessionOut:
    """Join a meeting as a guest with a display name and receive a signed token."""
    meeting = _load_meeting_or_404(db, meeting_code)
    if meeting.status == "ended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This meeting has already ended.",
        )

    if len(_active_participants(meeting)) >= 50 and not x_room_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Meeting is full (maximum 50 participants).",
        )

    participant: Participant | None = None
    if x_room_token:
        try:
            claims = verify_room_token(x_room_token)
            if claims.get("meeting_code") == meeting.meeting_code:
                existing = db.get(Participant, claims.get("participant_id"))
                if existing and existing.meeting_id == meeting.id:
                    if existing.is_removed:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="You were removed from this meeting and cannot reconnect with this token.",
                        )
                    existing.display_name = payload.display_name
                    existing.is_muted = not payload.mic_on
                    existing.is_video_on = payload.video_on and existing.can_video
                    existing.left_at = None
                    participant = existing
        except HTTPException:
            raise
        except ValueError:
            participant = None

    if participant is None:
        participant = Participant(
            meeting_id=meeting.id,
            user_id=None,
            display_name=payload.display_name,
            role="participant",
            is_muted=not payload.mic_on,
            is_video_on=payload.video_on,
            can_video=True,
            is_mock=False,
            joined_at=datetime.now(timezone.utc),
        )
        db.add(participant)

    db.commit()
    db.refresh(participant)

    token = create_room_token(
        meeting_code=meeting.meeting_code,
        participant_id=participant.id,
        display_name=participant.display_name,
        role=participant.role,
    )
    await _broadcast_participants(db, meeting.meeting_code)

    refreshed = _load_meeting_or_404(db, meeting.meeting_code)
    return RoomSessionOut(
        meeting=_to_meeting_detail_out(refreshed),
        participant=ParticipantOut.model_validate(participant),
        token=token,
    )


@app.post("/meetings/{meeting_code}/host-token", response_model=RoomSessionOut)
async def issue_host_token(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> RoomSessionOut:
    """Issue or reuse a signed host token for the meeting's host."""
    meeting = _load_meeting_or_404(db, meeting_code)
    if meeting.host_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the meeting host can obtain a host token.",
        )
    if meeting.status == "ended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This meeting has already ended.",
        )

    if len(_active_participants(meeting)) >= 50 and not x_room_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Meeting is full (maximum 50 participants).",
        )

    now = datetime.now(timezone.utc)
    if meeting.status == "scheduled":
        meeting.status = "live"
        meeting.started_at = now

    host_participant = next(
        (
            p
            for p in meeting.participants
            if p.user_id == current_user.id and p.role == "host"
        ),
        None,
    )
    if host_participant is None:
        host_participant = Participant(
            meeting_id=meeting.id,
            user_id=current_user.id,
            display_name=current_user.name,
            role="host",
            is_muted=False,
            is_mock=False,
            joined_at=now,
        )
        db.add(host_participant)
    else:
        host_participant.left_at = None

    db.commit()
    db.refresh(host_participant)

    token = create_room_token(
        meeting_code=meeting.meeting_code,
        participant_id=host_participant.id,
        display_name=host_participant.display_name,
        role="host",
    )
    await _broadcast_participants(db, meeting.meeting_code)

    refreshed = _load_meeting_or_404(db, meeting.meeting_code)
    return RoomSessionOut(
        meeting=_to_meeting_detail_out(refreshed),
        participant=ParticipantOut.model_validate(host_participant),
        token=token,
    )


@app.post("/meetings/{meeting_code}/leave")
async def leave_meeting(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Mark a participant as left using their signed room token and broadcast."""
    normalized = _normalize_and_validate_code(meeting_code)
    if not x_room_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing room token.",
        )
    try:
        claims = verify_room_token(x_room_token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
        ) from exc

    if claims.get("meeting_code") != normalized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token does not match this meeting.",
        )

    participant = db.get(Participant, claims.get("participant_id"))
    if participant and participant.left_at is None:
        participant.left_at = datetime.now(timezone.utc)
        db.commit()
        if manager.clear_participant_share(normalized, participant.id):
            await manager.broadcast(normalized, manager.get_share_state(normalized))
        await _broadcast_participants(db, normalized)

    return {"status": "left"}


@app.post("/meetings/{meeting_code}/refresh-token")
def refresh_room_token(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Re-issue a signed token reflecting the participant's latest DB role."""
    normalized = _normalize_and_validate_code(meeting_code)
    if not x_room_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing room token."
        )
    try:
        claims = verify_room_token(x_room_token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
        ) from exc

    if claims.get("meeting_code") != normalized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token does not match this meeting.",
        )

    participant = db.get(Participant, claims.get("participant_id"))
    if participant is None or participant.is_removed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You were removed from this meeting.",
        )

    new_token = create_room_token(
        meeting_code=normalized,
        participant_id=participant.id,
        display_name=participant.display_name,
        role=participant.role,
    )
    return {"token": new_token, "role": participant.role}


@app.post("/meetings/{meeting_code}/participants/{participant_id}/mute", response_model=ParticipantOut)
async def toggle_participant_mute(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ParticipantOut:
    """Allow any active participant in the room to toggle mute on a participant."""
    meeting = _load_meeting_or_404(db, meeting_code)
    if meeting.status == "ended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot modify participants in an ended meeting.",
        )

    is_acting_host = False
    actor_id: int | None = None
    if x_room_token:
        try:
            claims = verify_room_token(x_room_token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
            ) from exc
        if claims.get("meeting_code") != meeting.meeting_code:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Token does not match this meeting.",
            )
        actor = db.get(Participant, claims.get("participant_id"))
        if actor is None or actor.is_removed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You were removed from this meeting.",
            )
        actor_id = actor.id
        acting_host = _acting_host_participant(meeting)
        is_acting_host = acting_host is not None and acting_host.id == actor.id

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )

    if actor_id is not None and actor_id != target.id:
        if not is_acting_host:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the host can mute or unmute other participants.",
            )
        if target.role == "host" and target.user_id == meeting.host_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Participants cannot mute the meeting host.",
            )

    target.is_muted = not target.is_muted
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.post("/meetings/{meeting_code}/mute-all")
async def mute_all_participants(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Host-only (or acting co-host): mute all other active participants."""
    meeting = _load_meeting_or_404(db, meeting_code)
    actor = _authorize_host_action(db, meeting, x_room_token, current_user)
    actor_id = actor.id if actor else None

    muted_count = 0
    for p in _active_participants(meeting):
        if p.id != actor_id and p.role != "host":
            p.is_muted = True
            muted_count += 1

    db.commit()
    await _broadcast_participants(db, meeting.meeting_code)
    return {"muted_count": muted_count}


@app.post("/meetings/{meeting_code}/participants/{participant_id}/remove")
async def remove_participant(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, str]:
    """Host-only (or acting co-host): remove a participant and block token reuse."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    target = db.get(Participant, participant_id)
    if target is None or target.meeting_id != meeting.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Participant not found in this meeting.",
        )
    if target.role == "host" and target.user_id == meeting.host_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot remove the meeting host.",
        )

    target.is_removed = True
    target.left_at = datetime.now(timezone.utc)
    db.commit()

    await manager.broadcast(
        meeting.meeting_code,
        {"type": "participant_removed", "participant_id": target.id},
    )
    await manager.close_participant(meeting.meeting_code, target.id)
    if manager.clear_participant_share(meeting.meeting_code, target.id):
        await manager.broadcast(
            meeting.meeting_code, manager.get_share_state(meeting.meeting_code)
        )
    await _broadcast_participants(db, meeting.meeting_code)
    return {"status": "removed"}


@app.post("/meetings/{meeting_code}/participants/{participant_id}/cohost", response_model=ParticipantOut)
async def assign_cohost(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ParticipantOut:
    """Main host only: assign one active participant as co-host."""
    meeting = _load_meeting_or_404(db, meeting_code)

    if x_room_token:
        try:
            claims = verify_room_token(x_room_token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
            ) from exc
        if (
            claims.get("meeting_code") != meeting.meeting_code
            or claims.get("role") != "host"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the main host can assign a co-host.",
            )
    elif meeting.host_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the main host can assign a co-host.",
        )

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )
    if target.role == "host":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Main host already has full host permissions.",
        )

    # Ensure only one co-host at a time
    for p in meeting.participants:
        if p.role == "cohost" and p.id != target.id:
            p.role = "participant"

    target.role = "cohost"
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.get("/meetings/{meeting_code}/messages", response_model=list[ChatMessageOut])
def list_chat_messages(
    meeting_code: str, db: Session = Depends(get_db)
) -> list[ChatMessageOut]:
    """Return chat messages for a meeting ordered chronologically."""
    meeting = _load_meeting_or_404(db, meeting_code)
    sorted_msgs = sorted(meeting.messages, key=lambda m: m.created_at)
    return [ChatMessageOut.model_validate(m) for m in sorted_msgs]


@app.post(
    "/meetings/{meeting_code}/messages",
    response_model=ChatMessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_chat_message(
    meeting_code: str,
    payload: ChatMessageCreate,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ChatMessageOut:
    """Send a chat message; host can always send, guests require chat_enabled and can_chat."""
    meeting = _load_meeting_or_404(db, meeting_code)
    if meeting.status == "ended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot send messages in an ended meeting.",
        )

    if not x_room_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing room token.",
        )

    try:
        claims = verify_room_token(x_room_token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
        ) from exc

    if claims.get("meeting_code") != meeting.meeting_code:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token does not match this meeting.",
        )

    actor = db.get(Participant, claims.get("participant_id"))
    if actor is None or actor.is_removed or actor.left_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are no longer active in this meeting.",
        )

    acting_host = _acting_host_participant(meeting)
    is_acting_host = (
        (claims.get("role") == "host" and actor.role == "host")
        or (
            claims.get("role") == "cohost"
            and actor.role == "cohost"
            and acting_host is not None
            and acting_host.id == actor.id
        )
    )

    if not is_acting_host:
        if not meeting.chat_enabled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Chat is currently disabled for everyone by the host.",
            )
        if not actor.can_chat:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your chat permission has been disabled by the host.",
            )

    msg = ChatMessage(
        meeting_id=meeting.id,
        participant_id=actor.id,
        sender_name=actor.display_name,
        sender_role=actor.role,
        content=payload.content,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    out = ChatMessageOut.model_validate(msg)
    await manager.broadcast(
        meeting.meeting_code,
        {"type": "chat_message", "message": out.model_dump(mode="json")},
    )
    return out


@app.post("/meetings/{meeting_code}/chat-toggle")
async def toggle_meeting_chat(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, bool]:
    """Host-only: toggle chat_enabled for everyone in the meeting."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    meeting.chat_enabled = not meeting.chat_enabled
    db.commit()

    await manager.broadcast(
        meeting.meeting_code,
        {"type": "chat_settings_update", "chat_enabled": meeting.chat_enabled},
    )
    return {"chat_enabled": meeting.chat_enabled}


@app.post(
    "/meetings/{meeting_code}/participants/{participant_id}/chat",
    response_model=ParticipantOut,
)
async def toggle_participant_chat(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ParticipantOut:
    """Host-only: enable or disable chat for a specific participant."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )
    if target.role == "host" and target.user_id == meeting.host_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot disable chat for the meeting host.",
        )

    target.can_chat = not target.can_chat
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.post(
    "/meetings/{meeting_code}/participants/{participant_id}/video",
    response_model=ParticipantOut,
)
async def toggle_participant_video(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ParticipantOut:
    """Toggle camera on/off for a participant; enforces host-level can_video block."""
    meeting = _load_meeting_or_404(db, meeting_code)
    if meeting.status == "ended":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot modify camera in an ended meeting.",
        )

    is_acting_host = False
    if x_room_token:
        try:
            claims = verify_room_token(x_room_token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)
            ) from exc
        if claims.get("meeting_code") != meeting.meeting_code:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Token does not match this meeting.",
            )
        actor = db.get(Participant, claims.get("participant_id"))
        if actor is None or actor.is_removed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You were removed from this meeting.",
            )
        acting_host = _acting_host_participant(meeting)
        is_acting_host = acting_host is not None and acting_host.id == actor.id

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )

    if not target.is_video_on and not target.can_video and not is_acting_host:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your camera has been blocked by the host.",
        )

    target.is_video_on = not target.is_video_on
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.post(
    "/meetings/{meeting_code}/participants/{participant_id}/video-off",
    response_model=ParticipantOut,
)
async def host_turn_camera_off(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ParticipantOut:
    """Host-only: turn off a participant's camera."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )

    target.is_video_on = False
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.post(
    "/meetings/{meeting_code}/participants/{participant_id}/video-permission",
    response_model=ParticipantOut,
)
async def toggle_participant_video_permission(
    meeting_code: str,
    participant_id: int,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ParticipantOut:
    """Host-only: block or allow a participant from turning on their camera."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    target = db.get(Participant, participant_id)
    if (
        target is None
        or target.meeting_id != meeting.id
        or target.is_removed
        or target.left_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active participant not found in this meeting.",
        )
    if target.role == "host" and target.user_id == meeting.host_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot block camera for the meeting host.",
        )

    target.can_video = not target.can_video
    if not target.can_video:
        target.is_video_on = False
    db.commit()
    db.refresh(target)
    await _broadcast_participants(db, meeting.meeting_code)
    return ParticipantOut.model_validate(target)


@app.post("/meetings/{meeting_code}/end", response_model=MeetingOut)
async def end_meeting_for_all(
    meeting_code: str,
    x_room_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MeetingOut:
    """Allow host (or acting co-host when host is absent) to end a live meeting."""
    meeting = _load_meeting_or_404(db, meeting_code)
    _authorize_host_action(db, meeting, x_room_token, current_user)

    if meeting.status != "live":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only a live meeting can be ended.",
        )

    now = datetime.now(timezone.utc)
    meeting.status = "ended"
    meeting.ended_at = now
    for participant in meeting.participants:
        if participant.left_at is None:
            participant.left_at = now
    db.commit()

    manager.clear_room_share(meeting.meeting_code)
    manager.clear_room_whiteboard(meeting.meeting_code)
    await manager.broadcast(meeting.meeting_code, {"type": "meeting_ended"})
    refreshed = _load_meeting_or_404(db, meeting.meeting_code)
    return _to_meeting_out(refreshed)


@app.get("/meetings/{meeting_code}", response_model=MeetingDetailOut)
def get_meeting_details(
    meeting_code: str, db: Session = Depends(get_db)
) -> MeetingDetailOut:
    """Return full meeting details by 11-digit meeting_code (spaces/hyphens allowed)."""
    meeting = _load_meeting_or_404(db, meeting_code)
    return _to_meeting_detail_out(meeting)


def _is_ws_host_or_acting_cohost(
    meeting_code: str, participant_id: int, token_role: str | None
) -> bool:
    """Verify host or acting-cohost authority using token role and current room state."""
    if token_role == "host":
        return True
    if token_role != "cohost":
        return False
    db = SessionLocal()
    try:
        stmt = (
            select(Meeting)
            .options(joinedload(Meeting.participants))
            .where(Meeting.meeting_code == meeting_code)
        )
        meeting = db.scalars(stmt).unique().first()
        if meeting is None:
            return False
        acting = _acting_host_participant(meeting)
        return acting is not None and acting.id == participant_id
    finally:
        db.close()


async def _handle_share_ws_message(
    meeting_code: str,
    websocket: WebSocket,
    participant_id: int,
    token_role: str | None,
    data: dict,
) -> None:
    """Process screen-share control messages with token-derived identity and role."""
    msg_type = data.get("type")
    is_host = _is_ws_host_or_acting_cohost(
        meeting_code, participant_id, token_role
    )
    state = manager.share_states.setdefault(
        meeting_code,
        {"sharer_id": None, "allowed_ids": set(), "pending_ids": set()},
    )

    if msg_type == "share_request":
        if is_host or participant_id in state["allowed_ids"]:
            return
        state["pending_ids"].add(participant_id)
        await manager.broadcast(
            meeting_code, manager.get_share_state(meeting_code)
        )
        return

    if msg_type in ("share_approve", "share_deny", "share_revoke"):
        if not is_host:
            await websocket.send_json(
                {
                    "type": "share_error",
                    "detail": "Host permission required for screen share controls.",
                }
            )
            return
        raw_target = data.get("target_id")
        if raw_target is None:
            return
        try:
            target_id = int(raw_target)
        except (TypeError, ValueError):
            return

        state["pending_ids"].discard(target_id)
        if msg_type == "share_approve":
            state["allowed_ids"].add(target_id)
        else:
            state["allowed_ids"].discard(target_id)
            if msg_type == "share_revoke" and state["sharer_id"] == target_id:
                state["sharer_id"] = None
        await manager.broadcast(
            meeting_code, manager.get_share_state(meeting_code)
        )
        return

    if msg_type == "share_start":
        if not is_host and participant_id not in state["allowed_ids"]:
            await websocket.send_json(
                {
                    "type": "share_error",
                    "detail": "Screen sharing permission required.",
                }
            )
            return
        current_sharer = state["sharer_id"]
        if current_sharer is not None and current_sharer != participant_id:
            if not is_host:
                await websocket.send_json(
                    {
                        "type": "share_error",
                        "detail": "Another participant is already sharing.",
                    }
                )
                return
        state["pending_ids"].discard(participant_id)
        state["sharer_id"] = participant_id
        await manager.broadcast(
            meeting_code, manager.get_share_state(meeting_code)
        )
        return

    if msg_type == "share_stop":
        if state["sharer_id"] != participant_id and not is_host:
            await websocket.send_json(
                {
                    "type": "share_error",
                    "detail": "Only the sharer or host can stop screen sharing.",
                }
            )
            return
        state["sharer_id"] = None
        await manager.broadcast(
            meeting_code, manager.get_share_state(meeting_code)
        )


MAX_WHITEBOARD_STROKES = 500
MAX_POINTS_PER_STROKE = 2000
MAX_STROKE_BATCH = 20


def _sanitize_stroke(raw: object) -> dict | None:
    if not isinstance(raw, dict):
        return None
    stroke_id = raw.get("id")
    if not isinstance(stroke_id, str) or not stroke_id or len(stroke_id) > 64:
        return None
    tool = raw.get("tool")
    if tool not in ("pen", "eraser"):
        return None
    color = raw.get("color")
    if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = "#ffffff"
    try:
        width = float(raw.get("width", 4))
    except (TypeError, ValueError):
        width = 4.0
    width = max(1.0, min(32.0, width))

    raw_points = raw.get("points")
    if not isinstance(raw_points, list) or not raw_points:
        return None
    points: list[list[float]] = []
    for pt in raw_points[:MAX_POINTS_PER_STROKE]:
        if not isinstance(pt, (list, tuple)) or len(pt) != 2:
            continue
        try:
            x = max(0.0, min(1.0, float(pt[0])))
            y = max(0.0, min(1.0, float(pt[1])))
        except (TypeError, ValueError):
            continue
        points.append([round(x, 5), round(y, 5)])
    if not points:
        return None

    return {
        "id": stroke_id,
        "tool": tool,
        "color": color,
        "width": width,
        "points": points,
    }


async def _handle_whiteboard_ws_message(
    meeting_code: str,
    websocket: WebSocket,
    participant_id: int,
    token_role: str | None,
    data: dict,
) -> None:
    """Process whiteboard messages; only host/acting co-host can mutate."""
    if not _is_ws_host_or_acting_cohost(meeting_code, participant_id, token_role):
        await websocket.send_json(
            {
                "type": "whiteboard_error",
                "detail": "Only the host can use the whiteboard.",
            }
        )
        return

    msg_type = data.get("type")
    state = manager.whiteboard_states.setdefault(
        meeting_code, {"open": False, "strokes": []}
    )

    if msg_type in ("wb_open", "wb_close"):
        state["open"] = msg_type == "wb_open"
        await manager.broadcast(
            meeting_code, {"type": "wb_visibility", "open": state["open"]}
        )
        return

    if msg_type == "wb_strokes":
        raw_strokes = data.get("strokes")
        if not isinstance(raw_strokes, list):
            return
        sanitized_batch: list[dict] = []
        strokes_list: list[dict] = state["strokes"]
        by_id = {s["id"]: s for s in strokes_list}

        for item in raw_strokes[:MAX_STROKE_BATCH]:
            clean = _sanitize_stroke(item)
            if not clean:
                continue
            existing = by_id.get(clean["id"])
            if existing is not None:
                remaining = MAX_POINTS_PER_STROKE - len(existing["points"])
                if remaining > 0:
                    existing["points"].extend(clean["points"][:remaining])
            else:
                strokes_list.append(clean)
                by_id[clean["id"]] = clean
            sanitized_batch.append(clean)

        if len(strokes_list) > MAX_WHITEBOARD_STROKES:
            state["strokes"] = strokes_list[-MAX_WHITEBOARD_STROKES:]

        if sanitized_batch:
            await manager.broadcast(
                meeting_code, {"type": "wb_strokes", "strokes": sanitized_batch}
            )
        return

    if msg_type == "wb_undo":
        if state["strokes"]:
            state["strokes"].pop()
            await manager.broadcast(
                meeting_code, manager.get_whiteboard_state(meeting_code)
            )
        return

    if msg_type == "wb_clear":
        state["strokes"] = []
        await manager.broadcast(
            meeting_code, manager.get_whiteboard_state(meeting_code)
        )


@app.websocket("/ws/meetings/{meeting_code}")
async def meeting_websocket(
    websocket: WebSocket,
    meeting_code: str,
    token: str = Query(...),
) -> None:
    """Stream live participant join/leave updates for a meeting room."""
    origin = websocket.headers.get("origin")
    if origin and origin.rstrip("/") not in ALLOWED_ORIGINS:
        await websocket.close(code=4003)
        return

    try:
        normalized = _normalize_and_validate_code(meeting_code)
        claims = verify_room_token(token)
    except (HTTPException, ValueError):
        await websocket.close(code=4001)
        return

    if claims.get("meeting_code") != normalized:
        await websocket.close(code=4003)
        return

    participant_id = int(claims["participant_id"])
    token_role = claims.get("role")

    db = SessionLocal()
    try:
        participant = db.get(Participant, participant_id)
        if participant is None or participant.is_removed:
            await websocket.close(code=4003)
            return
        if participant.left_at is not None:
            participant.left_at = None
            db.commit()
    finally:
        db.close()

    ice_servers = await get_ice_servers()
    await manager.connect(
        normalized,
        websocket,
        participant_id,
        hello={"type": "ice_servers", "ice_servers": ice_servers},
    )
    await manager.broadcast(
        normalized,
        {"type": "peer_reset", "participant_id": participant_id},
    )
    db = SessionLocal()
    try:
        await _broadcast_participants(db, normalized)
    finally:
        db.close()
    await websocket.send_json(manager.get_share_state(normalized))
    await websocket.send_json(manager.get_whiteboard_state(normalized))

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except ValueError:
                continue
            msg_type = data.get("type")
            if msg_type == "rtc_signal" and data.get("target_id") is not None:
                await manager.send_to_participant(
                    normalized,
                    int(data["target_id"]),
                    {
                        "type": "rtc_signal",
                        "from_id": participant_id,
                        "signal": data.get("signal"),
                    },
                )
            elif msg_type in (
                "share_request",
                "share_approve",
                "share_deny",
                "share_revoke",
                "share_start",
                "share_stop",
            ):
                await _handle_share_ws_message(
                    normalized, websocket, participant_id, token_role, data
                )
            elif msg_type in (
                "wb_open",
                "wb_close",
                "wb_strokes",
                "wb_undo",
                "wb_clear",
            ):
                await _handle_whiteboard_ws_message(
                    normalized, websocket, participant_id, token_role, data
                )
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(normalized, websocket)
        if not manager.has_active_connection(normalized, participant_id):
            if manager.clear_participant_share(normalized, participant_id):
                await manager.broadcast(
                    normalized, manager.get_share_state(normalized)
                )
            db = SessionLocal()
            try:
                participant = db.get(Participant, participant_id)
                if participant and participant.left_at is None:
                    participant.left_at = datetime.now(timezone.utc)
                    db.commit()
                await _broadcast_participants(db, normalized)
            finally:
                db.close()
