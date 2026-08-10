/**
 * Central env access. Throws a readable error at first use rather than
 * failing deep inside a Supabase/fetch call with an opaque message.
 */

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Add it to .env.local — see README.md.`
    );
  }
  return value;
}

export const env = {
  get supabaseUrl() {
    return required(
      "NEXT_PUBLIC_SUPABASE_URL",
      process.env.NEXT_PUBLIC_SUPABASE_URL
    );
  },
  get supabaseAnonKey() {
    return required(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
  },
  get supabaseServiceKey() {
    return required(
      "SUPABASE_SERVICE_ROLE_KEY",
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
  },
};

/**
 * WhatsApp is optional: the app must run fine with Evolution unconfigured.
 * Returns null instead of throwing so callers can degrade gracefully.
 */
export function getEvolutionConfig(): {
  url: string;
  key: string;
  instance: string;
} | null {
  const url = process.env.EVOLUTION_API_URL;
  const key = process.env.EVOLUTION_API_KEY;
  const instance = process.env.EVOLUTION_INSTANCE_NAME;

  if (!url || !key || !instance) return null;

  return { url: url.replace(/\/+$/, ""), key, instance };
}

export const isWhatsAppConfigured = () => getEvolutionConfig() !== null;
