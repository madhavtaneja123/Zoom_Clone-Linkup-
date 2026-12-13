import Link from "next/link";

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-orange">
          Contact Us
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Get in touch with the LINKUP team
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          Have questions about hosting a meeting, account access, or audio and
          video setup? Our support team is happy to help with troubleshooting,
          feedback, and general inquiries.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border-default bg-surface-page p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Email Support
            </p>
            <p className="mt-1.5 text-sm font-semibold text-text-primary">
              linkupsupport@gmail.com
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              Best for account questions, bug reports, and feature feedback.
              Typical response within 24 hours.
            </p>
          </div>

          <div className="rounded-xl border border-border-default bg-surface-page p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Phone Support
            </p>
            <p className="mt-1.5 text-sm font-semibold text-text-primary">
              +1 (800) 555-0199
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              Available Monday – Friday, 9:00 AM – 6:00 PM for urgent meeting
              assistance.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <h2 className="text-base font-bold text-text-primary">
          Helpful details to include when reaching out
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-text-secondary">
          <li>
            • Your registered account email address and display name.
          </li>
          <li>
            • The 11-digit Meeting ID if you experienced an issue inside a call.
          </li>
          <li>
            • Your device and browser (for example, Chrome on Windows or Safari
            on iOS) so we can reproduce and resolve it faster.
          </li>
        </ul>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/meetings"
            className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
          >
            Open Meetings
          </Link>
          <Link
            href="/about"
            className="rounded-xl border border-border-default bg-surface-page px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-card"
          >
            Learn About LINKUP
          </Link>
        </div>
      </div>
    </div>
  );
}
