export interface User {
  id: number;
  name: string;
  email: string;
  avatar_url: string | null;
  created_at: string;
}

export interface Participant {
  id: number;
  meeting_id: number;
  user_id: number | null;
  display_name: string;
  role: "host" | "cohost" | "participant" | string;
  is_muted: boolean;
  is_video_on?: boolean;
  can_video?: boolean;
  is_mock: boolean;
  is_removed?: boolean;
  can_chat?: boolean;
  joined_at: string;
  left_at: string | null;
}

export interface Meeting {
  id: number;
  meeting_code: string;
  host_id: number;
  title: string;
  description: string | null;
  type: "instant" | "scheduled" | string;
  status: "scheduled" | "live" | "ended" | string;
  scheduled_start: string | null;
  duration_minutes: number;
  started_at: string | null;
  ended_at: string | null;
  chat_enabled?: boolean;
  created_at: string;
  host: User;
  participant_count: number;
}

export interface ChatMessage {
  id: number;
  meeting_id: number;
  participant_id: number | null;
  sender_name: string;
  sender_role: string;
  content: string;
  created_at: string;
}

export interface MeetingDetail extends Meeting {
  participants: Participant[];
  messages?: ChatMessage[];
  host_token?: string | null;
}

export interface RoomSession {
  meeting: MeetingDetail;
  participant: Participant;
  token: string;
}

export interface InstantMeetingPayload {
  title?: string;
  description?: string;
  mic_on?: boolean;
  video_on?: boolean;
}

export interface ScheduleMeetingPayload {
  title: string;
  description?: string;
  scheduled_start: string;
  duration_minutes: number;
}

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export function getMeetingWsUrl(code: string, token: string): string {
  const wsBase = API_BASE_URL.replace(/^https:/, "wss:").replace(
    /^http:/,
    "ws:"
  );
  return `${wsBase}/ws/meetings/${encodeURIComponent(code)}?token=${encodeURIComponent(token)}`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as {
        detail?: string | Array<{ msg?: string }>;
      };
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail) && body.detail[0]?.msg) {
        detail = body.detail[0].msg;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON responses
    }
    throw new Error(detail);
  }

  return response.json() as Promise<T>;
}

export function getCurrentUser(): Promise<User> {
  return fetchJson<User>("/me");
}

export function getLiveMeetings(): Promise<Meeting[]> {
  return fetchJson<Meeting[]>("/meetings/live");
}

export function getUpcomingMeetings(): Promise<Meeting[]> {
  return fetchJson<Meeting[]>("/meetings/upcoming");
}

export function getRecentMeetings(): Promise<Meeting[]> {
  return fetchJson<Meeting[]>("/meetings/recent");
}

export function getMeetingDetails(code: string): Promise<MeetingDetail> {
  return fetchJson<MeetingDetail>(`/meetings/${encodeURIComponent(code)}`);
}

export function createInstantMeeting(
  payload?: InstantMeetingPayload
): Promise<MeetingDetail> {
  return fetchJson<MeetingDetail>("/meetings/instant", {
    method: "POST",
    body: JSON.stringify(payload ?? {}),
  });
}

export function endMeetingForAll(code: string, token?: string): Promise<Meeting> {
  return fetchJson<Meeting>(`/meetings/${encodeURIComponent(code)}/end`, {
    method: "POST",
    headers: token ? { "X-Room-Token": token } : undefined,
  });
}

export function joinMeetingAsGuest(
  code: string,
  displayName: string,
  micOn: boolean,
  videoOn: boolean,
  existingToken?: string
): Promise<RoomSession> {
  return fetchJson<RoomSession>(`/meetings/${encodeURIComponent(code)}/join`, {
    method: "POST",
    headers: existingToken ? { "X-Room-Token": existingToken } : undefined,
    body: JSON.stringify({
      display_name: displayName,
      mic_on: micOn,
      video_on: videoOn,
    }),
  });
}

export function issueHostToken(code: string): Promise<RoomSession> {
  return fetchJson<RoomSession>(
    `/meetings/${encodeURIComponent(code)}/host-token`,
    { method: "POST" }
  );
}

export function leaveMeeting(code: string, token: string): Promise<{ status: string }> {
  return fetchJson<{ status: string }>(
    `/meetings/${encodeURIComponent(code)}/leave`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function refreshRoomToken(
  code: string,
  token: string
): Promise<{ token: string; role: string }> {
  return fetchJson<{ token: string; role: string }>(
    `/meetings/${encodeURIComponent(code)}/refresh-token`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function toggleParticipantMute(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/mute`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function muteAllParticipants(
  code: string,
  token: string
): Promise<{ muted_count: number }> {
  return fetchJson<{ muted_count: number }>(
    `/meetings/${encodeURIComponent(code)}/mute-all`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function removeParticipant(
  code: string,
  participantId: number,
  token: string
): Promise<{ status: string }> {
  return fetchJson<{ status: string }>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/remove`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function assignCohost(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/cohost`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function sendChatMessage(
  code: string,
  content: string,
  token: string
): Promise<ChatMessage> {
  return fetchJson<ChatMessage>(
    `/meetings/${encodeURIComponent(code)}/messages`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
      body: JSON.stringify({ content }),
    }
  );
}

export function toggleMeetingChat(
  code: string,
  token: string
): Promise<{ chat_enabled: boolean }> {
  return fetchJson<{ chat_enabled: boolean }>(
    `/meetings/${encodeURIComponent(code)}/chat-toggle`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function toggleParticipantChat(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/chat`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function toggleParticipantVideo(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/video`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function hostTurnCameraOff(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/video-off`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function toggleParticipantVideoPermission(
  code: string,
  participantId: number,
  token: string
): Promise<Participant> {
  return fetchJson<Participant>(
    `/meetings/${encodeURIComponent(code)}/participants/${participantId}/video-permission`,
    {
      method: "POST",
      headers: { "X-Room-Token": token },
    }
  );
}

export function createScheduledMeeting(
  payload: ScheduleMeetingPayload
): Promise<Meeting> {
  return fetchJson<Meeting>("/meetings/schedule", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
