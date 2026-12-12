"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CloseIcon } from "@/components/Icons";
import { extractMeetingCode } from "@/lib/format";

interface JoinModalProps {
  open: boolean;
  onClose: () => void;
}

export function JoinModal({ open, onClose }: JoinModalProps) {
  const router = useRouter();
  const [meetingInput, setMeetingInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extractMeetingCode(meetingInput);
    if (!cleaned) {
      setError("Please enter a valid 11-digit Meeting ID or /join/ invite link.");
      return;
    }
    setError(null);
    onClose();
    router.push(`/join/${cleaned}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border-default bg-surface-card p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-border-default pb-3.5">
          <h2
            id="join-modal-title"
            className="text-lg font-bold text-text-primary"
          >
            Join a Meeting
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              {error}
            </p>
          )}

          <div>
            <label
              htmlFor="join-meeting-id"
              className="block text-xs font-semibold text-text-primary"
            >
              Meeting ID or Invite Link
            </label>
            <input
              id="join-meeting-id"
              type="text"
              value={meetingInput}
              onChange={(e) => {
                setMeetingInput(e.target.value);
                setError(null);
              }}
              placeholder="111 1111 1111 or http://.../join/..."
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 font-mono text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
            >
              Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
