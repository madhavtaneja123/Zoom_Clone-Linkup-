"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckIcon, CloseIcon, CopyIcon } from "@/components/Icons";
import { createScheduledMeeting, type Meeting } from "@/lib/api";
import { buildInviteLink, formatDateTime, formatMeetingCode } from "@/lib/format";

interface ScheduleModalProps {
  open: boolean;
  onClose: () => void;
  onScheduled: () => void;
}

function getDefaultDateTime(): { date: string; time: string } {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}

export function ScheduleModal({
  open,
  onClose,
  onScheduled,
}: ScheduleModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Meeting | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const next = getDefaultDateTime();
      setDate((prev) => prev || next.date);
      setTime((prev) => prev || next.time);
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  const resetAndClose = () => {
    setTitle("");
    setDescription("");
    const next = getDefaultDateTime();
    setDate(next.date);
    setTime(next.time);
    setDuration(30);
    setError(null);
    setCreated(null);
    setCopied(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Please enter a meeting title.");
      return;
    }

    if (!date || !time) {
      setError("Please choose both a date and time.");
      return;
    }

    const localDate = new Date(`${date}T${time}`);
    if (Number.isNaN(localDate.getTime()) || localDate.getTime() <= Date.now()) {
      setError("Scheduled time must be in the future.");
      return;
    }

    setSubmitting(true);
    try {
      const meeting = await createScheduledMeeting({
        title: trimmedTitle,
        description: description.trim() || undefined,
        scheduled_start: localDate.toISOString(),
        duration_minutes: duration,
      });
      setCreated(meeting);
      onScheduled();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to schedule meeting."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(buildInviteLink(created.meeting_code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-border-default bg-surface-card p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-border-default pb-3.5">
          <h2
            id="schedule-modal-title"
            className="text-lg font-bold text-text-primary"
          >
            {created ? "Meeting Scheduled" : "Schedule a Meeting"}
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-text-secondary hover:bg-surface-page hover:text-text-primary"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        {created ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm font-semibold text-emerald-900">
                {created.title}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                {formatDateTime(created.scheduled_start)} ·{" "}
                {created.duration_minutes} min
              </p>
              <p className="mt-1 font-mono text-xs text-emerald-900">
                ID: {formatMeetingCode(created.meeting_code)}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-secondary">
                Invite Link
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={buildInviteLink(created.meeting_code)}
                  className="min-w-0 flex-1 rounded-lg border border-border-default bg-surface-page px-3 py-2 font-mono text-xs text-text-primary"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-blue px-3 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
                >
                  {copied ? (
                    <>
                      <CheckIcon className="h-3.5 w-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <CopyIcon className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Link
                href="/meetings"
                onClick={resetAndClose}
                className="rounded-xl border border-border-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
              >
                View Upcoming
              </Link>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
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
                htmlFor="schedule-title"
                className="block text-xs font-semibold text-text-primary"
              >
                Meeting Title *
              </label>
              <input
                id="schedule-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Weekly Design Review"
                className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="schedule-description"
                className="block text-xs font-semibold text-text-primary"
              >
                Description
              </label>
              <textarea
                id="schedule-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional agenda or notes"
                className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="schedule-date"
                  className="block text-xs font-semibold text-text-primary"
                >
                  Date *
                </label>
                <input
                  id="schedule-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="schedule-time"
                  className="block text-xs font-semibold text-text-primary"
                >
                  Time *
                </label>
                <input
                  id="schedule-time"
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="schedule-duration"
                className="block text-xs font-semibold text-text-primary"
              >
                Duration
              </label>
              <select
                id="schedule-duration"
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
                <option value={90}>90 minutes</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-xl border border-border-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover disabled:opacity-60"
              >
                {submitting ? "Scheduling..." : "Schedule Meeting"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
