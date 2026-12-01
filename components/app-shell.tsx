"use client";

import {
  Activity,
  BarChart3,
  BicepsFlexed,
  CalendarRange,
  ChevronDown,
  Dumbbell,
  Gauge,
  House,
  Menu,
  LoaderCircle,
  Moon,
  Settings,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Brand } from "@/components/brand";
import type { Viewer } from "@/lib/auth";
import { SignOutButton } from "@/components/sign-out-button";
import { displayWeight } from "@/lib/units";

const navigation = [
  { label: "Overview", href: "/dashboard", icon: Gauge },
  { label: "Today’s workout", href: "/workout/today", icon: Dumbbell },
  { label: "Workout plan", href: "/plan", icon: CalendarRange },
  { label: "Progress", href: "/progress", icon: BarChart3 },
  { label: "Settings", href: "/settings", icon: Settings },
];

const mobileNavigation = [
  { label: "Home", href: "/dashboard", icon: House },
  { label: "Workout", href: "/workout/today", icon: BicepsFlexed },
  { label: "Plan", href: "/plan", icon: CalendarRange },
  { label: "Progress", href: "/progress", icon: Activity },
  { label: "Profile", href: "/settings", icon: UserRound },
];

function isCurrent(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
  if (href === "/workout/today") return pathname.startsWith("/workout/");
  return pathname.startsWith(href);
}

function NavigationPending() {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle size={14} className="navigation-pending" aria-label="Loading" /> : null;
}

export function AppShell({
  children,
  viewer,
}: {
  children: React.ReactNode;
  viewer: Viewer;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window === "undefined") return "dark";
    return localStorage.getItem("repforge-theme") === "light" ? "light" : "dark";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    localStorage.setItem("repforge-theme", nextTheme);
  };
  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  })
    .format(new Date())
    .toUpperCase();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <Brand />
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="side-label">TRAINING</span>
          {navigation.slice(0, 3).map((item) => (
            <Link
              className={`side-link ${isCurrent(pathname, item.href) ? "active" : ""}`}
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
              key={item.href}
            >
              <item.icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              <NavigationPending />
            </Link>
          ))}
          <span className="side-label side-label-spaced">INSIGHTS</span>
          {navigation.slice(3, 4).map((item) => (
            <Link
              className={`side-link ${isCurrent(pathname, item.href) ? "active" : ""}`}
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
              key={item.href}
            >
              <item.icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              <NavigationPending />
            </Link>
          ))}
          <span className="side-label side-label-spaced">ACCOUNT</span>
          {navigation.slice(4).map((item) => (
            <Link
              className={`side-link ${isCurrent(pathname, item.href) ? "active" : ""}`}
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
              key={item.href}
            >
              <item.icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              <NavigationPending />
            </Link>
          ))}
        </nav>
        <Link className="sidebar-user" href="/settings">
          <span className="avatar">{viewer.initials}</span>
          <span>
            <strong>{viewer.name}</strong>
            <small>
              {viewer.currentWeightKg
                ? `${viewer.experienceLevel} · ${displayWeight(viewer.currentWeightKg, viewer.units)}`
                : viewer.experienceLevel}
            </small>
          </span>
          <ChevronDown size={15} />
        </Link>
      </aside>

      <header className="mobile-header">
        <Brand />
        <div className="mobile-header-actions">
          <button
            className="icon-button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
        </div>
      </header>

      <div className="app-column">
        <header className="topbar">
          <div>
            <p className="eyebrow">{todayLabel}</p>
            <strong>Make today count.</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="icon-button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="topbar-divider" />
            <div className="topbar-user">
              <span className="avatar">{viewer.initials}</span>
              <span>
                <strong>{viewer.name}</strong>
                <small>{viewer.experienceLevel}</small>
              </span>
              <SignOutButton iconOnly />
            </div>
          </div>
        </header>

        <main className="app-main">
          {children}
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {mobileNavigation.map((item) => (
          <Link
            className={isCurrent(pathname, item.href) ? "active" : ""}
            href={item.href}
            aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
            key={item.href}
          >
            <item.icon size={20} strokeWidth={1.9} />
            <span>{item.label}</span>
            <NavigationPending />
          </Link>
        ))}
      </nav>

      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.button
              className="drawer-backdrop"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.aside
              className="mobile-drawer"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 280 }}
            >
              <div className="drawer-header">
                <Brand />
                <button
                  className="icon-button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                >
                  <X size={20} />
                </button>
              </div>
              <nav>
                {navigation.map((item) => (
                  <Link
                    className={isCurrent(pathname, item.href) ? "active" : ""}
                    href={item.href}
                    aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    key={item.href}
                  >
                    <item.icon size={19} />
                    {item.label}
                    <NavigationPending />
                  </Link>
                ))}
              </nav>
              <div className="drawer-actions">
                <button className="button button-secondary" onClick={toggleTheme}>
                  {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                  {theme === "dark" ? "Light mode" : "Dark mode"}
                </button>
                <SignOutButton />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
