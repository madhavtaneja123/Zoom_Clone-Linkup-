import Link from "next/link";

const FOOTER_COLUMNS = [
  {
    heading: "Products",
    links: [
      { label: "Meetings", href: "/meetings" },
      { label: "Schedule", href: "/meetings" },
    ],
  },
  {
    heading: "About",
    links: [
      { label: "About LINKUP", href: "/about" },
      { label: "What Makes Us Different", href: "/#about" },
    ],
  },
  {
    heading: "Support & Contact",
    links: [
      { label: "Contact Us", href: "/contact" },
      { label: "Help Center", href: "#help" },
    ],
  },
] as const;

export function Footer() {
  return (
    <footer className="bg-[#050B24] text-white">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          {/* Brand */}
          <div className="space-y-3 md:col-span-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 focus:outline-none"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-blue text-white">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <rect
                    x="2.5"
                    y="6"
                    width="13"
                    height="12"
                    rx="2.5"
                    fill="currentColor"
                  />
                  <path
                    d="M17 10.2L21.2 7.5C21.6 7.25 22 7.53 22 8V16C22 16.47 21.6 16.75 21.2 16.5L17 13.8V10.2Z"
                    fill="currentColor"
                  />
                </svg>
              </span>
              <span className="text-lg font-bold tracking-tight text-white">
                LINKUP
              </span>
            </Link>

            <p className="max-w-xs text-xs leading-relaxed text-white/65">
              Modern video conferencing, scheduling, recording, and team
              collaboration built for speed and clarity.
            </p>
          </div>

          {/* Navigation Columns */}
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:col-span-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white/90">
                  {col.heading}
                </h3>
                <ul className="mt-2.5 space-y-2">
                  {col.links.map((item) => (
                    <li key={item.label}>
                      <Link
                        href={item.href}
                        className="text-xs text-white/65 transition-colors hover:text-white"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div className="mt-7 border-t border-white/10 pt-4 text-xs text-white/60">
          <p>
            &copy; 2026 LINKUP Video Communications, Inc. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
