#!/usr/bin/env node
/**
 * Verifies the attendance migration landed, and reports what is missing.
 *
 *   node scripts/verify-attendance-schema.mjs
 *
 * Read-only. Uses the service-role key over PostgREST, so it needs no database
 * password — unlike `supabase db push`, which applies the migration itself.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";

/** Minimal .env.local loader — matches the other scripts in this folder. */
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
    // Falls through to the missing-variable check below.
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local."
  );
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TABLES = ["class_schedule", "schedule_overrides", "attendance"];

let missing = 0;

for (const table of TABLES) {
  // A HEAD request can come back clean for a table PostgREST doesn't know
  // about, so ask for a row: a missing table surfaces as PGRST205 here.
  const { error, count } = await supabase
    .from(table)
    .select("*", { count: "exact" })
    .limit(1);

  if (error) {
    missing += 1;
    console.log(`  ✗ ${table.padEnd(20)} missing — ${error.message}`);
  } else {
    console.log(`  ✓ ${table.padEnd(20)} present (${count ?? 0} rows)`);
  }
}

if (missing > 0) {
  console.log(
    "\nThe attendance migration has not been applied yet. Run:\n" +
      "  npx supabase db push --linked\n" +
      "If it asks for a password, set it first:\n" +
      "  $env:SUPABASE_DB_PASSWORD = '<your database password>'\n" +
      "Or paste supabase/migrations/20260808000001_add_attendance.sql into the\n" +
      "Supabase dashboard SQL editor and run it there."
  );
  process.exit(1);
}

// The seeded timetable is what the whole system reads as its default.
const { data: schedule } = await supabase
  .from("class_schedule")
  .select("day_of_week, start_time, end_time, is_active");

if (schedule?.length) {
  console.log("\nWeekly schedule:");
  const order = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];
  for (const day of schedule.sort(
    (a, b) => order.indexOf(a.day_of_week) - order.indexOf(b.day_of_week)
  )) {
    const timing = day.is_active
      ? `${day.start_time.slice(0, 5)} – ${day.end_time.slice(0, 5)}`
      : "OFF";
    console.log(`  ${day.day_of_week.padEnd(10)} ${timing}`);
  }
} else {
  console.log("\nWarning: class_schedule exists but is empty — re-run the migration.");
}

console.log("\nAttendance schema is ready.");
