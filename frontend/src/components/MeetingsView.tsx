"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { JoinModal } from "@/components/JoinModal";
import { MeetingCard } from "@/components/MeetingCard";
import { NewMeetingModal } from "@/components/NewMeetingModal";
import { ScheduleModal } from "@/components/ScheduleModal";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import {
  ApiError,
  getLiveMeetings,
  getRecentMeetings,
  getUpcomingMeetings,
  type Meeting,
} from "@/lib/api";
import { getAuthSession } from "@/lib/auth";

type TabFilter = "all" | "live" | "upcoming" | "recent";

interface SectionProps {
  title: string;
  variant: "live" | "upcoming" | "recent";
  meetings: Meeting[];
  loading: boolean;
  emptyMessage: string;
}

function MeetingSection({
  title,
  variant,
  meetings,
  loading,
  emptyMessage,
}: SectionProps) {
  return (
    <section className="rounded-2xl border border-border-default bg-surface-card p-5 shadow-xs">
      <div className="mb-3.5 flex items-center gap-2">
        <h2 className="text-base font-semibold text-text-primary">{title}</h2>
        {!loading && (
          <span className="rounded-full bg-surface-page px-2 py-0.5 text-xs font-medium text-text-secondary">
            {meetings.length}
          </span>
        )}
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label={`Loading ${title}`}>
          {[0, 1].map((item) => (
            <div
              key={item}
              className="h-20 animate-pulse rounded-xl border border-border-default bg-surface-page"
            />
          ))}
        </div>
      ) : meetings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-default bg-surface-page/60 px-4 py-6 text-center text-sm text-text-secondary">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3">
          {meetings.map((meeting) => (
            <MeetingCard key={meeting.id} meeting={meeting} variant={variant} />
          ))}
        </div>
      )}
    </section>
  );
}

export function MeetingsView() {
  const [liveMeetings, setLiveMeetings] = useState<Meeting[]>([]);
  const [upcomingMeetings, setUpcomingMeetings] = useState<Meeting[]>([]);
  const [recentMeetings, setRecentMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabFilter>("all");
  const [newMeetingOpen, setNewMeetingOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const fetchMeetings = useCallback(async () => {
    if (!getAuthSession()) {
      return {
        needsLogin: true,
        live: [] as Meeting[],
        upcoming: [] as Meeting[],
        recent: [] as Meeting[],
      };
    }
    const [live, upcoming, recent] = await Promise.all([
      getLiveMeetings(),
      getUpcomingMeetings(),
      getRecentMeetings(),
    ]);
    return { needsLogin: false, live, upcoming, recent };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { needsLogin: loginRequired, live, upcoming, recent } =
        await fetchMeetings();
      setNeedsLogin(loginRequired);
      setLiveMeetings(live);
      setUpcomingMeetings(upcoming);
      setRecentMeetings(recent);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setNeedsLogin(true);
        setError(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load meetings from the backend."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [fetchMeetings]);

  useEffect(() => {
    let active = true;
    fetchMeetings()
      .then(({ needsLogin: loginRequired, live, upcoming, recent }) => {
        if (!active) return;
        setNeedsLogin(loginRequired);
        setLiveMeetings(live);
        setUpcomingMeetings(upcoming);
        setRecentMeetings(recent);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setNeedsLogin(true);
          setError(null);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load meetings from the backend."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchMeetings]);

  const tabs: { id: TabFilter; label: string; count: number }[] = [
    {
      id: "all",
      label: "All",
      count: liveMeetings.length + upcomingMeetings.length + recentMeetings.length,
    },
    { id: "live", label: "Live now", count: liveMeetings.length },
    { id: "upcoming", label: "Upcoming", count: upcomingMeetings.length },
    { id: "recent", label: "History", count: recentMeetings.length },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary">
            Meetings &amp; History
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage active rooms, upcoming scheduled calls, and past meetings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!needsLogin && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNewMeetingOpen(true)}
                className="rounded-xl bg-brand-orange px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-orange-hover"
              >
                New Meeting
              </button>
              <button
                type="button"
                onClick={() => setJoinOpen(true)}
                className="rounded-xl border border-border-default bg-surface-card px-3.5 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
              >
                Join
              </button>
              <button
                type="button"
                onClick={() => setScheduleOpen(true)}
                className="rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
              >
                Schedule
              </button>
            </div>
          )}

          <div
            role="tablist"
          aria-label="Filter meetings"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-border-default bg-surface-card p-1"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? "bg-brand-blue text-white"
                    : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
                }`}
              >
                <span>{tab.label}</span>
                {!loading && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-surface-page text-text-secondary"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
          </div>
        </div>
      </div>

      <ServerWakeupBanner loading={loading} />

      {needsLogin ? (
        <div className="rounded-2xl border border-border-default bg-surface-card p-8 text-center shadow-xs">
          <h2 className="text-lg font-semibold text-text-primary">
            Sign in to view your meetings
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Your live, upcoming, and past meetings are private to your account.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/login?next=%2Fmeetings"
              className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
            >
              Sign In
            </Link>
            <Link
              href="/signup?next=%2Fmeetings"
              className="rounded-xl border border-border-default px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-page"
            >
              Sign Up
            </Link>
          </div>
        </div>
      ) : (
        <>
          {error && (
        <div
          role="alert"
          className="mb-6 flex flex-col items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center"
        >
          <span>
            <strong>Connection error:</strong> {error}. Make sure FastAPI is
            running on port 8000.
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="shrink-0 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-800"
          >
            Retry
          </button>
        </div>
      )}

      {activeTab === "all" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <MeetingSection
              title="Live now"
              variant="live"
              meetings={liveMeetings}
              loading={loading}
              emptyMessage="No meetings are live right now."
            />
            <MeetingSection
              title="Upcoming"
              variant="upcoming"
              meetings={upcomingMeetings}
              loading={loading}
              emptyMessage="You have no upcoming scheduled meetings."
            />
          </div>
          <div className="lg:col-span-6">
            <MeetingSection
              title="Recent History"
              variant="recent"
              meetings={recentMeetings}
              loading={loading}
              emptyMessage="No recent meetings found."
            />
          </div>
        </div>
      ) : activeTab === "live" ? (
        <MeetingSection
          title="Live now"
          variant="live"
          meetings={liveMeetings}
          loading={loading}
          emptyMessage="No meetings are live right now."
        />
      ) : activeTab === "upcoming" ? (
        <MeetingSection
          title="Upcoming"
          variant="upcoming"
          meetings={upcomingMeetings}
          loading={loading}
          emptyMessage="You have no upcoming scheduled meetings."
        />
      ) : (
        <MeetingSection
          title="Recent History"
          variant="recent"
          meetings={recentMeetings}
          loading={loading}
          emptyMessage="No recent meetings found."
        />
      )}
        </>
      )}

      <NewMeetingModal
        open={newMeetingOpen}
        onClose={() => setNewMeetingOpen(false)}
      />
      <JoinModal open={joinOpen} onClose={() => setJoinOpen(false)} />
      <ScheduleModal
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        onScheduled={handleRetry}
      />
    </div>
  );
}
