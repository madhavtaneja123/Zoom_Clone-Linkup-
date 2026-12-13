"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FeatureShowcase } from "@/components/FeatureShowcase";
import { HeroBanner } from "@/components/HeroBanner";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import { WhyLinkupSection } from "@/components/WhyLinkupSection";
import {
  ApiError,
  getCurrentUser,
  getLiveMeetings,
  getUpcomingMeetings,
  type Meeting,
  type User,
} from "@/lib/api";
import { getAuthSession } from "@/lib/auth";

export function HomeDashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [liveMeetings, setLiveMeetings] = useState<Meeting[]>([]);
  const [upcomingMeetings, setUpcomingMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!getAuthSession()) {
      return { me: null, live: [] as Meeting[], upcoming: [] as Meeting[] };
    }
    try {
      const [me, live, upcoming] = await Promise.all([
        getCurrentUser(),
        getLiveMeetings(),
        getUpcomingMeetings(),
      ]);
      return { me, live, upcoming };
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return { me: null, live: [] as Meeting[], upcoming: [] as Meeting[] };
      }
      throw err;
    }
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { me, live, upcoming } = await fetchAll();
      setUser(me);
      setLiveMeetings(live);
      setUpcomingMeetings(upcoming);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load workspace data from the backend."
      );
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then(({ me, live, upcoming }) => {
        if (!active) return;
        setUser(me);
        setLiveMeetings(live);
        setUpcomingMeetings(upcoming);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load workspace data from the backend."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  return (
    <div>
      <HeroBanner
        user={user}
        loading={loading}
        liveMeeting={liveMeetings[0] ?? null}
        nextUpcoming={upcomingMeetings[0] ?? null}
        onMeetingCreated={handleRetry}
      />

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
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

        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border-default bg-surface-card p-5 shadow-xs sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              Meetings &amp; History
            </h2>
            <p className="mt-0.5 text-sm text-text-secondary">
              {loading
                ? "Checking your active and upcoming sessions..."
                : user
                  ? `${liveMeetings.length} live now · ${upcomingMeetings.length} upcoming scheduled`
                  : "Sign in to view your hosted and joined meetings."}
            </p>
          </div>

          <Link
            href="/meetings"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-hover"
          >
            View All Meetings &amp; History
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      </div>

      <FeatureShowcase />
      <WhyLinkupSection />
    </div>
  );
}
