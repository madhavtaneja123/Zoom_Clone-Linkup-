"use client";

import { useEffect, useState } from "react";

interface ServerWakeupBannerProps {
  loading: boolean;
  dark?: boolean;
}

export function ServerWakeupBanner({
  loading,
  dark = false,
}: ServerWakeupBannerProps) {
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    if (!loading) {
      const reset = setTimeout(() => setWaking(false), 0);
      return () => clearTimeout(reset);
    }
    const timer = setTimeout(() => setWaking(true), 2000);
    return () => clearTimeout(timer);
  }, [loading]);

  if (!loading || !waking) return null;

  return (
    <div
      role="status"
      className={`mb-4 flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium ${
        dark
          ? "border-sky-400/30 bg-sky-500/15 text-sky-100"
          : "border-brand-blue/25 bg-brand-blue/8 text-brand-blue"
      }`}
    >
      <span className="h-2 w-2 animate-ping rounded-full bg-current" />
      <span>
        Starting server... Free-tier backend may take 30–50 seconds to wake up.
      </span>
    </div>
  );
}
