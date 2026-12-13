"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CalendarIcon,
  PlusSquareIcon,
  UsersIcon,
  VideoCameraIcon,
} from "@/components/Icons";
import { JoinModal } from "@/components/JoinModal";
import { NewMeetingModal } from "@/components/NewMeetingModal";
import { ScheduleModal } from "@/components/ScheduleModal";
import { type Meeting, type User } from "@/lib/api";
import { getAuthSession } from "@/lib/auth";
import { formatDateTime, formatMeetingCode } from "@/lib/format";

interface HeroBannerProps {
  user: User | null;
  loading: boolean;
  liveMeeting: Meeting | null;
  nextUpcoming: Meeting | null;
  onMeetingCreated: () => void;
}

export function HeroBanner({
  user,
  loading,
  liveMeeting,
  nextUpcoming,
  onMeetingCreated,
}: HeroBannerProps) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [newMeetingOpen, setNewMeetingOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

  const requireAuthThen = (action: () => void) => {
    if (!user && !getAuthSession()) {
      router.push("/login?next=%2F");
      return;
    }
    action();
  };

  useEffect(() => {
    const initial = setTimeout(() => setNow(new Date()), 0);
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  const timeString = now
    ? now.toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
      })
    : "--:--";

  const dateString = now
    ? now.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : "Loading date...";

  return (
    <>
      <section
        aria-label="LINKUP hero workspace"
        className="relative overflow-hidden bg-gradient-to-b from-[#060E2B] via-[#0B2266] to-[#0B5CFF] text-white"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-96 w-[44rem] -translate-x-1/2 rounded-full bg-brand-blue/30 blur-3xl"
        />

        <div className="relative mx-auto max-w-7xl px-4 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-10 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-xs">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {loading
                  ? "Connecting to workspace..."
                  : user
                    ? `Signed in as ${user.name}`
                    : "LINKUP Workspace"}
              </span>
            </div>

            <div className="flex items-baseline gap-3 text-right">
              <span className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                {timeString}
              </span>
              <span className="text-xs text-white/75 sm:text-sm">
                {dateString}
              </span>
            </div>
          </div>

          <div className="mx-auto mt-8 max-w-2xl text-center">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl lg:text-[2.65rem] lg:leading-tight">
              Find out what&apos;s possible when your team connects
            </h1>
            <p className="mt-3 text-sm text-white/80 sm:text-base">
              Start an instant HD video meeting, join with a Meeting ID, or plan
              upcoming sessions — all from one clean workspace.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => requireAuthThen(() => setNewMeetingOpen(true))}
                className="inline-flex items-center gap-2 rounded-full bg-brand-orange px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-transform duration-150 hover:scale-[1.02] hover:bg-brand-orange-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <VideoCameraIcon className="h-4 w-4" />
                New Meeting
              </button>

              <button
                type="button"
                onClick={() => requireAuthThen(() => setJoinOpen(true))}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-brand-blue shadow-md transition-transform duration-150 hover:scale-[1.02] hover:bg-white/95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <PlusSquareIcon className="h-4 w-4" />
                Join Meeting
              </button>

              <button
                type="button"
                onClick={() => requireAuthThen(() => setScheduleOpen(true))}
                className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <CalendarIcon className="h-4 w-4" />
                Schedule
              </button>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col justify-between rounded-2xl border border-white/15 bg-gradient-to-br from-[#0F2C7A] to-[#08153B] p-4 shadow-lg">
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <VideoCameraIcon className="h-4 w-4 text-brand-orange" />
                    Meetings
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Active
                  </span>
                </div>
                <p className="mt-2 text-xs text-white/75">
                  {liveMeeting ? liveMeeting.title : "HD video & audio rooms"}
                </p>
              </div>

              <div className="mt-4 rounded-xl border border-white/10 bg-black/25 p-3">
                {liveMeeting ? (
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-white/90">
                      {formatMeetingCode(liveMeeting.meeting_code)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <UsersIcon className="h-3.5 w-3.5" />
                      {liveMeeting.participant_count}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-white/60">No active call</p>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                    <CalendarIcon className="h-4 w-4 text-sky-300" />
                    Schedule
                  </span>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/85">
                    Synced
                  </span>
                </div>
                <p className="mt-2 text-xs text-white/75">
                  {nextUpcoming
                    ? nextUpcoming.title
                    : "Plan upcoming meetings"}
                </p>
              </div>

              <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-white/85">
                {nextUpcoming
                  ? `${formatDateTime(nextUpcoming.scheduled_start)} · ${nextUpcoming.duration_minutes}m`
                  : "No upcoming meetings"}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Team Chat</span>
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    Active
                  </span>
                </div>
                <p className="mt-2 text-xs text-white/75">
                  Real-time in-meeting chat with host moderation controls.
                </p>
              </div>
              <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-white/70">
                WebSocket · Persisted per room
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Collaborate</span>
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    Active
                  </span>
                </div>
                <p className="mt-2 text-xs text-white/75">
                  Host-controlled screen sharing and shared room whiteboard.
                </p>
              </div>
              <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-white/70">
                Screen Share · Whiteboard
              </div>
            </div>
          </div>
        </div>
      </section>

      <NewMeetingModal
        open={newMeetingOpen}
        onClose={() => setNewMeetingOpen(false)}
      />

      <ScheduleModal
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        onScheduled={onMeetingCreated}
      />

      <JoinModal open={joinOpen} onClose={() => setJoinOpen(false)} />
    </>
  );
}
