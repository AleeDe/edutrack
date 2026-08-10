import { getScanToken } from "@/lib/env";

/**
 * Login-free access to the attendance scanner.
 *
 * The operator opens /scan?k=<token> once and saves it to the phone's home
 * screen; the token is then exchanged for an httpOnly cookie so it stops
 * appearing in the address bar, browser history and any screenshot of the
 * device. Possession of the token is the whole credential — it is a bearer
 * secret, so it grants exactly one capability (mark attendance) and nothing
 * else. Every other route stays behind the admin session.
 *
 * Rotating ATTENDANCE_SCAN_TOKEN in the environment invalidates every issued
 * cookie at once, which is the revocation story if a link is ever forwarded.
 */

/** Name of the cookie that stands in for the token on later visits. */
export const SCAN_COOKIE = "edutrack_scan";

/** Query parameter carrying the token on the first visit. */
export const SCAN_TOKEN_PARAM = "k";

/**
 * A year. The point of this route is that the operator never signs in again,
 * so a short lifetime would defeat it. Revocation is by rotating the secret,
 * not by waiting for expiry.
 */
export const SCAN_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Compares in constant time so a network-timing observer can't recover the
 * token character by character.
 *
 * Hand-rolled rather than node:crypto's timingSafeEqual because this runs in
 * middleware on the Edge runtime, where node: imports are unavailable. The
 * loop always runs to the full length and accumulates differences with OR, so
 * it takes the same time whether the first character differs or the last.
 * Length is checked first and does leak, which is not useful against a token
 * of fixed generated length.
 */
export function tokenMatches(candidate: string | null | undefined): boolean {
  const expected = getScanToken();
  if (!expected || !candidate) return false;
  if (candidate.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Cookie options shared by the middleware that sets it.
 *
 * Note this module stays free of `next/headers`: middleware imports it and
 * runs on the Edge runtime, where that API doesn't exist. The request-scoped
 * check lives in scan-session.ts instead.
 */
export function scanCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    // Not readable from JavaScript, so an XSS bug can't exfiltrate it.
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SCAN_COOKIE_MAX_AGE,
  };
}
