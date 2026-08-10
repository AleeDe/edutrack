import "server-only";

import { cookies } from "next/headers";

import { getScanToken } from "@/lib/env";
import { SCAN_COOKIE, tokenMatches } from "@/lib/scan-auth";

/**
 * The request-scoped half of the scan token check.
 *
 * Split from scan-auth.ts because that module is imported by middleware, which
 * runs on the Edge runtime where `next/headers` is unavailable. Everything
 * here is for Server Components and Server Actions only.
 */

/**
 * True when the current request may use the scanner, by the cookie the token
 * was exchanged for.
 *
 * Server Actions re-check this on every call rather than trusting the page
 * that rendered the button: a Server Action is a POST endpoint that can be
 * invoked directly, so page-level authorisation alone would not protect it.
 */
export function hasScanAccess(): boolean {
  if (!getScanToken()) return false;
  return tokenMatches(cookies().get(SCAN_COOKIE)?.value);
}
