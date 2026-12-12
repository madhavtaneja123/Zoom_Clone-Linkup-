"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CloseIcon, VideoCameraIcon } from "@/components/Icons";
import { createInstantMeeting } from "@/lib/api";
import { saveRoomSession } from "@/lib/format";

interface NewMeetingModalProps {
  open: boolean;
  onClose: () => void;
}

export function NewMeetingModal({ open, onClose }: NewMeetingModalProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await createInstantMeeting({
        title: title.trim() || undefined,
        description: purpose.trim() || undefined,
        mic_on: micOn,
        video_on: videoOn,
      });
      if (created.host_token && created.participants[0]) {
        saveRoomSession(created.meeting_code, {
          token: created.host_token,
          participantId: created.participants[0].id,
          displayName: created.participants[0].display_name,
          role: "host",
        });
      }
      onClose();
      router.push(
        `/meeting/${created.meeting_code}?mic=${micOn ? "1" : "0"}&video=${videoOn ? "1" : "0"}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start instant meeting."
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-meeting-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-border-default bg-surface-card p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-border-default pb-3.5">
          <h2
            id="new-meeting-modal-title"
            className="text-lg font-bold text-text-primary"
          >
            Start a New Meeting
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-text-secondary hover:bg-surface-page hover:text-text-primary"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleStart} className="mt-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="instant-title"
              className="block text-xs font-semibold text-text-primary"
            >
              Meeting Title
            </label>
            <input
              id="instant-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Quick Design Sync (optional)"
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="instant-purpose"
              className="block text-xs font-semibold text-text-primary"
            >
              Meeting Purpose
            </label>
            <textarea
              id="instant-purpose"
              rows={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="What is this meeting about? (e.g. Sprint blocker review)"
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
          </div>

          {/* Pre-join Mic & Camera Toggles */}
          <div className="rounded-xl border border-border-default bg-surface-page p-3.5">
            <p className="text-xs font-semibold text-text-primary">
              Audio &amp; Video Preferences
            </p>
            <p className="mt-0.5 text-[11px] text-text-secondary">
              Your browser will request mic/camera permission on laptop, phone,
              or tablet.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMicOn((m) => !m)}
                aria-pressed={micOn}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  micOn
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-border-default bg-surface-card text-text-secondary"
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
                    : "border-border-default bg-surface-card text-text-secondary"
                }`}
              >
                Video: {videoOn ? "On" : "Off"}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-orange px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-orange-hover disabled:opacity-60"
            >
              <VideoCameraIcon className="h-3.5 w-3.5" />
              {submitting ? "Starting..." : "Start Meeting"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
