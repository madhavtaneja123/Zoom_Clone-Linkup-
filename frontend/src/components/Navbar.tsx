"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDownIcon,
  CloseIcon,
  MenuIcon,
  NineDotIcon,
} from "@/components/Icons";
import { getCurrentUser, type User } from "@/lib/api";
import { AUTH_CHANGED_EVENT, getAuthSession, signOut } from "@/lib/auth";
import { getInitials } from "@/lib/format";

const PRODUCT_APPS = [
  { name: "Meetings", desc: "HD video & audio", badge: "Active", href: "/meetings" },
  { name: "Team Chat", desc: "In-room messaging", badge: "Active", href: "/meetings" },
  { name: "Whiteboard", desc: "Live host canvas", badge: "Active", href: "/meetings" },
  { name: "Schedule", desc: "Plan upcoming calls", badge: "Active", href: "/meetings" },
] as const;

type OpenMenu = "products" | "solutions" | "apps" | "profile" | null;

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const navRef = useRef<HTMLElement>(null);

  const loadUser = useCallback(() => {
    const session = getAuthSession();
    if (!session) {
      setUser(null);
      return;
    }
    getCurrentUser()
      .then((data) => {
        setUser(data);
      })
      .catch(() => {
        setUser(null);
      });
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => loadUser(), 0);
    window.addEventListener(AUTH_CHANGED_EVENT, loadUser);
    return () => {
      clearTimeout(initial);
      window.removeEventListener(AUTH_CHANGED_EVENT, loadUser);
    };
  }, [loadUser, pathname]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
        setMobileNavOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setMobileNavOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((current) => (current === menu ? null : menu));
  };

  const handleSignOut = async () => {
    setOpenMenu(null);
    await signOut();
    setUser(null);
    router.push("/login");
  };

  return (
    <header
      ref={navRef}
      className="sticky top-0 z-40 border-b border-white/10 bg-[#00053D] text-white"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Wordmark + Zoom-style nav items */}
        <div className="flex items-center gap-6 lg:gap-8">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            onClick={() => setMobileNavOpen(false)}
          >
            <span className="text-2xl font-extrabold tracking-tight lowercase text-white">
              linkup
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1">
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("products")}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
              >
                Products
                <ChevronDownIcon className="h-3.5 w-3.5" />
              </button>
              {openMenu === "products" && (
                <div className="absolute left-0 mt-2 w-64 rounded-xl border border-border-default bg-surface-card p-2 text-text-primary shadow-xl">
                  {PRODUCT_APPS.map((app) => (
                    <Link
                      key={app.name}
                      href={app.href}
                      onClick={() => setOpenMenu(null)}
                      className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-surface-page"
                    >
                      <span className="font-medium">{app.name}</span>
                      <span className="text-xs text-text-secondary">{app.desc}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <Link
              href="/meetings"
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                pathname.startsWith("/meetings")
                  ? "bg-white/15 text-white"
                  : "text-white/85 hover:bg-white/10 hover:text-white"
              }`}
            >
              Meetings
            </Link>

            <Link
              href="/about"
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                pathname === "/about"
                  ? "bg-white/15 text-white"
                  : "text-white/85 hover:bg-white/10 hover:text-white"
              }`}
            >
              About
            </Link>

            <Link
              href="/contact"
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                pathname === "/contact"
                  ? "bg-white/15 text-white"
                  : "text-white/85 hover:bg-white/10 hover:text-white"
              }`}
            >
              Support
            </Link>
          </nav>
        </div>

        {/* Right: Zoom-style pills + auth + 9-dot launcher */}
        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/meetings"
            className="hidden sm:inline-flex items-center rounded-lg px-2.5 py-1.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
          >
            Host / Join
          </Link>

          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("profile")}
                aria-label="Account menu"
                aria-expanded={openMenu === "profile"}
                className="flex items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-2.5 transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-[#0B5CFF] text-xs font-semibold text-white">
                  {getInitials(user.name)}
                </span>
                <span className="hidden lg:inline text-sm font-medium text-white">
                  {user.name}
                </span>
                <ChevronDownIcon className="hidden sm:block h-4 w-4 text-white/75" />
              </button>

              {openMenu === "profile" && (
                <div
                  role="menu"
                  aria-label="User profile"
                  className="absolute right-0 mt-2 w-64 rounded-xl border border-border-default bg-surface-card p-2 text-text-primary shadow-xl"
                >
                  <div className="border-b border-border-default px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {user.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">
                      {user.email}
                    </p>
                  </div>

                  <div className="py-1">
                    <Link
                      href="/meetings"
                      role="menuitem"
                      onClick={() => setOpenMenu(null)}
                      className="flex w-full rounded-lg px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-page"
                    >
                      My Meetings
                    </Link>
                  </div>

                  <div className="border-t border-border-default pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="flex w-full rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white"
              >
                Sign In
              </Link>
              <Link
                href="/contact"
                className="hidden sm:inline-flex rounded-xl bg-[#EAF2FF] px-3.5 py-2 text-xs font-semibold text-[#00053D] transition-colors hover:bg-white"
              >
                Contact
              </Link>
              <Link
                href="/signup"
                className="rounded-xl bg-[#0B5CFF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#004AE0]"
              >
                Sign Up Free
              </Link>
            </div>
          )}

          {/* Nine-dot product menu */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => toggleMenu("apps")}
              aria-label="Product menu"
              aria-expanded={openMenu === "apps"}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              <NineDotIcon />
            </button>

            {openMenu === "apps" && (
              <div
                role="menu"
                aria-label="LINKUP apps"
                className="absolute right-0 mt-2 w-72 rounded-xl border border-border-default bg-surface-card p-3 text-text-primary shadow-xl"
              >
                <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  LINKUP Workspace
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {PRODUCT_APPS.map((app) => (
                    <Link
                      key={app.name}
                      href={app.href}
                      role="menuitem"
                      onClick={() => setOpenMenu(null)}
                      className="flex flex-col items-start rounded-lg p-2.5 text-left transition-colors hover:bg-surface-page"
                    >
                      <span className="flex w-full items-center justify-between text-sm font-medium text-text-primary">
                        {app.name}
                      </span>
                      <span className="mt-0.5 text-xs text-text-secondary">
                        {app.desc}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Mobile navigation toggle */}
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileNavOpen}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white/85 hover:bg-white/10 md:hidden"
          >
            {mobileNavOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileNavOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-white/10 bg-[#00053D] px-4 py-3 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {[
              { href: "/", label: "Home" },
              { href: "/meetings", label: "Meetings" },
              { href: "/about", label: "About" },
              { href: "/contact", label: "Support" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
