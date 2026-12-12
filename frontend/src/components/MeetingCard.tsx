"use client";

import { useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  UsersIcon,
} from "@/components/Icons";
import type { Meeting } from "@/lib/api";
import {
  buildInviteLink,
  formatDateTime,
  formatMeetingCode,
  formatTimeOnly,
} from "@/lib/format";

interface MeetingCardProps {
  meeting: Meeting;
  variant: "live" | "upcoming" | "recent";
}

export function MeetingCard({ meeting, variant }: MeetingCardProps) {
  const [copied, setCopied] = useState(false);

  const canCopyInvite = variant === "live" || variant === "upcoming";
  const formattedCode = formatMeetingCode(meeting.meeting_code);

  const handleCopyInvite = async () => {
    const link = buildInviteLink(meeting.meeting_code);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API is restricted
      setCopied(false);
    }
  };

  const subtitle =
    variant === "live"
      ? `Started ${formatTimeOnly(meeting.started_at)} · Host: ${meeting.host.name}`
      : variant === "upcoming"
        ? `${formatDateTime(meeting.scheduled_start)} · ${meeting.duration_minutes} min`
        : `Ended ${formatDateTime(meeting.ended_at)} · ${meeting.duration_minutes} min`;

  return (
    <article className="flex flex-col justify-between gap-3 rounded-xl border border-border-default bg-surface-card p-4 transition-colors hover:border-brand-blue/35 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {variant === "live" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              LIVE
            </span>
          )}
          <h3 className="truncate text-sm font-semibold text-text-primary">
            {meeting.title}
          </h3>
        </div>

        <p className="mt-1 text-xs text-text-secondary">{subtitle}</p>

        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <span className="rounded bg-surface-page px-2 py-0.5 font-mono text-[11px] text-text-primary">
            ID: {formattedCode}
          </span>
          {variant === "live" && (
            <span className="inline-flex items-center gap-1 text-text-secondary">
              <UsersIcon className="h-3.5 w-3.5" />
              {meeting.participant_count} participants
            </span>
          )}
        </div>
      </div>

      {canCopyInvite && (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-card px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-brand-blue/40 hover:bg-surface-page focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
          >
            {copied ? (
              <>
                <CheckIcon className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <CopyIcon className="h-3.5 w-3.5 text-text-secondary" />
                <span>Copy Invite</span>
              </>
            )}
          </button>
        </div>
      )}
    </article>
  );
}
