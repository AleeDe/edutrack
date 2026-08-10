import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { isAdminEmail } from "@/lib/auth";
import { env } from "@/lib/env";
import { hasScanAccess } from "@/lib/scan-session";

/**
 * Authorises an attendance write.
 *
 * Server Actions are ordinary POST endpoints: anyone who knows the action id
 * can invoke one directly, whether or not they ever loaded the page that
 * renders its button. Middleware guards navigation, not action invocation, so
 * the check has to be repeated here or the public /scan route would widen into
 * an unauthenticated write endpoint for the whole database.
 *
 * Two identities may mark attendance, and no others:
 *   - the signed-in administrator, from the app itself;
 *   - a holder of the scan token, from the login-free scanner.
 */
export async function requireMarkAccess(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  // Cheapest check first, and the common case on the scanner route.
  if (hasScanAccess()) return { ok: true };

  return requireAdmin();
}

/**
 * Authorises everything the scan token must NOT reach.
 *
 * The token's capability is deliberately narrow: mark a student in or out.
 * Editing the register by hand, overriding a status and deleting a row are
 * administrative operations, so they require the real session even when the
 * caller holds a valid token.
 */
export async function requireAdmin(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const cookieStore = cookies();
  const supabase = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      // Read-only: a Server Action must not refresh the session here, and
      // middleware already does it on every navigation.
      setAll() {},
    },
  });

  // getUser() revalidates against Auth; getSession() would trust the cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user && isAdminEmail(user.email)) return { ok: true };

  return { ok: false, error: "Not authorised to mark attendance." };
}
