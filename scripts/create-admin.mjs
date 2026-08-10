#!/usr/bin/env node
/**
 * Creates (or repairs) the single EduTrack administrator account.
 *
 *   node scripts/create-admin.mjs
 *
 * Idempotent: if the user already exists, the password is reset and the email
 * confirmed rather than erroring out. Needs SUPABASE_SERVICE_ROLE_KEY.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";

const ADMIN_EMAIL = "admin@edutrack.com";
const ADMIN_PASSWORD = "EduTrack@2026";

/** Minimal .env.local loader — avoids adding a dotenv dependency. */
function loadEnvLocal() {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const [, key, value] = match;
      if (!process.env[key]) {
        process.env[key] = value.trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // No .env.local — rely on the real environment.
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. " +
      "Add them to .env.local."
  );
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Auth admin has no get-by-email, so page through the user list. */
async function findByEmail(email) {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw new Error(error.message);

    const hit = data.users.find(
      (user) => user.email?.toLowerCase() === email.toLowerCase()
    );
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function main() {
  const existing = await findByEmail(ADMIN_EMAIL);

  if (existing) {
    const { error } = await supabase.auth.admin.updateUserById(existing.id, {
      password: ADMIN_PASSWORD,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);

    console.log(`Admin already existed — password reset and email confirmed.`);
    console.log(`  id:    ${existing.id}`);
    console.log(`  email: ${ADMIN_EMAIL}`);
    return;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    email_confirm: true,
    user_metadata: { role: "admin" },
  });
  if (error) throw new Error(error.message);

  console.log("Admin user created.");
  console.log(`  id:    ${data.user.id}`);
  console.log(`  email: ${ADMIN_EMAIL}`);
}

main().catch((error) => {
  console.error(`Failed to create admin: ${error.message}`);
  process.exit(1);
});
