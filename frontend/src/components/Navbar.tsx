"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDownIcon,
  CloseIcon,
  LinkupLogo,
  MenuIcon,
  NineDotIcon,
  SettingsIcon,
} from "@/components/Icons";
import { getCurrentUser, type User } from "@/lib/api";
import { getInitials } from "@/lib/format";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/meetings", label: "Meetings" },
] as const;

const PRODUCT_APPS = [
  { name: "Meetings", desc: "HD video & audio", badge: "Active" },
  { name: "Team Chat", desc: "Channels & DMs", badge: "Soon" },
  { name: "Schedule", desc: "Plan upcoming calls", badge: "Soon" },
  { name: "Recordings", desc: "Cloud & local clips", badge: "Soon" },
] as const;

type OpenMenu = "products" | "profile" | "settings" | null;

export function Navbar() {
  const pathname = usePathname();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((data) => {
        if (active) setUser(data);
      })
      .catch(() => {
        // Keep user null if backend is temporarily offline
      });
    return () => {
      active = false;
    };
  }, []);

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

  return (
    <header
      ref={navRef}
      className="sticky top-0 z-40 border-b border-border-default bg-surface-card"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Logo + Primary Navigation */}
        <div className="flex items-center gap-6 lg:gap-8">
          <Link
            href="/"
            className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
            onClick={() => setMobileNavOpen(false)}
          >
            <LinkupLogo />
          </Link>

          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1">
            {NAV_LINKS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-brand-blue/8 text-brand-blue"
                      : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: Product Launcher, Settings, Profile Dropdown, Mobile Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Nine-dot product menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("products")}
              aria-label="Product menu"
              aria-expanded={openMenu === "products"}
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${
                openMenu === "products"
                  ? "bg-surface-page text-brand-blue"
                  : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
              }`}
            >
              <NineDotIcon />
            </button>

            {openMenu === "products" && (
              <div
                role="menu"
                aria-label="LINKUP apps"
                className="absolute right-0 mt-2 w-72 rounded-xl border border-border-default bg-surface-card p-3 shadow-lg"
              >
                <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  LINKUP Workspace
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {PRODUCT_APPS.map((app) => (
                    <button
                      key={app.name}
                      type="button"
                      role="menuitem"
                      onClick={() => setOpenMenu(null)}
                      className="flex flex-col items-start rounded-lg p-2.5 text-left transition-colors hover:bg-surface-page"
                    >
                      <span className="flex w-full items-center justify-between text-sm font-medium text-text-primary">
                        {app.name}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            app.badge === "Active"
                              ? "bg-brand-blue/10 text-brand-blue"
                              : "bg-surface-page text-text-secondary"
                          }`}
                        >
                          {app.badge}
                        </span>
                      </span>
                      <span className="mt-0.5 text-xs text-text-secondary">
                        {app.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Settings icon */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("settings")}
              aria-label="Settings"
              aria-expanded={openMenu === "settings"}
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue ${
                openMenu === "settings"
                  ? "bg-surface-page text-brand-blue"
                  : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
              }`}
            >
              <SettingsIcon />
            </button>

            {openMenu === "settings" && (
              <div
                role="menu"
                aria-label="Quick settings"
                className="absolute right-0 mt-2 w-60 rounded-xl border border-border-default bg-surface-card p-2 shadow-lg"
              >
                <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Settings (Placeholder)
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm text-text-primary hover:bg-surface-page"
                >
                  <span>Audio &amp; Video</span>
                  <span className="text-xs text-text-secondary">Default</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm text-text-primary hover:bg-surface-page"
                >
                  <span>Virtual Background</span>
                  <span className="text-xs text-text-secondary">None</span>
                </button>
              </div>
            )}
          </div>

          {/* Profile avatar dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("profile")}
              aria-label="Account menu"
              aria-expanded={openMenu === "profile"}
              className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-surface-page focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
            >
              <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-brand-blue text-xs font-semibold text-white">
                {user ? getInitials(user.name) : "••"}
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-surface-card bg-emerald-500"
                />
              </span>
              <span className="hidden lg:inline text-sm font-medium text-text-primary">
                {user ? user.name : "Account"}
              </span>
              <ChevronDownIcon className="hidden sm:block h-4 w-4 text-text-secondary" />
            </button>

            {openMenu === "profile" && (
              <div
                role="menu"
                aria-label="User profile"
                className="absolute right-0 mt-2 w-64 rounded-xl border border-border-default bg-surface-card p-2 shadow-lg"
              >
                <div className="border-b border-border-default px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {user ? user.name : "Offline"}
                    </p>
                    <span className="shrink-0 rounded bg-brand-blue/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-blue">
                      Demo User
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-text-secondary">
                    {user ? user.email : "Backend unavailable"}
                  </p>
                </div>

                <div className="py-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="flex w-full rounded-lg px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-page"
                  >
                    My Profile
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="flex w-full rounded-lg px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-page"
                  >
                    Personal Meeting Room
                  </button>
                </div>

                <div className="border-t border-border-default pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="flex w-full rounded-lg px-3 py-2 text-left text-sm text-text-secondary hover:bg-surface-page hover:text-text-primary"
                  >
                    Sign Out (Demo)
                  </button>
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
            className="flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-page hover:text-text-primary md:hidden"
          >
            {mobileNavOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileNavOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-border-default bg-surface-card px-4 py-3 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-brand-blue/8 text-brand-blue"
                      : "text-text-secondary hover:bg-surface-page hover:text-text-primary"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
