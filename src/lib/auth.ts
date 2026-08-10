/**
 * The single administrator account. Must match the email hard-coded in the
 * RLS policy (public.is_edutrack_admin) — changing it here alone is not enough.
 */
export const ADMIN_EMAIL = "admin@edutrack.com";

export function isAdminEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === ADMIN_EMAIL;
}
