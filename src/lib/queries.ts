import "server-only";

import { currentPeriod } from "@/lib/format";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  MONTHS,
  type FeeRecord,
  type FeeRow,
  type Month,
  type Student,
} from "@/lib/types";

/** Reads month/year from search params, falling back to the current period. */
export function resolvePeriod(params: {
  month?: string;
  year?: string;
}): { month: Month; year: number } {
  const fallback = currentPeriod();

  const month = MONTHS.includes(params.month as never)
    ? (params.month as Month)
    : fallback.month;

  const parsedYear = Number(params.year);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : fallback.year;

  return { month, year };
}

export interface FeeSummary {
  totalDue: number;
  totalCollected: number;
  totalPending: number;
  paidCount: number;
  partialCount: number;
  pendingCount: number;
}

export function summarise(rows: FeeRow[]): FeeSummary {
  const summary: FeeSummary = {
    totalDue: 0,
    totalCollected: 0,
    totalPending: 0,
    paidCount: 0,
    partialCount: 0,
    pendingCount: 0,
  };

  for (const row of rows) {
    // Students without a generated record still owe their final_fee — counting
    // it keeps "Total Due" honest before fees are generated.
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);

    summary.totalDue += due;
    summary.totalCollected += paid;
    summary.totalPending += Math.max(due - paid, 0);

    // Zero-due (fully discounted) students count as settled, matching the
    // fee_records_sync_status trigger.
    const status = due <= 0 ? "paid" : row.fee?.status ?? "pending";
    if (status === "paid") summary.paidCount += 1;
    else if (status === "partial") summary.partialCount += 1;
    else summary.pendingCount += 1;
  }

  return summary;
}

/**
 * Every active student joined to their fee record for the period (null when
 * fees haven't been generated yet).
 */
export async function getFeeRowsForPeriod(
  month: string,
  year: number
): Promise<{ rows: FeeRow[]; error?: string }> {
  const supabase = createSupabaseAdminClient();

  const [studentsResult, feesResult] = await Promise.all([
    supabase
      .from("students")
      .select("*")
      .eq("active", true)
      .order("class_name")
      .order("name"),
    supabase.from("fee_records").select("*").eq("month", month).eq("year", year),
  ]);

  if (studentsResult.error) return { rows: [], error: studentsResult.error.message };
  if (feesResult.error) return { rows: [], error: feesResult.error.message };

  const fees = (feesResult.data ?? []) as FeeRecord[];
  const byStudent = new Map(fees.map((fee) => [fee.student_id, fee]));

  const rows = ((studentsResult.data ?? []) as Student[]).map((student) => ({
    ...student,
    fee: byStudent.get(student.id) ?? null,
  }));

  return { rows };
}
