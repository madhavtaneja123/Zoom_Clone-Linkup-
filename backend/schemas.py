from datetime import datetime, timezone
from pydantic import BaseModel, ConfigDict, Field, field_validator


class SignupRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name is required.")
        return cleaned

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or "." not in cleaned.split("@", 1)[-1]:
            raise ValueError("Please enter a valid email address.")
        return cleaned

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if len(value) < 6:
            raise ValueError("Password must be at least 6 characters long.")
        if not any(c.isupper() for c in value):
            raise ValueError("Password must include at least one uppercase letter.")
        if not any(c.islower() for c in value):
            raise ValueError("Password must include at least one lowercase letter.")
        if not any(c.isdigit() for c in value):
            raise ValueError("Password must include at least one number.")
        if not any(not c.isalnum() for c in value):
            raise ValueError("Password must include at least one special character.")
        return value


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return value.strip().lower()


class InstantMeetingCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    duration_minutes: int = Field(default=60, ge=1, le=480)
    mic_on: bool = True
    video_on: bool = True


class JoinMeetingRequest(BaseModel):
    mic_on: bool = True
    video_on: bool = True


class ScheduledMeetingCreate(BaseModel):
    title: str = Field(..., max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    scheduled_start: datetime
    duration_minutes: int = Field(default=30, ge=1, le=480)

    @field_validator("title")
    @classmethod
    def title_must_not_be_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Meeting title cannot be empty.")
        return cleaned

    @field_validator("scheduled_start")
    @classmethod
    def scheduled_start_must_be_in_future(cls, value: datetime) -> datetime:
        utc_dt = (
            value.replace(tzinfo=timezone.utc)
            if value.tzinfo is None
            else value.astimezone(timezone.utc)
        )
        if utc_dt <= datetime.now(timezone.utc):
            raise ValueError("Scheduled time must be in the future.")
        return utc_dt


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    email: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserOut


class ParticipantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: str
    user_id: str
    display_name: str
    role: str
    is_host: bool = False
    is_muted: bool
    is_video_on: bool = True
    can_video: bool = True
    is_removed: bool = False
    can_chat: bool = True
    joined_at: datetime
    left_at: datetime | None = None
    removed_at: datetime | None = None


class MeetingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    meeting_code: str
    host_id: str
    title: str
    description: str | None = None
    status: str
    scheduled_start: datetime | None = None
    duration_minutes: int
    started_at: datetime | None = None
    ended_at: datetime | None = None
    chat_enabled: bool = True
    created_at: datetime
    host: UserOut
    participant_count: int = 0


class ChatMessageCreate(BaseModel):
    body: str = Field(..., min_length=1, max_length=1000)

    @field_validator("body")
    @classmethod
    def body_must_not_be_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be empty.")
        return cleaned


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: str
    participant_id: int
    sender_name: str
    sender_role: str
    body: str
    created_at: datetime


class MeetingDetailOut(MeetingOut):
    participants: list[ParticipantOut] = []
    messages: list[ChatMessageOut] = []
    host_token: str | None = None


class RoomSessionOut(BaseModel):
    meeting: MeetingDetailOut
    participant: ParticipantOut
    token: str
