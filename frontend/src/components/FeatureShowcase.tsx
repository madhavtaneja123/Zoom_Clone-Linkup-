"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  UsersIcon,
  VideoCameraIcon,
} from "@/components/Icons";

const WAVEFORM_BARS = [
  28, 52, 76, 44, 88, 64, 38, 92, 70, 48, 82, 58, 34, 78, 90, 50, 42, 68, 84,
  46, 60, 36, 74, 54,
];

const HISTORY_ROWS = [
  {
    title: "Morning Standup",
    time: "Today · 9:00 AM",
    duration: "15 min",
    participants: 5,
    type: "Scheduled",
    code: "510 2938 4744",
  },
  {
    title: "Quick 1:1 with Priya",
    time: "2 days ago · 4:15 PM",
    duration: "30 min",
    participants: 2,
    type: "Instant",
    code: "738 4950 6166",
  },
  {
    title: "All-Hands Town Hall",
    time: "4 days ago · 11:00 AM",
    duration: "60 min",
    participants: 18,
    type: "Scheduled",
    code: "847 5061 7277",
  },
] as const;

export function FeatureShowcase() {
  const [previewMuted, setPreviewMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState<0 | 1>(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playProgress, setPlayProgress] = useState(38);
  const [selectedSlot, setSelectedSlot] = useState<"30m" | "45m" | "60m">("45m");
  const [copiedDemo, setCopiedDemo] = useState(false);
  const [guestName, setGuestName] = useState("Priya");
  const [guestJoined, setGuestJoined] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<"All" | "Scheduled" | "Instant">("All");

  // Loop active speaker & recording playhead for live video-snippet feel
  useEffect(() => {
    const speakerTimer = setInterval(() => {
      setActiveSpeaker((s) => (s === 0 ? 1 : 0));
    }, 2400);
    return () => clearInterval(speakerTimer);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setPlayProgress((prev) => (prev >= 100 ? 0 : prev + 2));
    }, 220);
    return () => clearInterval(timer);
  }, [isPlaying]);

  const filteredHistory =
    historyFilter === "All"
      ? HISTORY_ROWS
      : HISTORY_ROWS.filter((row) => row.type === historyFilter);

  return (
    <section
      id="features"
      aria-label="Available LINKUP features"
      className="border-t border-border-default bg-surface-card"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
            Platform Capabilities
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            See every LINKUP workflow in action
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            Live looping product snippets across meetings, recording,
            scheduling, guest join, and history.
          </p>
        </div>

        <div className="mt-9 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Snippet 1: Instant & Live Meetings (Looping Speaker + Audio Equalizer) */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-border-default bg-surface-page p-5 transition-all hover:border-brand-blue/40 hover:shadow-md">
            <div>
              <div className="rounded-xl bg-surface-meeting p-4 text-white shadow-sm">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-semibold text-emerald-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    LIVE CLIP · 111 1111 1111
                  </span>
                  <span className="inline-flex items-center gap-1 text-white/70">
                    <UsersIcon className="h-3.5 w-3.5" />3 active
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  {/* Host Tile */}
                  <div
                    className={`relative flex h-24 flex-col items-center justify-center rounded-lg border-2 transition-all duration-300 ${
                      !previewMuted && activeSpeaker === 0
                        ? "border-emerald-400 bg-gradient-to-b from-white/15 to-white/5"
                        : "border-white/10 bg-white/6"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ${
                        videoOff ? "bg-zinc-700 text-zinc-300" : "bg-brand-blue text-white"
                      }`}
                    >
                      AR
                    </span>
                    <span className="mt-1 text-[10px] text-white/85">
                      {videoOff ? "Cam Off" : previewMuted ? "Muted" : "Alex (Host)"}
                    </span>
                    {!previewMuted && activeSpeaker === 0 && (
                      <span className="absolute right-2 top-2 flex h-3 items-end gap-0.5">
                        <span className="animate-eq-1 h-3 w-0.5 rounded-full bg-emerald-400" />
                        <span className="animate-eq-2 h-3 w-0.5 rounded-full bg-emerald-400" />
                        <span className="animate-eq-3 h-3 w-0.5 rounded-full bg-emerald-400" />
                      </span>
                    )}
                  </div>

                  {/* Participant 2 */}
                  <div
                    className={`relative flex h-24 flex-col items-center justify-center rounded-lg border-2 transition-all duration-300 ${
                      activeSpeaker === 1
                        ? "border-emerald-400 bg-gradient-to-b from-white/15 to-white/5"
                        : "border-white/10 bg-white/6"
                    }`}
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-xs font-bold">
                      ML
                    </span>
                    <span className="mt-1 text-[10px] text-white/80">
                      Maya Lin
                    </span>
                    {activeSpeaker === 1 && (
                      <span className="absolute right-2 top-2 flex h-3 items-end gap-0.5">
                        <span className="animate-eq-2 h-3 w-0.5 rounded-full bg-emerald-400" />
                        <span className="animate-eq-1 h-3 w-0.5 rounded-full bg-emerald-400" />
                        <span className="animate-eq-3 h-3 w-0.5 rounded-full bg-emerald-400" />
                      </span>
                    )}
                  </div>

                  {/* Participant 3 (Muted) */}
                  <div className="relative flex h-24 flex-col items-center justify-center rounded-lg border border-white/10 bg-white/6">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-600 text-xs font-bold">
                      JP
                    </span>
                    <span className="mt-1 text-[10px] text-red-300">
                      Jordan (Muted)
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-center gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => setPreviewMuted((m) => !m)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                      previewMuted
                        ? "bg-red-500/25 text-red-200"
                        : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {previewMuted ? "Unmute" : "Mute"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoOff((v) => !v)}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                      videoOff
                        ? "bg-red-500/25 text-red-200"
                        : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {videoOff ? "Start Video" : "Stop Video"}
                  </button>
                  <span className="rounded-full bg-red-600 px-3 py-1 text-[11px] font-semibold text-white">
                    End
                  </span>
                </div>
              </div>

              <h3 className="mt-4 text-base font-semibold text-text-primary">
                Instant &amp; Live Meetings
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                Launch HD video rooms in one click with a unique 11-digit
                Meeting ID, shareable invite link, and real-time host controls.
              </p>
            </div>

            <div className="mt-4 pt-1">
              <Link
                href="/meetings"
                className="text-xs font-semibold text-brand-blue hover:underline"
              >
                See live rooms &rarr;
              </Link>
            </div>
          </article>

          {/* Snippet 2: Meeting Recording & Replay */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-border-default bg-surface-page p-5 transition-all hover:border-brand-blue/40 hover:shadow-md">
            <div>
              <div className="rounded-xl bg-[#0B142C] p-4 text-white shadow-sm">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 font-semibold text-white">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-brand-orange" />
                    REC · 00:14:28
                  </span>
                  <span className="rounded bg-brand-blue/30 px-2 py-0.5 text-[10px] font-medium text-sky-200">
                    1080p Cloud &amp; Local
                  </span>
                </div>

                <div className="mt-4 flex h-20 items-end justify-between gap-1 rounded-lg bg-black/30 px-3 py-3">
                  {WAVEFORM_BARS.map((height, idx) => {
                    const barPct = (idx / WAVEFORM_BARS.length) * 100;
                    const isPassed = barPct <= playProgress;
                    return (
                      <span
                        key={idx}
                        style={{ height: `${height}%` }}
                        className={`w-1.5 rounded-full transition-colors duration-200 ${
                          isPassed ? "bg-brand-blue" : "bg-white/25"
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-brand-blue px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-brand-blue-hover"
                  >
                    {isPlaying ? "Pause" : "Play"}
                  </button>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                    <div
                      style={{ width: `${playProgress}%` }}
                      className="h-full rounded-full bg-brand-orange transition-all duration-200"
                    />
                  </div>
                  <span className="font-mono text-[10px] text-white/70">
                    MP4
                  </span>
                </div>
              </div>

              <h3 className="mt-4 text-base font-semibold text-text-primary">
                Meeting Recording &amp; Replay
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                Capture crystal-clear audio and video sessions locally or to the
                cloud with instant waveform playback and shareable clips.
              </p>
            </div>

            <div className="mt-4 pt-1">
              <span className="text-xs font-medium text-text-secondary">
                MP4 &amp; audio-only tracks included
              </span>
            </div>
          </article>

          {/* Snippet 3: Smart Scheduling & Upcoming Queue */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-border-default bg-surface-page p-5 transition-all hover:border-brand-blue/40 hover:shadow-md">
            <div>
              <div className="relative rounded-xl border border-border-default bg-surface-card p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                    <span className="h-2 w-2 rounded-full bg-brand-blue" />
                    Upcoming Schedule
                  </span>
                  <div className="flex items-center gap-1">
                    {(["30m", "45m", "60m"] as const).map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setSelectedSlot(slot)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          selectedSlot === slot
                            ? "bg-brand-blue text-white"
                            : "bg-surface-page text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-brand-blue/30 bg-brand-blue/5 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-text-primary">
                        Engineering Sprint Planning
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        Today · {selectedSlot} · ID: 204 8193 0411
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCopiedDemo(true);
                        setTimeout(() => setCopiedDemo(false), 1500);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-default bg-surface-card px-2 py-1 text-[10px] font-medium text-text-primary hover:border-brand-blue/40"
                    >
                      {copiedDemo ? (
                        <>
                          <CheckIcon className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <CopyIcon className="h-3 w-3 text-text-secondary" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-border-default bg-surface-page px-3 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-text-primary">
                        Client Onboarding Walkthrough
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        Tomorrow · 60 min · Auto-invite link
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <h3 className="mt-4 text-base font-semibold text-text-primary">
                Schedule &amp; Upcoming Queue
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                Plan ahead with date &amp; time pickers, durations, and
                auto-generated links synced directly to your upcoming queue.
              </p>
            </div>

            <div className="mt-4 pt-1">
              <Link
                href="/meetings"
                className="text-xs font-semibold text-brand-blue hover:underline"
              >
                View upcoming meetings &rarr;
              </Link>
            </div>
          </article>

          {/* Snippet 4: Frictionless Guest Join */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-border-default bg-surface-page p-5 transition-all hover:border-brand-blue/40 hover:shadow-md">
            <div>
              <div className="rounded-xl border border-border-default bg-surface-card p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-primary">
                    Join Without Login
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Guest Ready
                  </span>
                </div>
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between rounded-lg border border-border-default bg-surface-page px-3 py-2">
                    <span className="font-mono text-xs text-text-primary">
                      111 1111 1111
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                      Room Live
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => {
                        setGuestName(e.target.value);
                        setGuestJoined(false);
                      }}
                      aria-label="Preview guest display name"
                      placeholder="Your display name"
                      className="min-w-0 flex-1 rounded-lg border border-border-default bg-surface-page px-3 py-1.5 text-xs text-text-primary focus:border-brand-blue focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setGuestJoined(true)}
                      className="animate-cursor-glide inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-blue px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
                    >
                      <VideoCameraIcon className="h-3.5 w-3.5" />
                      Join
                    </button>
                  </div>
                  {guestJoined && (
                    <p className="text-[11px] font-medium text-emerald-700">
                      Ready to enter room as {guestName.trim() || "Guest"}!
                    </p>
                  )}
                </div>
              </div>

              <h3 className="mt-4 text-base font-semibold text-text-primary">
                Frictionless Guest Join
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                Share an invite link or 11-digit Meeting ID—guests enter their
                display name and join immediately without creating an account.
              </p>
            </div>

            <div className="mt-4 pt-1">
              <span className="text-xs font-medium text-text-secondary">
                Per-meeting participant roles
              </span>
            </div>
          </article>

          {/* Snippet 5: Full-Width Meeting History & Insights */}
          <article className="overflow-hidden rounded-2xl border border-border-default bg-surface-page p-6 transition-all hover:border-brand-blue/40 hover:shadow-md md:col-span-2">
            <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <span className="inline-flex items-center rounded-full bg-brand-blue/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-blue">
                  Meetings &amp; History Hub
                </span>
                <h3 className="mt-2.5 text-xl font-bold text-text-primary">
                  Complete Meeting History &amp; Insights
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  Review every past session with exact timestamps, durations,
                  participant counts, and 11-digit Meeting IDs—organized in one
                  dedicated workspace.
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-border-default bg-surface-card p-3">
                    <p className="text-base font-bold text-text-primary">100%</p>
                    <p className="text-[11px] text-text-secondary">
                      Logged calls
                    </p>
                  </div>
                  <div className="rounded-xl border border-border-default bg-surface-card p-3">
                    <p className="text-base font-bold text-brand-blue">37m</p>
                    <p className="text-[11px] text-text-secondary">
                      Avg duration
                    </p>
                  </div>
                  <div className="rounded-xl border border-border-default bg-surface-card p-3">
                    <p className="text-base font-bold text-text-primary">
                      1-Click
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      Filter &amp; copy
                    </p>
                  </div>
                </div>

                <div className="mt-5">
                  <Link
                    href="/meetings"
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
                  >
                    Open Meetings &amp; History
                    <span aria-hidden="true">&rarr;</span>
                  </Link>
                </div>
              </div>

              <div className="rounded-xl border border-border-default bg-surface-card p-4 shadow-xs lg:col-span-7">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border-default pb-2.5">
                  <span className="text-xs font-semibold text-text-primary">
                    Recent Sessions Log
                  </span>
                  <div className="flex items-center gap-1">
                    {(["All", "Scheduled", "Instant"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setHistoryFilter(tab)}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                          historyFilter === tab
                            ? "bg-brand-blue text-white"
                            : "bg-surface-page text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {filteredHistory.map((row) => (
                    <div
                      key={row.code}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border-default bg-surface-page px-3.5 py-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-text-primary">
                          {row.title}
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          {row.time} · ID: {row.code}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px]">
                        <span className="rounded bg-surface-card px-2 py-0.5 font-medium text-text-secondary">
                          {row.participants} joined
                        </span>
                        <span className="rounded bg-brand-blue/10 px-2 py-0.5 font-semibold text-brand-blue">
                          {row.duration}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
