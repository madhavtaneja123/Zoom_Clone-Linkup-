import Link from "next/link";

const FOOTER_COLUMNS: ReadonlyArray<{
  heading: string;
  links: ReadonlyArray<{ label: string; href: string | null }>;
}> = [
  {
    heading: "Products",
    links: [
      { label: "Meetings", href: null },
      { label: "Whiteboard", href: null },
      { label: "Scheduler", href: null },
    ],
  },
  {
    heading: "About",
    links: [
      { label: "About LINKUP", href: "/about" },
      { label: "Features", href: "/#features" },
    ],
  },
  {
    heading: "Account",
    links: [
      { label: "Sign In", href: "/login" },
      { label: "Sign Up Free", href: "/signup" },
      { label: "My Meetings", href: "/meetings" },
    ],
  },
  {
    heading: "Support",
    links: [{ label: "Contact Us", href: "/contact" }],
  },
];

export function Footer() {
  return (
    <footer className="bg-[#00053D] text-white">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <div className="md:col-span-3">
            <Link href="/" className="inline-block focus:outline-none">
              <span className="text-xl font-extrabold tracking-tight lowercase text-white">
                linkup
              </span>
            </Link>
            <p className="mt-1 text-[11px] leading-snug text-white/65">
              HD video meetings &amp; collaboration in your browser.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:col-span-9">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-white/90">
                  {col.heading}
                </h3>
                <ul className="mt-1.5 space-y-1">
                  {col.links.map((item) => (
                    <li key={item.label}>
                      {item.href ? (
                        <Link
                          href={item.href}
                          className="text-xs text-white/70 transition-colors hover:text-white"
                        >
                          {item.label}
                        </Link>
                      ) : (
                        <span className="cursor-default text-xs text-white/70">
                          {item.label}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-white/60 sm:flex-row sm:items-center">
          <p>&copy; 2026 LINKUP Video Communications.</p>
          <p>Next.js · FastAPI · WebRTC</p>
        </div>
      </div>
    </footer>
  );
}
