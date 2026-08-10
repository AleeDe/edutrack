"use client";

import { usePathname } from "next/navigation";

import { Sidebar } from "@/components/sidebar";

/**
 * Wraps pages in the sidebar chrome — except /login, which is rendered
 * full-bleed because there's no session yet to navigate with.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // /login has no session to navigate with; /scan is reached by people who
  // only hold a scan token, so showing them app navigation they cannot open
  // would be misleading as well as a hint at what else exists.
  if (pathname === "/login" || pathname.startsWith("/scan")) {
    return <>{children}</>;
  }

  return (
    <>
      <Sidebar />
      {/* Left padding clears the fixed desktop sidebar. */}
      <div className="md:pl-64">
        {/* Tighter gutters on a phone — 16px each side of a 390px screen is
            8% of the width spent on nothing. safe-bottom keeps the last row
            clear of the home indicator. */}
        <main className="safe-bottom min-h-screen px-3 py-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </>
  );
}
