import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { env } from "@/lib/env";

/**
 * Request-scoped client that carries the signed-in user's session.
 * Subject to RLS. Use for reads in Server Components.
 */
export function createSupabaseServerClient() {
  const cookieStore = cookies();

  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    global: {
      // See createSupabaseAdminClient — reads must never come from Next's
      // fetch cache, or a page can show pre-payment figures.
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // Middleware refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * Service-role client. Bypasses RLS — never import this into a Client
 * Component, and never return raw results from it to the browser unfiltered.
 * Used by Server Actions for writes.
 */
export function createSupabaseAdminClient() {
  return createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      // Next caches fetch() by default, which would let a page keep serving
      // payment figures from before the last write. Fee and invoice data must
      // always be read fresh.
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
}
