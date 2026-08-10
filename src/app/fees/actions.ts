"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { MONTHS, type ActionResult, type Student } from "@/lib/types";

function validPeriod(month: string, year: number): string | null {
  if (!MONTHS.includes(month as never)) return `Unknown month "${month}".`;
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    return "Year is out of range.";
  return null;
}

/**
 * Creates missing fee_records for every active student in the period, using
 * each student's final_fee as amount_due.
 *
 * Relies on the unique (student_id, month, year) constraint: `ignoreDuplicates`
 * makes this safely repeatable and never overwrites a recorded payment.
 */
export async function generateFeesForMonth(
  month: string,
  year: number
): Promise<ActionResult<{ created: number }>> {
  const invalid = validPeriod(month, year);
  if (invalid) return { ok: false, error: invalid };

  try {
    const supabase = createSupabaseAdminClient();

    const { data: students, error: studentsError } = await supabase
      .from("students")
      .select("id, final_fee")
      .eq("active", true);

    if (studentsError) return { ok: false, error: studentsError.message };

    const roster = (students ?? []) as Pick<Student, "id" | "final_fee">[];
    if (roster.length === 0) {
      return { ok: false, error: "There are no active students." };
    }

    const { data, error } = await supabase
      .from("fee_records")
      .upsert(
        roster.map((student) => ({
          student_id: student.id,
          month,
          year,
          // amount_due is generated from gross_fee less any monthly discount,
          // so the student's fee is written to gross_fee.
          gross_fee: Number(student.final_fee),
        })),
        { onConflict: "student_id,month,year", ignoreDuplicates: true }
      )
      .select("id");

    if (error) return { ok: false, error: error.message };

    revalidatePath("/fees");
    revalidatePath("/dashboard");
    revalidatePath("/reminders");
    return { ok: true, data: { created: data?.length ?? 0 } };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to generate fees.",
    };
  }
}

/**
 * Records a payment. `status` and `paid_date` are derived by the
 * fee_records_sync_status trigger, so they're deliberately not sent here.
 */
export async function recordPayment(
  feeId: string,
  amountPaid: number,
  notes?: string
): Promise<ActionResult> {
  if (!Number.isFinite(amountPaid) || amountPaid < 0) {
    return { ok: false, error: "Amount paid must be zero or more." };
  }

  try {
    const supabase = createSupabaseAdminClient();

    const { data: existing, error: fetchError } = await supabase
      .from("fee_records")
      .select("amount_due")
      .eq("id", feeId)
      .maybeSingle();

    if (fetchError) return { ok: false, error: fetchError.message };
    if (!existing) return { ok: false, error: "Fee record not found." };

    if (amountPaid > Number(existing.amount_due)) {
      return {
        ok: false,
        error: "Amount paid cannot exceed the amount due.",
      };
    }

    const { error } = await supabase
      .from("fee_records")
      .update({
        amount_paid: amountPaid,
        // Let the trigger re-stamp paid_date when a payment is reversed to 0.
        paid_date: amountPaid > 0 ? new Date().toISOString().slice(0, 10) : null,
        ...(notes !== undefined ? { notes: notes.trim() || null } : {}),
      })
      .eq("id", feeId);

    if (error) return { ok: false, error: error.message };

    revalidatePath("/fees");
    revalidatePath("/dashboard");
    revalidatePath("/invoices");
    revalidatePath("/reminders");
    revalidatePath("/reports");
    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to record payment.",
    };
  }
}

/**
 * Re-syncs `amount_due` on existing fee records to each student's current
 * `final_fee`.
 *
 * Generation uses `ignoreDuplicates`, so a record's amount is frozen the day
 * it's created. When a discount changes afterwards — a new sibling group, an
 * edited percentage — the already-generated records keep the stale figure and
 * the admin ends up collecting the wrong amount.
 *
 * Records with a payment against them are left alone: rewriting the amount due
 * under a recorded payment would silently change what a receipt meant. They're
 * reported back so the caller can flag them.
 */
export async function syncFeeAmounts(
  month: string,
  year: number
): Promise<
  ActionResult<{ updated: number; skippedWithPayments: number }>
> {
  const invalid = validPeriod(month, year);
  if (invalid) return { ok: false, error: invalid };

  try {
    const supabase = createSupabaseAdminClient();

    const { data: students, error: studentsError } = await supabase
      .from("students")
      .select("id, final_fee")
      .eq("active", true);

    if (studentsError) return { ok: false, error: studentsError.message };

    const feeByStudent = new Map(
      ((students ?? []) as Pick<Student, "id" | "final_fee">[]).map((s) => [
        s.id,
        Number(s.final_fee),
      ])
    );

    const { data: records, error: recordsError } = await supabase
      .from("fee_records")
      .select("id, student_id, gross_fee, amount_paid")
      .eq("month", month)
      .eq("year", year);

    if (recordsError) return { ok: false, error: recordsError.message };

    let updated = 0;
    let skippedWithPayments = 0;

    for (const record of records ?? []) {
      const target = feeByStudent.get(record.student_id);
      if (target === undefined) continue;
      // Compared against gross_fee, not amount_due: a one-off discount on this
      // month is a deliberate adjustment and must survive the sync.
      if (Number(record.gross_fee) === target) continue;

      if (Number(record.amount_paid) > 0) {
        skippedWithPayments += 1;
        continue;
      }

      const { error } = await supabase
        .from("fee_records")
        .update({ gross_fee: target })
        .eq("id", record.id);

      if (error) return { ok: false, error: error.message };
      updated += 1;
    }

    revalidatePath("/fees");
    revalidatePath("/dashboard");
    revalidatePath("/invoices");
    revalidatePath("/reminders");
    revalidatePath("/reports");
    return { ok: true, data: { updated, skippedWithPayments } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to sync fee amounts.",
    };
  }
}

/**
 * Settles a whole family's fees for the period in one go — the common case at
 * the counter, where a guardian pays for all their children together.
 *
 * Each record is set to its own amount_due, so siblings on different fees are
 * all settled correctly and the per-student figures stay accurate on the
 * invoice. Records already fully paid are skipped rather than rewritten, which
 * keeps their original paid_date intact.
 *
 * Partial failures are reported rather than rolled back: Supabase's REST API
 * has no multi-statement transaction, and a half-settled family is still
 * better than silently losing the payments that did land. The caller is told
 * exactly how many succeeded.
 */
export async function markFamilyPaid(
  feeIds: string[],
  notes?: string
): Promise<ActionResult<{ settled: number; skipped: number }>> {
  if (feeIds.length === 0) {
    return { ok: false, error: "No fee records to settle." };
  }

  try {
    const supabase = createSupabaseAdminClient();

    const { data: records, error: fetchError } = await supabase
      .from("fee_records")
      .select("id, amount_due, amount_paid")
      .in("id", feeIds);

    if (fetchError) return { ok: false, error: fetchError.message };
    if (!records || records.length === 0) {
      return { ok: false, error: "Fee records not found." };
    }

    const paidDate = new Date().toISOString().slice(0, 10);
    let settled = 0;
    let skipped = 0;

    for (const record of records) {
      const due = Number(record.amount_due);

      // Already square — leave the original payment date alone.
      if (Number(record.amount_paid) >= due) {
        skipped += 1;
        continue;
      }

      const { error } = await supabase
        .from("fee_records")
        .update({
          amount_paid: due,
          paid_date: due > 0 ? paidDate : null,
          ...(notes !== undefined ? { notes: notes.trim() || null } : {}),
        })
        .eq("id", record.id);

      if (error) {
        return {
          ok: false,
          error:
            settled > 0
              ? `Settled ${settled} of ${records.length}, then failed: ${error.message}`
              : error.message,
        };
      }

      settled += 1;
    }

    revalidatePath("/fees");
    revalidatePath("/dashboard");
    revalidatePath("/invoices");
    revalidatePath("/reminders");
    revalidatePath("/reports");
    return { ok: true, data: { settled, skipped } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to settle the family.",
    };
  }
}

/**
 * Applies (or clears) a one-off discount on a single month's fee record.
 *
 * This does not touch the student's standing fee, so next month reverts to the
 * normal amount on its own. `amount_due` is a generated column derived from
 * (gross_fee - monthly_discount), so it updates itself and can never disagree
 * with the discount.
 *
 * Pass 0 to remove a discount previously given.
 */
export async function setMonthlyDiscount(
  feeId: string,
  discount: number,
  reason?: string
): Promise<ActionResult> {
  if (!Number.isFinite(discount) || discount < 0) {
    return { ok: false, error: "Discount must be zero or more." };
  }

  try {
    const supabase = createSupabaseAdminClient();

    const { data: existing, error: fetchError } = await supabase
      .from("fee_records")
      .select("gross_fee, amount_paid")
      .eq("id", feeId)
      .maybeSingle();

    if (fetchError) return { ok: false, error: fetchError.message };
    if (!existing) return { ok: false, error: "Fee record not found." };

    const gross = Number(existing.gross_fee);
    if (discount > gross) {
      return {
        ok: false,
        error: `Discount cannot exceed the fee of ${gross}.`,
      };
    }

    // Discounting below what has already been taken would leave the student
    // overpaid with no way to represent the credit.
    const paid = Number(existing.amount_paid);
    if (paid > 0 && gross - discount < paid) {
      return {
        ok: false,
        error:
          `Rs. ${paid} has already been received. A discount this large would ` +
          `drop the amount due below what was paid — refund or adjust the ` +
          `payment first.`,
      };
    }

    const { error } = await supabase
      .from("fee_records")
      .update({
        monthly_discount: discount,
        // Clearing the discount clears its reason too, so a stale explanation
        // can't linger on a record that no longer has one.
        discount_reason: discount > 0 ? reason?.trim() || null : null,
      })
      .eq("id", feeId);

    if (error) return { ok: false, error: error.message };

    revalidatePath("/fees");
    revalidatePath("/dashboard");
    revalidatePath("/invoices");
    revalidatePath("/reminders");
    revalidatePath("/reports");
    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to apply the discount.",
    };
  }
}

export async function updateFeeNotes(
  feeId: string,
  notes: string
): Promise<ActionResult> {
  try {
    const supabase = createSupabaseAdminClient();
    const { error } = await supabase
      .from("fee_records")
      .update({ notes: notes.trim() || null })
      .eq("id", feeId);

    if (error) return { ok: false, error: error.message };

    revalidatePath("/fees");
    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to save notes.",
    };
  }
}
