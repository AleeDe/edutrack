/**
 * QR payload format for student attendance cards.
 *
 *   EDUTRACK::<student_id>::<unique_code>::<secret>
 *
 * where secret = first 8 chars of sha256(student_id + SECRET).
 *
 * Scope of the check: this stops a hand-typed or mistyped code from being
 * accepted, and stops someone photocopying a card and editing the student id.
 * It is NOT a security boundary — the shared secret ships to the browser so
 * the scanner can validate offline, so anyone who can read the bundle can mint
 * a valid card. That trade is deliberate: the scanner must work on a phone
 * with a flaky connection, and the worst case is a student marking themselves
 * present, which the register tab makes visible anyway.
 */

export const QR_PREFIX = "EDUTRACK";

/**
 * Must be NEXT_PUBLIC_* so the client-side scanner can verify without a round
 * trip. Falls back to the documented default when unset.
 */
const SECRET =
  process.env.NEXT_PUBLIC_ATTENDANCE_QR_SECRET ??
  process.env.ATTENDANCE_QR_SECRET ??
  "EDUTRACK_SECRET_2026";

/** sha256 via Web Crypto — available in both the browser and Node 18+. */
async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The 8-char tamper check for a student id. */
export async function qrSecretFor(studentId: string): Promise<string> {
  const hash = await sha256Hex(`${studentId}${SECRET}`);
  return hash.slice(0, 8);
}

/** Builds the full payload encoded into a student's QR card. */
export async function buildQrPayload(
  studentId: string,
  uniqueCode: string
): Promise<string> {
  const secret = await qrSecretFor(studentId);
  return [QR_PREFIX, studentId, uniqueCode, secret].join("::");
}

export type QrParseResult =
  | { ok: true; studentId: string; uniqueCode: string }
  | { ok: false; error: string };

/**
 * Parses and verifies a scanned payload. Returns a reason on failure so the
 * scanner can tell a foreign QR code apart from a tampered EduTrack one.
 */
export async function parseQrPayload(raw: string): Promise<QrParseResult> {
  const parts = raw.trim().split("::");

  if (parts.length !== 4 || parts[0] !== QR_PREFIX) {
    return { ok: false, error: "Not an EduTrack QR code." };
  }

  const [, studentId, uniqueCode, secret] = parts;
  if (!studentId || !uniqueCode || !secret) {
    return { ok: false, error: "Invalid QR Code ❌" };
  }

  const expected = await qrSecretFor(studentId);
  // Length is fixed and the value is not a credential, so a plain compare is
  // fine here — there is no timing attack worth defending against.
  if (secret.toLowerCase() !== expected) {
    return { ok: false, error: "Invalid QR Code ❌" };
  }

  return { ok: true, studentId, uniqueCode };
}
