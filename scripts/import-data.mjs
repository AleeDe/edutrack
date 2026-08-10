/**
 * One-off import of historical coaching-center data into Supabase.
 *
 * Safe to re-run: students are matched on unique_code and fee records are
 * upserted on (student_id, month, year), so a second run updates rather than
 * duplicates.
 *
 *   node scripts/import-data.mjs            # import
 *   node scripts/import-data.mjs --dry-run  # validate only, no writes
 *
 * Data below was parsed from the historical Excel workbook. Sheets named
 * "Copy of …" are duplicates and were skipped, except "Copy of Feb 26", which
 * is the master roster (current students at their March-2026 fees).
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DRY_RUN = process.argv.includes("--dry-run");

// --------------------------------------------------------------------------
// Students. `fee` is the current monthly rate; class 0 means unknown.
// --------------------------------------------------------------------------

const ACTIVE_STUDENTS = [
  ["syaim", "4", 1000],
  ["Mohsin", "5", 1000],
  ["ahram", "6", 1300],
  ["Kumail", "7", 1500],
  ["Kashan", "7", 1500],
  ["Mansoor", "7", 1500],
  ["Sibtain", "7", 1500],
  ["Meesum", "7", 1500],
  ["feezan", "7", 1500],
  ["Ayyan", "8", 1500],
  ["Ismail", "9", 1700],
  ["Raza", "11", 2300],
  ["Ismail (2)", "10", 1700],
  ["mehdi", "11", 2300],
  ["abbas", "6", 1300],
  ["kashan bhia", "2", 800],
  ["mohd qasaim", "6", 1300],
  ["Mohsin (2)", "4", 1300],
  ["ashartar", "6", 1500],
  ["furqan", "12", 2500],
  ["shujat", "6", 1300],
];

const INACTIVE_STUDENTS = [
  ["husnain", "6", 1500],
  ["yasir", "4", 800],
  ["adal", "4", 900],
  ["amir", "12", 1500],
  ["waseem", "8", 1300],
  ["Abid", "7", 1000],
  ["Aman", "9", 1000],
  ["Arshad", "7", 800],
  ["Arshad Cutting", "8", 1000],
  ["Atif", "10", 1500],
  ["Azan", "5", 800],
  ["Fawad", "8", 1300],
  ["Haider", "5", 1000],
  ["Ismail Brother", "3", 500],
  ["Manihal", "7", 1000],
  ["minhal", "5", 1000],
  ["minhal bro", "8", 1300],
  ["Mohd AKbar", "4", 900],
  ["Mohd Hassan", "9", 1200],
  ["Mohd Shah", "9", 1500],
  ["Mota", "8", 1200],
  ["Muntazir", "8", 1300],
  ["New Ft", "8", 1200],
  ["Qasim", "10", 1500],
  ["Raza dost", "10", 1500],
  ["Raza Mota", "8", 1300],
  ["Sajad", "10", 1200],
  ["Saqlain", "10", 1000],
  ["shayan", "5", 800],
  ["Sohail", "6", 1000],
  ["Zeeshan", "9", 1500],
  ["faseer", "4", 1000],
  ["sad", "0", 1000],
  ["admissions 3", "8", 1500],
  ["Fur", "10", 1500],
  ["Raza (old May2024)", "9", 1000],
  ["ayyan (small)", "3", 800],
];

// --------------------------------------------------------------------------
// Fee records, oldest first. Rows are "name|amount_due|paid|pending".
// --------------------------------------------------------------------------

const SHEETS = [
  {
    month: "March",
    year: 2024,
    rows: `Ismail Brother|500|paid
Ayyan|800|pending
Mohd AKbar|700|paid
minhal|800|paid
Kashan|800|paid
Kumail|800|paid
Mansoor|750|paid
husnain|1000|paid
Ismail|750|paid
Arshad|700|pending
Sohail|1000|paid
Abid|1000|paid
Fawad|1000|paid
Zeeshan|1200|paid
Manihal|1000|paid
Mohd Shah|1200|paid
New Ft|1200|pending
Raza (old May2024)|1000|paid
Arshad Cutting|900|paid
Mota|1200|pending
Muntazir|1300|pending
Saqlain|1000|pending
Sajad|1200|paid
Mohd Hassan|1200|paid
Aman|1000|paid
Atif|1200|paid
Qasim|1500|paid`,
  },
  {
    month: "May",
    year: 2024,
    rows: `Ismail Brother|500|paid
Ayyan|800|paid
Mohd AKbar|700|paid
minhal|800|paid
Kashan|800|paid
Kumail|800|paid
Mansoor|750|paid
husnain|1000|paid
Ismail|750|paid
Arshad|700|paid
Sohail|1000|paid
Abid|1000|paid
Fawad|1000|paid
Raza (old May2024)|1000|paid
Manihal|1000|paid
Mohd Shah|1200|paid
shayan|800|paid
Arshad Cutting|900|pending
Mota|1200|pending
admissions 3|1500|pending
Saqlain|1000|paid
Sajad|1200|paid
Mohd Hassan|1200|paid
Aman|1000|paid
Atif|1200|paid
Qasim|1500|paid
ahram|800|pending
syaim|800|pending`,
  },
  {
    month: "September",
    year: 2024,
    rows: `syaim|800|pending
Mohsin|800|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|1000|paid
minhal|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|1000|paid
Abid|1000|paid
Fawad|1300|paid
minhal bro|1300|paid
Raza Mota|1300|pending
Raza|1500|paid
Saqlain|1500|paid
Sajad|1500|paid
Mohd Hassan|1500|paid
Qasim|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|paid
Meesum|1000|paid
Azan|1000|paid
Mohd Shah|1500|paid
Muntazir|1000|pending
Haider|1000|pending
Atif|1500|pending`,
  },
  {
    month: "October",
    year: 2024,
    rows: `syaim|800|paid
Mohsin|800|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|1000|paid
minhal|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|1000|paid
Abid|1000|paid
Fawad|1300|paid
minhal bro|1300|paid
Raza Mota|1300|paid
Raza|1500|paid
Saqlain|1500|paid
Sajad|1500|paid
Mohd Hassan|1500|paid
Qasim|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|paid
Meesum|1000|paid
Azan|1000|paid
Mohd Shah|1500|paid
Muntazir|1000|paid
Atif|1500|paid`,
  },
  {
    month: "November",
    year: 2024,
    rows: `syaim|800|pending
Mohsin|500|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|800|paid
minhal|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|800|paid
Abid|0|paid
minhal bro|1300|paid
Raza Mota|1300|paid
Raza|1500|paid
Saqlain|1000|paid
Sajad|1200|paid
Mohd Hassan|1200|paid
Qasim|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|paid
Meesum|1000|paid
Azan|800|paid
Mohd Shah|1500|paid
Muntazir|1000|paid
Atif|1500|paid
ayyan (small)|800|paid`,
  },
  {
    month: "January",
    year: 2025,
    rows: `syaim|800|paid
Mohsin|500|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|800|paid
minhal|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|800|paid
Abid|0|paid
minhal bro|1300|paid
Raza Mota|1300|paid
Raza|1500|paid
Saqlain|1000|paid
Sajad|1500|paid
Mohd Hassan|1500|paid
Qasim|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|paid
Meesum|1000|paid
Azan|800|paid
Mohd Shah|1500|paid
Muntazir|1000|paid
Atif|1500|paid
ayyan (small)|800|paid
Arshad Cutting|1000|paid
Muntazir|1500|paid
Zeeshan|1500|paid
Fur|1500|paid`,
  },
  {
    month: "March",
    year: 2025,
    rows: `syaim|800|paid
Mohsin|500|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|800|paid
minhal|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|800|paid
Abid|0|paid
minhal bro|1300|paid
Raza Mota|1300|paid
Raza|1500|paid
Saqlain|1000|paid
Sajad|1500|pending
Mohd Hassan|1500|paid
Qasim|1500|pending
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|paid
Meesum|1000|paid
Azan|800|pending
Mohd Shah|1500|paid
Muntazir|1000|paid
Atif|1500|pending
ayyan (small)|800|paid
Arshad Cutting|1000|pending
Zeeshan|1500|pending
Fur|1500|paid
husnain|1500|paid`,
  },
  {
    month: "April",
    year: 2025,
    rows: `syaim|800|paid
Mohsin|500|paid
Mohd AKbar|900|paid
Kumail|1000|paid
shayan|800|pending
minhal|1000|pending
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|800|paid
Abid|0|pending
minhal bro|1300|pending
Raza Mota|1300|paid
Raza|1500|paid
Saqlain|1000|pending
Qasim|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
furqan|1500|pending
Meesum|1000|pending
Mohd Shah|1500|pending
Muntazir|1000|paid
ayyan (small)|800|paid
Arshad Cutting|1000|paid
Fur|1500|paid
husnain|1500|paid`,
  },
  {
    month: "May",
    year: 2025,
    rows: `syaim|800|paid
Mohsin|500|paid
Mohd AKbar|900|paid
Kumail|1000|paid
Kashan|1000|paid
Mansoor|1000|paid
Sibtain|1000|paid
Ismail|1000|paid
Arshad|800|paid
Abid|0|paid
Raza Mota|1300|paid
Raza|1500|paid
mehdi|1500|paid
Ayyan|1000|paid
Meesum|1000|paid
Mohd Shah|1500|paid
Muntazir|1000|paid
ayyan (small)|800|paid
Arshad Cutting|1000|pending
husnain|1500|paid
Raza dost|1500|pending
waseem|1000|pending
mehdi|1000|paid
feezan|1000|paid
sad|1000|paid`,
  },
  {
    month: "August",
    year: 2025,
    rows: `syaim|1000|paid
Mohsin|1000|pending
ayyan (small)|1000|pending
Mohd AKbar|1000|paid
ahram|1000|paid
Kumail|1200|paid
Kashan|1200|paid
Mansoor|1200|pending
Sibtain|1200|paid
Meesum|1200|paid
husnain|1500|paid
feezan|1200|paid
Ayyan|1200|paid
Ismail|1300|pending
Raza|1800|pending
Muntazir|1300|paid
Ismail (2)|1000|paid
mehdi|1800|paid
yasir|1000|paid
faseer|1000|paid`,
  },
  {
    month: "September",
    year: 2025,
    rows: `syaim|800|paid
Mohsin|500|paid
ayyan (small)|800|paid
Mohd AKbar|1000|paid
ahram|0|paid
Kumail|1200|paid
Kashan|1200|paid
Mansoor|1200|paid
Sibtain|1200|paid
Meesum|1200|paid
husnain|0|paid
feezan|1200|paid
Ayyan|1200|paid
Ismail|1300|paid
Raza|1800|paid
Muntazir|1300|paid
Ismail (2)|1000|paid
mehdi|1800|paid
furqan|1800|pending
yasir|800|paid
waseem|1300|paid`,
  },
  {
    month: "November",
    year: 2025,
    rows: `syaim|800|pending
Mohsin|500|paid
Mohd AKbar|1000|paid
ahram|1000|paid
Kumail|1200|paid
Kashan|1200|paid
Mansoor|1200|paid
Sibtain|1200|paid
Meesum|1200|paid
husnain|1500|paid
feezan|1200|paid
Ayyan|1200|paid
Ismail|1300|paid
Raza|1800|paid
Ismail (2)|1000|paid
mehdi|1800|paid
abbas|1000|paid
yasir|800|paid
adal|900|paid
waseem|1300|paid
Mohsin (2)|1000|paid`,
  },
  {
    month: "December",
    year: 2025,
    rows: `syaim|800|pending
Mohsin|500|paid
Mohd AKbar|1000|paid
ahram|1000|paid
Kumail|1200|paid
Kashan|1200|paid
Mansoor|1200|paid
Sibtain|1200|paid
Meesum|1200|pending
husnain|1500|paid
feezan|1200|paid
Ayyan|1200|paid
Ismail|1300|paid
Raza|1800|paid
Ismail (2)|1000|paid
mehdi|1800|paid
abbas|1000|paid
yasir|800|paid
adal|900|paid
waseem|1300|paid
Mohsin (2)|1000|paid`,
  },
  {
    month: "February",
    year: 2026,
    rows: `syaim|800|pending
Mohsin|500|paid
ahram|1000|paid
Kumail|1200|pending
Kashan|1200|pending
Mansoor|1200|paid
Sibtain|1200|paid
Meesum|1200|pending
husnain|1500|paid
feezan|1200|paid
Ayyan|1200|paid
Ismail|1300|paid
Raza|1800|pending
Ismail (2)|1000|pending
mehdi|1800|paid
abbas|1000|paid
yasir|800|paid
adal|900|paid
furqan|1500|pending
amir|1500|pending
waseem|1300|paid
Mohsin (2)|1000|paid
shujat|1000|pending`,
  },
];

// --------------------------------------------------------------------------

const clean = (name) => name.toLowerCase().trim();

/** Placeholder paid_date — the sheets record no day, only the period. */
const paidDateFor = (year) => `${year}-01-01`;

function loadEnv() {
  const path = resolve(ROOT, ".env.local");
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    throw new Error(`Could not read ${path}. Is .env.local present?`);
  }

  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }

  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set in .env.local."
    );
  }
  return { url, key };
}

/**
 * Parses one sheet, merging rows that repeat a student within the same period.
 * The unique (student_id, month, year) constraint allows only one row, so a
 * plain upsert would silently drop the earlier amount.
 */
function parseSheet(sheet) {
  const byStudent = new Map();
  const merges = [];

  for (const line of sheet.rows.split("\n")) {
    const text = line.trim();
    if (!text) continue;

    const [rawName, rawAmount, rawStatus] = text.split("|");
    const key = clean(rawName);
    const amount = Number(rawAmount);
    const paid = rawStatus.trim() === "paid";

    if (!Number.isFinite(amount)) {
      throw new Error(`Bad amount "${rawAmount}" for ${rawName} in ${sheet.month} ${sheet.year}`);
    }

    const existing = byStudent.get(key);
    if (existing) {
      merges.push(
        `${rawName.trim()}: ${existing.amountDue} + ${amount} = ${existing.amountDue + amount}`
      );
      existing.amountDue += amount;
      existing.amountPaid += paid ? amount : 0;
    } else {
      byStudent.set(key, {
        name: rawName.trim(),
        amountDue: amount,
        amountPaid: paid ? amount : 0,
      });
    }
  }

  return { entries: [...byStudent.values()].map((e) => ({ ...e, key: clean(e.name) })), merges };
}

async function main() {
  const { url, key } = loadEnv();
  const db = createClient(url, key, { auth: { persistSession: false } });

  console.log(`EduTrack historical import${DRY_RUN ? " — DRY RUN (no writes)" : ""}`);
  console.log(`Target: ${url}\n`);

  // ---- validate before touching the database ----------------------------
  const roster = [
    ...ACTIVE_STUDENTS.map(([name, cls, fee]) => ({ name, cls, fee, active: true })),
    ...INACTIVE_STUDENTS.map(([name, cls, fee]) => ({ name, cls, fee, active: false })),
  ];

  const seen = new Set();
  for (const s of roster) {
    if (seen.has(clean(s.name))) throw new Error(`Duplicate student in roster: ${s.name}`);
    seen.add(clean(s.name));
  }

  const parsed = SHEETS.map((sheet) => ({ sheet, ...parseSheet(sheet) }));

  const unmatched = new Map();
  for (const { sheet, entries } of parsed) {
    for (const entry of entries) {
      if (!seen.has(entry.key)) {
        if (!unmatched.has(entry.name)) unmatched.set(entry.name, []);
        unmatched.get(entry.name).push(`${sheet.month} ${sheet.year}`);
      }
    }
  }

  if (unmatched.size > 0) {
    console.error("Fee rows reference students that are not in the roster:");
    for (const [name, periods] of unmatched) {
      console.error(`  - "${name}" (${periods.join(", ")})`);
    }
    console.error("\nAborting: every fee row must map to a student, or money goes missing.");
    process.exit(1);
  }
  console.log(`Validated ${roster.length} students and ${parsed.length} sheets — all names resolve.\n`);

  // ---- students ---------------------------------------------------------
  console.log("Inserting students...");
  const idByName = new Map();
  let inserted = 0;
  let updated = 0;

  for (const s of roster) {
    const row = {
      name: s.name,
      father_name: "—", // not present in the historical sheets
      class_name: s.cls === "0" ? "Unknown" : s.cls,
      monthly_fee: s.fee,
      discount: 0,
      active: s.active,
    };

    if (DRY_RUN) {
      idByName.set(clean(s.name), `dry-${clean(s.name)}`);
      inserted += 1;
      continue;
    }

    // Re-runnable: reuse the existing row when the student is already present.
    const { data: existing, error: findError } = await db
      .from("students")
      .select("id")
      .eq("name", s.name)
      .maybeSingle();

    if (findError) throw new Error(`Lookup failed for ${s.name}: ${findError.message}`);

    if (existing) {
      const { error } = await db.from("students").update(row).eq("id", existing.id);
      if (error) throw new Error(`Update failed for ${s.name}: ${error.message}`);
      idByName.set(clean(s.name), existing.id);
      updated += 1;
    } else {
      const { data, error } = await db.from("students").insert(row).select("id").single();
      if (error) throw new Error(`Insert failed for ${s.name}: ${error.message}`);
      idByName.set(clean(s.name), data.id);
      inserted += 1;
    }
  }

  console.log(
    `  ${inserted} inserted, ${updated} updated ` +
      `(${ACTIVE_STUDENTS.length} active, ${INACTIVE_STUDENTS.length} inactive)\n`
  );

  // ---- fee records ------------------------------------------------------
  let totalFees = 0;
  const allMerges = [];

  for (const { sheet, entries, merges } of parsed) {
    process.stdout.write(`Importing ${sheet.month} ${sheet.year}... `);

    for (const m of merges) {
      allMerges.push(`${sheet.month} ${sheet.year} — ${m}`);
    }

    const records = entries.map((entry) => ({
      student_id: idByName.get(entry.key),
      month: sheet.month,
      year: sheet.year,
      amount_due: entry.amountDue,
      amount_paid: entry.amountPaid,
      // status is derived by the fee_records_sync_status trigger.
      paid_date: entry.amountPaid > 0 ? paidDateFor(sheet.year) : null,
    }));

    if (DRY_RUN) {
      console.log(`${records.length} records (dry run)`);
      totalFees += records.length;
      continue;
    }

    const { data, error } = await db
      .from("fee_records")
      .upsert(records, { onConflict: "student_id,month,year" })
      .select("id");

    if (error) throw new Error(`${sheet.month} ${sheet.year} failed: ${error.message}`);

    console.log(`${data.length} records`);
    totalFees += data.length;
  }

  // ---- summary ----------------------------------------------------------
  console.log("\n" + "-".repeat(60));
  console.log("SUMMARY");
  console.log("-".repeat(60));
  console.log(`Students:     ${inserted} inserted, ${updated} updated, ${roster.length} total`);
  console.log(`Fee records:  ${totalFees} across ${SHEETS.length} months`);
  console.log(`Unmatched:    0 (validated before import)`);

  if (allMerges.length > 0) {
    console.log(
      `\nMerged ${allMerges.length} duplicate row(s) — the same student appeared\n` +
        "twice in one month, so the amounts were summed into a single record:"
    );
    for (const m of allMerges) console.log(`  - ${m}`);
  }

  if (!DRY_RUN) {
    const { count: studentCount } = await db
      .from("students")
      .select("*", { count: "exact", head: true });
    const { count: feeCount } = await db
      .from("fee_records")
      .select("*", { count: "exact", head: true });
    console.log(`\nVerified in database: ${studentCount} students, ${feeCount} fee records.`);
  }

  console.log("\nDone.");
}

main().catch((error) => {
  console.error(`\nImport failed: ${error.message}`);
  process.exit(1);
});
