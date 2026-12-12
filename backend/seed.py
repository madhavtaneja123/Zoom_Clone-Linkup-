from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.deps import DEMO_USER_EMAIL
from backend.models import Meeting, Participant, User


def _upsert_meeting(
    db: Session,
    *,
    meeting_code: str,
    host_id: int,
    title: str,
    description: str,
    meeting_type: str,
    status: str,
    scheduled_start: datetime | None,
    duration_minutes: int,
    started_at: datetime | None,
    ended_at: datetime | None,
) -> Meeting:
    """Create or refresh a seeded meeting by its unique 11-digit meeting_code."""
    meeting = db.scalar(select(Meeting).where(Meeting.meeting_code == meeting_code))
    if meeting is None:
        meeting = Meeting(
            meeting_code=meeting_code,
            host_id=host_id,
            title=title,
            description=description,
            type=meeting_type,
            status=status,
            scheduled_start=scheduled_start,
            duration_minutes=duration_minutes,
            started_at=started_at,
            ended_at=ended_at,
        )
        db.add(meeting)
        db.flush()
    else:
        meeting.host_id = host_id
        meeting.title = title
        meeting.description = description
        meeting.type = meeting_type
        meeting.status = status
        meeting.scheduled_start = scheduled_start
        meeting.duration_minutes = duration_minutes
        meeting.started_at = started_at
        meeting.ended_at = ended_at
    return meeting


def seed_mock_data(db: Session) -> None:
    """Idempotently seed demo user, live test meeting, upcoming, and recent meetings."""
    now = datetime.now(timezone.utc)

    # 1. Demo user
    demo_user = db.scalar(select(User).where(User.email == DEMO_USER_EMAIL))
    if demo_user is None:
        demo_user = User(
            name="Alex Rivera",
            email=DEMO_USER_EMAIL,
            password_hash=None,
            avatar_url=None,
        )
        db.add(demo_user)
        db.flush()

    # 2. Live test meeting (ID: 111 1111 1111) — reset on every restart
    live_meeting = _upsert_meeting(
        db,
        meeting_code="11111111111",
        host_id=demo_user.id,
        title="Product Design Sync (Test Room)",
        description="Live test meeting room with mock participants.",
        meeting_type="instant",
        status="live",
        scheduled_start=None,
        duration_minutes=60,
        started_at=now - timedelta(minutes=12),
        ended_at=None,
    )

    # Reset participants for the live test meeting to exactly 3 mock participants (1 muted)
    db.execute(delete(Participant).where(Participant.meeting_id == live_meeting.id))
    mock_participants = [
        Participant(
            meeting_id=live_meeting.id,
            user_id=None,
            display_name="Maya Lin",
            role="participant",
            is_muted=False,
            is_mock=True,
            joined_at=now - timedelta(minutes=10),
        ),
        Participant(
            meeting_id=live_meeting.id,
            user_id=None,
            display_name="Jordan Patel",
            role="participant",
            is_muted=True,
            is_mock=True,
            joined_at=now - timedelta(minutes=8),
        ),
        Participant(
            meeting_id=live_meeting.id,
            user_id=None,
            display_name="Samira Khan",
            role="participant",
            is_muted=False,
            is_mock=True,
            joined_at=now - timedelta(minutes=5),
        ),
    ]
    db.add_all(mock_participants)

    # 3. Three upcoming meetings (refresh dates relative to now)
    upcoming_specs = [
        (
            "20481930411",
            "Engineering Sprint Planning",
            "Q2 roadmap prioritization and backlog grooming.",
            now + timedelta(hours=2),
            45,
        ),
        (
            "31850294722",
            "Client Onboarding Walkthrough",
            "Live product demo and Q&A with Acme Corp.",
            now + timedelta(days=1, hours=3),
            60,
        ),
        (
            "49271038533",
            "Weekly Architecture Review",
            "Reviewing WebRTC signaling and latency metrics.",
            now + timedelta(days=2, hours=5),
            30,
        ),
    ]
    for code, title, desc, start_at, duration in upcoming_specs:
        _upsert_meeting(
            db,
            meeting_code=code,
            host_id=demo_user.id,
            title=title,
            description=desc,
            meeting_type="scheduled",
            status="scheduled",
            scheduled_start=start_at,
            duration_minutes=duration,
            started_at=None,
            ended_at=None,
        )

    # 4. Four ended (recent) meetings (refresh dates relative to now)
    recent_specs = [
        (
            "51029384744",
            "Morning Standup",
            "Daily team check-in and blockers.",
            "scheduled",
            now - timedelta(hours=3),
            15,
        ),
        (
            "62938475655",
            "UX Critique: Meeting Controls",
            "Feedback on toolbar layout and accessibility.",
            "scheduled",
            now - timedelta(days=1, hours=2),
            45,
        ),
        (
            "73849506166",
            "Quick 1:1 with Priya",
            "Career growth and sprint goals.",
            "instant",
            now - timedelta(days=2, hours=4),
            30,
        ),
        (
            "84750617277",
            "All-Hands Town Hall",
            "Monthly company updates and team highlights.",
            "scheduled",
            now - timedelta(days=4, hours=1),
            60,
        ),
    ]
    for code, title, desc, m_type, ended_at, duration in recent_specs:
        started_at = ended_at - timedelta(minutes=duration)
        _upsert_meeting(
            db,
            meeting_code=code,
            host_id=demo_user.id,
            title=title,
            description=desc,
            meeting_type=m_type,
            status="ended",
            scheduled_start=started_at if m_type == "scheduled" else None,
            duration_minutes=duration,
            started_at=started_at,
            ended_at=ended_at,
        )

    db.commit()
