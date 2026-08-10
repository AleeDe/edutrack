#!/usr/bin/env node
/**
 * Re-applies sibling discounts to every existing group.
 *
 *   node scripts/recalculate-sibling-discounts.mjs
 *   node scripts/recalculate-sibling-discounts.mjs --dry-run
 *
 * Needed after a change to the discount rules, because groups only recalculate
 * when they're edited — stored allocations otherwise keep their old shape.
 * The current rule takes the discount off the family's combined fee once, then
 * splits it across the siblings in proportion to their fees.
 *
 * Idempotent. The discount column holds manual + sibling portions, and the
 * sibling portion is always recoverable from sibling_discount_amount, so
 * re-running never compounds a discount.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";

const DRY_RUN = process.argv.includes("--dry-run");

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

/**
 * The allocator is imported from the app rather than reimplemented here, so
 * the backfill can never drift from the rules the UI and server actions use.
 * Node strips the type annotations natively (>= 22.6); the module is pure and
 * imports nothing at runtime.
 */
const { allocateSiblingDiscounts, discountRuleOf, manualDiscount } =
  await import("../src/lib/sibling-discount-shared.ts");

async function main() {
  const { data: groups, error: groupError } = await supabase
    .from("siblings")
    .select("id, family_name, discount_type, discount_percentage, discount_amount");

  if (groupError) throw new Error(groupError.message);

  let changed = 0;

  for (const group of groups ?? []) {
    const { data: members, error } = await supabase
      .from("students")
      .select("id, name, monthly_fee, discount, sibling_discount_amount")
      .eq("sibling_group_id", group.id);

    if (error) throw new Error(error.message);

    const roster = members ?? [];
    const byId = new Map(roster.map((student) => [student.id, student]));
    const allocations = allocateSiblingDiscounts(roster, discountRuleOf(group));

    for (const { student_id, sibling_discount_amount } of allocations) {
      const student = byId.get(student_id);
      const previous = Number(student.sibling_discount_amount);
      if (previous === sibling_discount_amount) continue;

      changed += 1;
      console.log(
        `${group.family_name} · ${student.name}: ` +
          `${previous} -> ${sibling_discount_amount}`
      );

      if (DRY_RUN) continue;

      const { error: updateError } = await supabase
        .from("students")
        .update({
          discount: manualDiscount(student) + sibling_discount_amount,
          sibling_discount_amount,
        })
        .eq("id", student.id);

      if (updateError) throw new Error(updateError.message);
    }
  }

  console.log(
    DRY_RUN
      ? `\nDry run: ${changed} student(s) would change.`
      : `\nUpdated ${changed} student(s) across ${groups?.length ?? 0} group(s).`
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
