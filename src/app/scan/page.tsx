import { ShieldAlert } from "lucide-react";

import { getScanToken } from "@/lib/env";
import { hasScanAccess } from "@/lib/scan-session";

import { ScanStation } from "./scan-station";

// The token cookie is read per request, and attendance is inherently live.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Scan Attendance — EduTrack",
};

/**
 * The login-free attendance scanner.
 *
 * Reached at /scan?k=<token>; middleware swaps the token for an httpOnly
 * cookie and redirects here clean, so the saved home-screen shortcut keeps
 * working without ever showing a login form.
 *
 * Middleware already refuses unauthorised requests, sending them to /login.
 * The check is repeated here because a page must not depend on middleware for
 * its own authorisation — a matcher change or a direct render would otherwise
 * silently expose it.
 */
export default function ScanPage() {
  if (!getScanToken() || !hasScanAccess()) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <div className="max-w-sm space-y-3 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-slate-500" />
          <h1 className="text-lg font-semibold text-white">
            Scanner not available
          </h1>
          <p className="text-sm text-slate-400">
            This link is invalid or has been revoked. Ask the administrator for
            a current scanner link.
          </p>
        </div>
      </main>
    );
  }

  return <ScanStation />;
}
