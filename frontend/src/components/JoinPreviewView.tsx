"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import {
  getMeetingDetails,
  joinMeetingAsGuest,
  type MeetingDetail,
} from "@/lib/api";
import {
  extractMeetingCode,
  formatDateTime,
  formatMeetingCode,
  getRoomSession,
  saveRoomSession,
} from "@/lib/format";

interface JoinPreviewViewProps {
  code: string;
}

export function JoinPreviewView({ code }: JoinPreviewViewProps) {
  const router = useRouter();
  const normalizedCode = extractMeetingCode(code);

  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [loading, setLoading] = useState(Boolean(normalizedCode));
  const [loadError, setLoadError] = useState<string | null>(
    normalizedCode ? null : "Invalid Meeting ID. Please check the 11-digit code or invite link."
  );

  const [displayName, setDisplayName] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    if (!normalizedCode) return;

    const existing = getRoomSession(normalizedCode);
    if (existing) {
      const t = setTimeout(() => {
        if (existing.displayName) setDisplayName(existing.displayName);
        if (existing.removed) {
          setJoinError(
            "You were removed from this meeting and cannot reconnect with this token."
          );
        }
      }, 0);
      return () => clearTimeout(t);
    }
  }, [normalizedCode]);

  useEffect(() => {
    if (!normalizedCode) return;

    let active = true;
    getMeetingDetails(normalizedCode)
      .then((data) => {
        if (!active) return;
        setMeeting(data);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Meeting could not be found."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [normalizedCode]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meeting) return;

    const trimmed = displayName.trim();
    if (!trimmed) {
      setJoinError("Please enter your display name before joining.");
      return;
    }

    setJoinError(null);
    setJoining(true);
    try {
      const existing = getRoomSession(meeting.meeting_code);
      const session = await joinMeetingAsGuest(
        meeting.meeting_code,
        trimmed,
        micOn,
        existing?.token
      );
      saveRoomSession(meeting.meeting_code, {
        token: session.token,
        participantId: session.participant.id,
        displayName: session.participant.display_name,
        role: session.participant.role,
      });
      router.push(
        `/meeting/${meeting.meeting_code}?mic=${micOn ? "1" : "0"}&video=${videoOn ? "1" : "0"}`
      );
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : "Unable to join this meeting."
      );
      setJoining(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:px-6">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 shadow-xs sm:p-8">
        {loading ? (
          <div>
            <ServerWakeupBanner loading={loading} />
            <p className="text-sm text-text-secondary">
              Validating meeting {formatMeetingCode(code)}...
            </p>
          </div>
        ) : loadError || !meeting ? (
          <div>
            <h1 className="text-xl font-bold text-text-primary">
              Unable to Join Meeting
            </h1>
            <p className="mt-2 text-sm text-red-700">
              {loadError ?? "No meeting matches this ID."}
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
            >
              Back to Home
            </Link>
          </div>
        ) : meeting.status === "ended" ? (
          <div>
            <span className="inline-flex rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-red-700">
              Ended
            </span>
            <h1 className="mt-2 text-xl font-bold text-text-primary">
              {meeting.title}
            </h1>
            <p className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              This meeting has already ended and can no longer be joined.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
            >
              Back to Home
            </Link>
          </div>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <span className="inline-flex rounded-full bg-brand-blue/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-brand-blue">
                {meeting.status}
              </span>
              <h1 className="mt-2 text-xl font-bold text-text-primary">
                {meeting.title}
              </h1>
              <p className="mt-1 text-sm text-text-secondary">
                Host:{" "}
                <span className="font-medium text-text-primary">
                  {meeting.host.name}
                </span>
              </p>
              <p className="mt-1 font-mono text-xs text-text-secondary">
                ID: {formatMeetingCode(meeting.meeting_code)}
              </p>
              {meeting.scheduled_start && (
                <p className="mt-1 text-xs text-text-secondary">
                  Scheduled: {formatDateTime(meeting.scheduled_start)} ·{" "}
                  {meeting.duration_minutes} min
                </p>
              )}
            </div>

            {joinError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                {joinError}
              </p>
            )}

            <div>
              <label
                htmlFor="guest-display-name"
                className="block text-xs font-semibold text-text-primary"
              >
                Display Name *
              </label>
              <input
                id="guest-display-name"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setJoinError(null);
                }}
                placeholder="Enter your name (e.g. Priya Sharma)"
                className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2.5 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMicOn((m) => !m)}
                aria-pressed={micOn}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  micOn
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-border-default bg-surface-page text-text-secondary"
                }`}
              >
                Mic: {micOn ? "On" : "Off"}
              </button>
              <button
                type="button"
                onClick={() => setVideoOn((v) => !v)}
                aria-pressed={videoOn}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  videoOn
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-border-default bg-surface-page text-text-secondary"
                }`}
              >
                Video: {videoOn ? "On" : "Off"}
              </button>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={joining}
                className="inline-flex rounded-xl bg-brand-blue px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-hover disabled:opacity-60"
              >
                {joining ? "Joining..." : "Join Meeting"}
              </button>
              <Link
                href="/"
                className="rounded-xl border border-border-default px-4 py-2.5 text-sm font-medium text-text-primary hover:bg-surface-page"
              >
                Cancel
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
