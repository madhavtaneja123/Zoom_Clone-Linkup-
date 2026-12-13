"use client";

export interface AuthSession {
  access_token: string;
  expires_at: number;
  user: {
    id: string;
    email: string;
    name: string;
  };
}

const STORAGE_KEY = "linkup_auth_session";
export const AUTH_CHANGED_EVENT = "linkup-auth-changed";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000"
).replace(/\/+$/, "");

function notifyAuthChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  }
}

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("://")
  ) {
    return "/";
  }
  return trimmed;
}

export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    notifyAuthChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    Object.keys(window.sessionStorage).forEach((key) => {
      if (key.startsWith("linkup_room_")) {
        window.sessionStorage.removeItem(key);
      }
    });
    notifyAuthChanged();
  } catch {
    // Ignore storage errors
  }
}

interface BackendAuthResponse {
  access_token: string;
  expires_at: string;
  user: {
    id: string;
    email: string;
    name: string;
  };
}

function parseErrorDetail(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object") return fallback;
  const record = body as { detail?: unknown };
  if (typeof record.detail === "string") return record.detail;
  if (
    Array.isArray(record.detail) &&
    record.detail[0] &&
    typeof (record.detail[0] as { msg?: unknown }).msg === "string"
  ) {
    return (record.detail[0] as { msg: string }).msg;
  }
  return fallback;
}

function toAuthSession(data: BackendAuthResponse): AuthSession {
  const parsedExp = Date.parse(data.expires_at);
  return {
    access_token: data.access_token,
    expires_at: Number.isNaN(parsedExp)
      ? Date.now() + 7 * 24 * 60 * 60 * 1000
      : parsedExp,
    user: {
      id: data.user.id,
      email: data.user.email,
      name: data.user.name,
    },
  };
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<AuthSession> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
    });
  } catch {
    throw new Error(`Cannot reach backend at ${API_BASE_URL}. Make sure FastAPI is running.`);
  }
  const data = (await res.json().catch(() => null)) as BackendAuthResponse | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(parseErrorDetail(data, "Invalid email or password."));
  }
  const session = toAuthSession(data);
  saveAuthSession(session);
  return session;
}

export async function signUpWithPassword(
  name: string,
  email: string,
  password: string
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        email: email.trim(),
        password,
      }),
    });
  } catch {
    throw new Error(`Cannot reach backend at ${API_BASE_URL}. Make sure FastAPI is running.`);
  }
  const data = (await res.json().catch(() => null)) as BackendAuthResponse | null;
  if (!res.ok || !data?.user) {
    throw new Error(parseErrorDetail(data, "Unable to create account."));
  }
}

export async function getValidAccessToken(): Promise<string | null> {
  const session = getAuthSession();
  if (!session) return null;
  if (Date.now() >= session.expires_at - 10_000) {
    clearAuthSession();
    return null;
  }
  return session.access_token;
}

export async function signOut(): Promise<void> {
  const session = getAuthSession();
  clearAuthSession();
  if (!session) return;
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
  } catch {
    // Best-effort server revocation
  }
}
