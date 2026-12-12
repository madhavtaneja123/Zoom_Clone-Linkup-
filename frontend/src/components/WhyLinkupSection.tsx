import Link from "next/link";

const DIFFERENTIATORS = [
  {
    title: "Zero-Friction Guest Access",
    description:
      "Guests open an invite link or enter an 11-digit Meeting ID, type their name, and join in seconds.",
  },
  {
    title: "Per-Meeting Role Isolation",
    description:
      "Host privileges belong to the participant in that specific meeting—not globally to an account.",
  },
  {
    title: "Unified Live, Schedule & History",
    description:
      "Live rooms, upcoming agendas, and past meeting history stay synced in one SPA.",
  },
  {
    title: "Built-In Recording & Controls",
    description:
      "Host mute/remove controls and cloud/local recording workflows built for fast collaboration.",
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: "01",
    label: "Create or Schedule",
    detail: "Generate an 11-digit Meeting ID & invite link",
    accent: "bg-brand-orange",
  },
  {
    step: "02",
    label: "Share & Join",
    detail: "Host enters with controls; guests join by name",
    accent: "bg-brand-blue",
  },
  {
    step: "03",
    label: "Record & Review",
    detail: "Auto-logged to Meeting History in SQLite",
    accent: "bg-emerald-500",
  },
] as const;

export function WhyLinkupSection() {
  return (
    <section
      id="about"
      aria-label="What makes LINKUP different, about, and contact"
      className="border-t border-border-default bg-surface-page"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        {/* What Makes Us Different */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          {/* Interactive Workflow Architecture Panel (replaces static AI image) */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-border-default bg-gradient-to-br from-[#07112E] via-[#0B2266] to-[#0B5CFF] p-6 text-white shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                How LINKUP Works
              </p>
              <h3 className="mt-1 text-lg font-bold">
                End-to-end meeting lifecycle
              </h3>

              <div className="mt-5 space-y-3">
                {WORKFLOW_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className="flex items-start gap-3 rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs"
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${item.accent}`}
                    >
                      {item.step}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{item.label}</p>
                      <p className="text-xs text-white/75">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
              What Makes Us Different
            </p>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
              Designed for speed, clarity, and effortless collaboration
            </h2>
            <p className="mt-2 text-sm text-text-secondary">
              LINKUP focuses on instant rooms, clear host controls, and a
              distraction-free interface.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {DIFFERENTIATORS.map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-border-default bg-surface-card p-4"
                >
                  <h3 className="text-sm font-semibold text-text-primary">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Compact About & Contact Link Cards */}
        <div
          id="contact"
          className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2"
        >
          <div className="flex flex-col justify-between rounded-2xl border border-border-default bg-surface-card p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
                About LINKUP
              </p>
              <h3 className="mt-1.5 text-lg font-bold text-text-primary">
                Our mission &amp; platform story
              </h3>
              <p className="mt-1.5 text-sm text-text-secondary">
                Learn how LINKUP is built for fast, reliable team video calls.
              </p>
            </div>
            <div className="mt-4">
              <Link
                href="/about"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline"
              >
                About LINKUP &rarr;
              </Link>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-border-default bg-surface-card p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-orange">
                Contact Us
              </p>
              <h3 className="mt-1.5 text-lg font-bold text-text-primary">
                Questions or enterprise inquiries?
              </h3>
              <p className="mt-1.5 text-sm text-text-secondary">
                Get in touch with our support or team anytime.
              </p>
            </div>
            <div className="mt-4">
              <Link
                href="/contact"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline"
              >
                Contact Us &rarr;
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
