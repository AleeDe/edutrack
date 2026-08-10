"use client";

import {
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Users,
  UsersRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { SignOutButton } from "@/components/sign-out-button";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Rendered indented under the parent, revealed when the section is active. */
  children?: { href: string; label: string }[];
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/students", label: "Students", icon: Users },
  { href: "/schools", label: "Schools", icon: Building2 },
  { href: "/siblings", label: "Siblings", icon: UsersRound },
  {
    href: "/attendance",
    label: "Attendance",
    icon: ClipboardCheck,
    children: [
      { href: "/scan", label: "Open Scanner" },
      { href: "/attendance", label: "Mark Attendance" },
      { href: "/attendance/report", label: "Weekly Report" },
      { href: "/attendance/alerts", label: "Alerts" },
    ],
  },
  { href: "/schedule", label: "Schedule", icon: CalendarClock },
  { href: "/fees", label: "Fees", icon: Wallet },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/reminders", label: "Reminders", icon: MessageSquare },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // The page behind a drawer must not scroll, or a swipe over the scrim moves
  // the content the user is trying to come back to.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // A route change means the user has arrived; the drawer has served its
  // purpose and should not survive into the new page.
  useEffect(() => setOpen(false), [pathname]);

  const nav = (
    <nav className="flex flex-col gap-1 px-3">
      {NAV_ITEMS.map((item) => {
        // Match nested routes too, e.g. /students/[id]. A child is also
        // checked explicitly, because /scan belongs to the Attendance section
        // without sitting under its path.
        const inSection =
          pathname === item.href ||
          pathname.startsWith(`${item.href}/`) ||
          (item.children?.some((c) => c.href === pathname) ?? false);
        const Icon = item.icon;

        // A parent with children highlights the section but only reads as
        // "selected" when one of its own children isn't the exact match.
        const active = item.children
          ? inSection && !item.children.some((c) => c.href === pathname)
          : inSection;

        return (
          <div key={item.href}>
            <Link
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                // py-2.5 on mobile clears the 44px touch minimum; md tightens
                // it back to the denser desktop rhythm.
                "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors md:py-2",
                active
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </Link>

            {/* Sub-items appear only inside their section, keeping the
                collapsed sidebar short. */}
            {item.children && inSection && (
              <div className="mt-1 space-y-1 border-l border-slate-800 pl-3 ml-5">
                {item.children.map((child) => (
                  <Link
                    key={child.href}
                    href={child.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "block rounded-md px-3 py-2.5 text-sm transition-colors md:py-1.5",
                      pathname === child.href
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                    )}
                  >
                    {child.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-2 px-6 py-5">
      <GraduationCap className="h-6 w-6 text-blue-400" />
      <span className="text-lg font-semibold tracking-tight text-white">
        EduTrack
      </span>
    </div>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-3 md:hidden no-print">
        <div className="flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-blue-400" />
          <span className="font-semibold text-white">EduTrack</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close navigation" : "Open navigation"}
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile drawer.
          It overlays rather than pushing the page down: the old inline panel
          shoved the content out of view, so opening the menu lost the user's
          place and closing it dumped them somewhere unexpected. A drawer keeps
          the page underneath stable, and the scrim gives an obvious, forgiving
          way out. */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden no-print">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-slate-950/60"
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col overflow-y-auto bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between px-4 py-4">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-blue-400" />
                <span className="font-semibold text-white">EduTrack</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="flex h-10 w-10 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            <div className="safe-bottom mt-auto px-3 pt-4">
              <SignOutButton />
            </div>
          </div>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-slate-800 bg-slate-900 md:flex no-print">
        {brand}
        {nav}
        <div className="mt-auto px-3 pb-4 pt-4">
          <SignOutButton />
          <div className="px-3 pt-3 text-xs text-slate-500">
            Coaching Center Manager
          </div>
        </div>
      </aside>
    </>
  );
}
