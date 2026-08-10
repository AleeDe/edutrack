import type { Student } from "@/lib/types";

/**
 * Pure sibling-discount allocation — no I/O, so both the server actions and the
 * dialog's live preview run the exact same rules.
 *
 * Rules: the discount applies once to the family's combined fee, not to each
 * student separately. A "Rs. 300" group saves Rs. 300 in total however many
 * siblings it has; a "10%" group saves 10% of the family total.
 *
 * That family-level figure is then split across the students in proportion to
 * their fees, because `students.discount` is stored per-student. The split is
 * only a bookkeeping detail — the family pays the same either way — but it has
 * to sum back to the family discount exactly, so the rounding remainder is
 * given to the largest-fee student rather than being dropped.
 *
 * `students.final_fee` is a Postgres generated column, so the discount is
 * folded into `students.discount` instead of being written directly.
 * `sibling_discount_amount` records the group's share of that discount, which
 * keeps recalculation repeatable: the manual portion is always recoverable as
 * (discount - sibling_discount_amount), so re-running never compounds a
 * discount or wipes out an admin-entered one.
 */

export type DiscountInput = Pick<
  Student,
  "id" | "monthly_fee" | "discount" | "sibling_discount_amount"
>;

export interface DiscountAllocation {
  student_id: string;
  /** Fee before the sibling discount (monthly fee less manual discount). */
  base_fee: number;
  sibling_discount_amount: number;
  /** What final_fee becomes once written. */
  final_fee: number;
  /** True for the highest-fee student in the group. Presentational only —
   *  every member is discounted the same way. */
  is_full_price: boolean;
}

/** The admin-entered discount, with any sibling component stripped out. */
export function manualDiscount(
  student: Pick<Student, "discount" | "sibling_discount_amount">
): number {
  return Math.max(
    Number(student.discount) - Number(student.sibling_discount_amount),
    0
  );
}

/** The fee the ranking is based on: monthly fee less the manual discount. */
export function baseFee(
  student: Pick<Student, "monthly_fee" | "discount" | "sibling_discount_amount">
): number {
  return Math.max(Number(student.monthly_fee) - manualDiscount(student), 0);
}

export type DiscountType = "percentage" | "fixed";

export interface DiscountRule {
  type: DiscountType;
  /** Used when type is "percentage". */
  percentage: number;
  /** Rupees off the family total; used when type is "fixed". */
  amount: number;
}

/** Rupees carry two decimals; float arithmetic does not. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function allocateSiblingDiscounts(
  students: DiscountInput[],
  rule: DiscountRule
): DiscountAllocation[] {
  // Highest fee first. Ties break on id so the result is deterministic.
  const ranked = [...students].sort((a, b) => {
    const diff = baseFee(b) - baseFee(a);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const bases = ranked.map(baseFee);
  const familyTotal = bases.reduce((sum, base) => sum + base, 0);

  // A lone student in a group has no sibling to be discounted against.
  const isGrouped = ranked.length >= 2;

  let familyDiscount = 0;
  if (isGrouped) {
    if (rule.type === "fixed") {
      // A fixed amount larger than the family total would push the payable
      // figure negative, so it's capped at the total itself.
      familyDiscount = Math.min(
        Math.max(Number(rule.amount) || 0, 0),
        familyTotal
      );
    } else {
      const pct = Math.min(Math.max(Number(rule.percentage) || 0, 0), 100);
      familyDiscount = round2((familyTotal * pct) / 100);
    }
  }

  // Split the family discount across students in proportion to their fees,
  // capping each share at that student's own fee so no final_fee goes negative.
  const shares =
    familyDiscount === 0 || familyTotal === 0
      ? bases.map(() => 0)
      : bases.map((base) =>
          Math.min(round2((familyDiscount * base) / familyTotal), base)
        );

  // Per-student rounding and the caps leave the shares a few paisa off the
  // family discount in either direction. Correct the drift against whoever has
  // room to absorb it, largest fee first (ranked is descending), so the parts
  // sum back to familyDiscount exactly.
  let drift = round2(
    familyDiscount - shares.reduce((sum, share) => sum + share, 0)
  );
  for (let index = 0; index < shares.length && drift !== 0; index += 1) {
    // Room to give more (drift > 0) is capped by the fee; room to take back
    // (drift < 0) is capped by what this student was already allocated.
    const room = drift > 0 ? round2(bases[index] - shares[index]) : shares[index];
    if (room <= 0) continue;

    const adjustment = Math.sign(drift) * Math.min(room, Math.abs(drift));
    shares[index] = round2(shares[index] + adjustment);
    drift = round2(drift - adjustment);
  }

  return ranked.map((student, index) => {
    const base = bases[index];
    const discount = Math.min(Math.max(shares[index], 0), base);

    return {
      student_id: student.id,
      base_fee: base,
      sibling_discount_amount: discount,
      final_fee: Math.max(base - discount, 0),
      is_full_price: index === 0,
    };
  });
}

/** Reads the rule off a sibling group row. */
export function discountRuleOf(group: {
  discount_type?: string | null;
  discount_percentage: number;
  discount_amount?: number | null;
}): DiscountRule {
  return {
    type: group.discount_type === "fixed" ? "fixed" : "percentage",
    percentage: Number(group.discount_percentage ?? 0),
    amount: Number(group.discount_amount ?? 0),
  };
}

/** Human-readable form of the rule, e.g. "10%" or "Rs. 300". */
export function formatDiscountRule(rule: DiscountRule): string {
  return rule.type === "fixed"
    ? `Rs. ${Number(rule.amount).toLocaleString("en-PK", {
        maximumFractionDigits: 0,
      })}`
    : `${Number(rule.percentage)}%`;
}
