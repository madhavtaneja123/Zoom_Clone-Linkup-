export default function ContactPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-orange">
          Contact Us
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Get in touch with the LINKUP team
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          Reach our support team at{" "}
          <span className="font-medium text-text-primary">
            support@linkup.app
          </span>{" "}
          or call{" "}
          <span className="font-medium text-text-primary">
            +1 (800) 555-0199
          </span>
          .
        </p>
      </div>
    </div>
  );
}
