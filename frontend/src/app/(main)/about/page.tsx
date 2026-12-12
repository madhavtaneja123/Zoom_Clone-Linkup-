export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
          About LINKUP
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Modern video conferencing built for real-time teams
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          LINKUP brings together instant HD meetings, smart scheduling,
          recording, and meeting history in a responsive single-page application
          powered by Next.js, FastAPI, and SQLite.
        </p>
      </div>
    </div>
  );
}
