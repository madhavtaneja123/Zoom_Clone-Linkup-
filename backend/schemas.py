from datetime import datetime, timezone
from pydantic import BaseModel, ConfigDict, Field, field_validator


class InstantMeetingCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    duration_minutes: int = Field(default=60, ge=5, le=480)
    mic_on: bool = True
    video_on: bool = True


class JoinMeetingRequest(BaseModel):
    display_name: str = Field(..., max_length=120)
    mic_on: bool = True
    video_on: bool = True

    @field_validator("display_name")
    @classmethod
    def display_name_must_not_be_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Display name is required.")
        return cleaned


class ScheduledMeetingCreate(BaseModel):
    title: str = Field(..., max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    scheduled_start: datetime
    duration_minutes: int = Field(default=30, ge=5, le=480)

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

    id: int
    name: str
    email: str
    avatar_url: str | None = None
    created_at: datetime


class ParticipantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: int
    user_id: int | None = None
    display_name: str
    role: str
    is_muted: bool
    is_video_on: bool = True
    can_video: bool = True
    is_mock: bool
    is_removed: bool = False
    can_chat: bool = True
    joined_at: datetime
    left_at: datetime | None = None


class MeetingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_code: str
    host_id: int
    title: str
    description: str | None = None
    type: str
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
    content: str = Field(..., max_length=1000)

    @field_validator("content")
    @classmethod
    def content_must_not_be_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be empty.")
        return cleaned


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: int
    participant_id: int | None = None
    sender_name: str
    sender_role: str
    content: str
    created_at: datetime


class MeetingDetailOut(MeetingOut):
    participants: list[ParticipantOut] = []
    messages: list[ChatMessageOut] = []
    host_token: str | None = None


class RoomSessionOut(BaseModel):
    meeting: MeetingDetailOut
    participant: ParticipantOut
    token: str
