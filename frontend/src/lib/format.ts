/** Format an 11-digit meeting code as "XXX XXXX XXXX". */
export function formatMeetingCode(code: string): string {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 11) return code;
  return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7, 11)}`;
}

/** Extract an 11-digit meeting code from a raw ID or /join/{code} invite link. */
export function extractMeetingCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const joinMatch = trimmed.match(/\/join\/([\d\s-]{11,})/);
  const candidate = joinMatch ? joinMatch[1] : trimmed;
  const digits = candidate.replace(/[\s-]+/g, "");
  return /^\d{11}$/.test(digits) ? digits : null;
}

export interface StoredRoomSession {
  token: string;
  participantId: number;
  displayName: string;
  role: string;
  removed?: boolean;
}

export function getRoomSession(code: string): StoredRoomSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`linkup_room_${code}`);
    return raw ? (JSON.parse(raw) as StoredRoomSession) : null;
  } catch {
    return null;
  }
}

export function saveRoomSession(code: string, session: StoredRoomSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `linkup_room_${code}`,
      JSON.stringify(session)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearRoomSession(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(`linkup_room_${code}`);
  } catch {
    // Ignore storage errors
  }
}

export function markRoomSessionRemoved(code: string): void {
  const existing = getRoomSession(code);
  if (!existing) return;
  saveRoomSession(code, { ...existing, removed: true });
}

/** Build a shareable invite link using the deployed frontend URL. */
export function buildInviteLink(code: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "");
  const origin =
    configured ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000");
  return `${origin}/join/${code}`;
}

/** Format an ISO timestamp into a short readable date + time string. */
export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Format an ISO timestamp into a time-only string (e.g. "2:30 PM"). */
export function formatTimeOnly(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Derive 1-2 uppercase initials from a full name. */
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
