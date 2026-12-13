"use client";

import Link from "next/link";
import { useState } from "react";
import { UsersIcon, VideoCameraIcon } from "@/components/Icons";

const PLATFORM_TABS = [
  {
    id: "collaboration",
    label: "Collaboration",
    bullets: [
      {
        title: "Host instant & scheduled HD meetings",
        desc: "Launch rooms with unique 11-digit codes and shareable invite links.",
      },
      {
        title: "Crystal-clear WebRTC audio & video",
        desc: "Peer-to-peer mesh with automatic TURN/STUN fallback and live status.",
      },
      {
        title: "Real-time participant list & chat",
        desc: "Stay aligned with instant room chat persisted per meeting.",
      },
      {
        title: "Works across desktop & mobile",
        desc: "Responsive layout tuned for laptop, tablet, and phone browsers.",
      },
    ],
    ctaLabel: "Open Meetings",
    ctaHref: "/meetings",
    previewTitle: "Product Design Sync",
    previewBadge: "LIVE · 111 1111 1111",
    previewNotes: [
      "Welcome everyone! Starting in 1 minute.",
      "Whiteboard & Screen Share ready.",
    ],
  },
  {
    id: "screenshare",
    label: "Screen sharing",
    bullets: [
      {
        title: "Host-approved screen sharing",
        desc: "Participants request to share; hosts approve, deny, or stop anytime.",
      },
      {
        title: "One active sharer at a time",
        desc: "Host starting a share automatically takes over cleanly.",
      },
      {
        title: "Works even with camera off",
        desc: "Displays shared screens in a large object-contain stage.",
      },
    ],
    ctaLabel: "Start a Meeting",
    ctaHref: "/",
    previewTitle: "Screen Share Stage",
    previewBadge: "HOST APPROVED",
    previewNotes: [
      "Alex is sharing their screen",
      "Camera & mic restore automatically on stop.",
    ],
  },
  {
    id: "whiteboard",
    label: "Whiteboard",
    bullets: [
      {
        title: "Interactive host & co-host canvas",
        desc: "Draw, erase, undo, and clear in real time over WebSocket.",
      },
      {
        title: "Mouse & touch support",
        desc: "Normalized coordinates match across all participant screen sizes.",
      },
      {
        title: "Synced for late joiners",
        desc: "New arrivals immediately see the current board state.",
      },
    ],
    ctaLabel: "Try in a Room",
    ctaHref: "/meetings",
    previewTitle: "Shared Whiteboard",
    previewBadge: "VIEW ONLY FOR GUESTS",
    previewNotes: [
      "Pen colors & widths synced in batches",
      "Cleared automatically when meeting ends.",
    ],
  },
  {
    id: "controls",
    label: "Host controls",
    bullets: [
      {
        title: "Full room moderation",
        desc: "Mute individual participants, Mute All, or turn off cameras.",
      },
      {
        title: "Assign co-hosts",
        desc: "Delegate moderation while keeping End Meeting host-only.",
      },
      {
        title: "Remove disruptive users",
        desc: "Removed participants are disconnected and blocked from rejoining.",
      },
    ],
    ctaLabel: "Manage Meetings",
    ctaHref: "/meetings",
    previewTitle: "Moderation & Security",
    previewBadge: "SERVER ENFORCED",
    previewNotes: [
      "Argon2 + JWT authenticated sessions",
      "Per-meeting room tokens bound to user ID.",
    ],
  },
] as const;

export function FeatureShowcase() {
  const [activeTabId, setActiveTabId] = useState<string>(PLATFORM_TABS[0].id);
  const activeTab =
    PLATFORM_TABS.find((t) => t.id === activeTabId) ?? PLATFORM_TABS[0];

  return (
    <section
      id="features"
      aria-label="One platform overview"
      className="border-t border-border-default bg-white"
    >
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-[#00053D] sm:text-4xl">
            One platform.
            <br />
            Endless ways to work together.
          </h2>
        </div>

        {/* Zoom-style horizontal pill tabs */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2 sm:gap-4">
          {PLATFORM_TABS.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTabId(tab.id)}
                className={`rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "border border-[#0B5CFF]/50 bg-[#F4F8FF] text-[#00053D] shadow-xs"
                    : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Two-column Zoom content layout */}
        <div className="mt-10 grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <ul className="space-y-3.5 text-sm leading-relaxed text-text-secondary">
              {activeTab.bullets.map((item) => (
                <li key={item.title} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00053D]" />
                  <span>
                    <strong className="font-semibold text-text-primary">
                      {item.title}:
                    </strong>{" "}
                    {item.desc}
                  </span>
                </li>
              ))}
            </ul>

            <div className="pt-2">
              <Link
                href={activeTab.ctaHref}
                className="inline-flex items-center rounded-xl bg-[#0B5CFF] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#004AE0]"
              >
                {activeTab.ctaLabel}
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-border-default bg-[#09122C] p-6 text-white shadow-lg">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {activeTab.previewBadge}
                </span>
                <span className="inline-flex items-center gap-1 text-white/70">
                  <UsersIcon className="h-3.5 w-3.5" />
                  LINKUP Room
                </span>
              </div>

              <div className="mt-5 rounded-xl border border-white/10 bg-black/40 p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0B5CFF] text-white">
                    <VideoCameraIcon className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      {activeTab.previewTitle}
                    </h3>
                    <p className="text-xs text-white/65">
                      End-to-end WebRTC &amp; WebSocket workspace
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {activeTab.previewNotes.map((note) => (
                    <div
                      key={note}
                      className="rounded-lg border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs text-white/85"
                    >
                      {note}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
