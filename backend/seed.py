import os
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.auth import hash_password
from backend.database import Base, SessionLocal, engine
from backend.models import ChatMessage, Meeting, Participant, User


def seed_sample_data(db: Session) -> bool:
    """Idempotently seed 3 users, meetings, participants, and chat on an empty database."""
    user_count = db.scalar(select(func.count(User.id))) or 0
    if user_count > 0:
        return False

    seed_password = os.environ.get("SEED_PASSWORD", "").strip()
    if not seed_password:
        raise RuntimeError("SEED_PASSWORD must be set when SEED_DATA=true.")

    pw_hash = hash_password(seed_password)
    now = datetime.now(timezone.utc)

    alice = User(name="Alice Rivera", email="alice@linkup.local", password_hash=pw_hash)
    bob = User(name="Bob Chen", email="bob@linkup.local", password_hash=pw_hash)
    clara = User(name="Clara Patel", email="clara@linkup.local", password_hash=pw_hash)
    db.add_all([alice, bob, clara])
    db.flush()

    live_meeting = Meeting(
        code="11111111111",
        host_id=alice.id,
        title="Product Design Sync",
        description="Weekly design review and Q2 roadmap.",
        status="live",
        duration_minutes=60,
        started_at=now - timedelta(minutes=15),
    )
    upcoming_meeting = Meeting(
        code="22222222222",
        host_id=bob.id,
        title="Backend Architecture Review",
        description="WebRTC TURN and SQLite WAL walkthrough.",
        status="scheduled",
        scheduled_start=now + timedelta(hours=3),
        duration_minutes=45,
    )
    ended_meeting = Meeting(
        code="33333333333",
        host_id=alice.id,
        title="Sprint Retrospective",
        description="Completed sprint recap.",
        status="ended",
        started_at=now - timedelta(days=1, hours=1),
        ended_at=now - timedelta(days=1),
        duration_minutes=60,
    )
    db.add_all([live_meeting, upcoming_meeting, ended_meeting])
    db.flush()

    p_alice = Participant(
        meeting_id=live_meeting.id,
        user_id=alice.id,
        role="participant",
        is_muted=False,
        is_video_on=True,
        joined_at=now - timedelta(minutes=15),
    )
    p_bob = Participant(
        meeting_id=live_meeting.id,
        user_id=bob.id,
        role="cohost",
        is_muted=False,
        is_video_on=True,
        joined_at=now - timedelta(minutes=12),
    )
    p_clara = Participant(
        meeting_id=live_meeting.id,
        user_id=clara.id,
        role="participant",
        is_muted=True,
        is_video_on=False,
        joined_at=now - timedelta(minutes=10),
    )
    db.add_all([p_alice, p_bob, p_clara])
    db.flush()

    db.add_all(
        [
            ChatMessage(
                meeting_id=live_meeting.id,
                participant_id=p_alice.id,
                body="Welcome everyone! Starting in 1 minute.",
                created_at=now - timedelta(minutes=14),
            ),
            ChatMessage(
                meeting_id=live_meeting.id,
                participant_id=p_bob.id,
                body="Sounds good, ready on my end.",
                created_at=now - timedelta(minutes=11),
            ),
        ]
    )
    db.commit()
    return True


if __name__ == "__main__":
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    try:
        seeded = seed_sample_data(session)
        print("Seeded sample data." if seeded else "Database not empty; skipped seed.")
    finally:
        session.close()
