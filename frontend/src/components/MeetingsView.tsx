"use client";

import { useCallback, useEffect, useState } from "react";
import { MeetingCard } from "@/components/MeetingCard";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import {
  getLiveMeetings,
  getRecentMeetings,
  getUpcomingMeetings,
  type Meeting,
} from "@/lib/api";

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
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabFilter>("all");

  const fetchMeetings = useCallback(async () => {
    const [live, upcoming, recent] = await Promise.all([
      getLiveMeetings(),
      getUpcomingMeetings(),
      getRecentMeetings(),
    ]);
    return { live, upcoming, recent };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { live, upcoming, recent } = await fetchMeetings();
      setLiveMeetings(live);
      setUpcomingMeetings(upcoming);
      setRecentMeetings(recent);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load meetings from the backend."
      );
    } finally {
      setLoading(false);
    }
  }, [fetchMeetings]);

  useEffect(() => {
    let active = true;
    fetchMeetings()
      .then(({ live, upcoming, recent }) => {
        if (!active) return;
        setLiveMeetings(live);
        setUpcomingMeetings(upcoming);
        setRecentMeetings(recent);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load meetings from the backend."
        );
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

      <ServerWakeupBanner loading={loading} />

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
    </div>
  );
}
