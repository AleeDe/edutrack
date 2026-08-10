import "server-only";

import {
  allocateSiblingDiscounts,
  discountRuleOf,
  manualDiscount,
  type DiscountInput,
} from "@/lib/sibling-discount-shared";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export {
  allocateSiblingDiscounts,
  discountRuleOf,
  type DiscountAllocation,
} from "@/lib/sibling-discount-shared";

const MEMBER_COLUMNS = "id, monthly_fee, discount, sibling_discount_amount";

/**
 * Recomputes and persists sibling discounts for one group. Call after any
 * change to membership, the percentage, or a member's fee.
 *
 * See sibling-discount-shared.ts for why the discount is written to
 * `students.discount` rather than `final_fee`.
 */
export async function recalculateGroup(groupId: string): Promise<void> {
  const supabase = createSupabaseAdminClient();

  const { data: group, error: groupError } = await supabase
    .from("siblings")
    .select("discount_type, discount_percentage, discount_amount")
    .eq("id", groupId)
    .single();

  if (groupError) throw new Error(groupError.message);

  const { data, error } = await supabase
    .from("students")
    .select(MEMBER_COLUMNS)
    .eq("sibling_group_id", groupId);

  if (error) throw new Error(error.message);

  const members = (data ?? []) as unknown as DiscountInput[];
  const allocations = allocateSiblingDiscounts(members, discountRuleOf(group));
  const byId = new Map(members.map((m) => [m.id, m]));

  for (const allocation of allocations) {
    const student = byId.get(allocation.student_id)!;
    const { error: updateError } = await supabase
      .from("students")
      .update({
        // discount = manual portion + newly computed sibling portion.
        discount: manualDiscount(student) + allocation.sibling_discount_amount,
        sibling_discount_amount: allocation.sibling_discount_amount,
      })
      .eq("id", allocation.student_id);

    if (updateError) throw new Error(updateError.message);
  }
}

/**
 * Strips the sibling discount from students leaving a group, restoring their
 * manual discount only.
 */
export async function clearSiblingDiscounts(
  studentIds: string[]
): Promise<void> {
  if (studentIds.length === 0) return;

  const supabase = createSupabaseAdminClient();

  const { data, error } = await supabase
    .from("students")
    .select(MEMBER_COLUMNS)
    .in("id", studentIds);

  if (error) throw new Error(error.message);

  for (const student of (data ?? []) as unknown as DiscountInput[]) {
    const { error: updateError } = await supabase
      .from("students")
      .update({
        discount: manualDiscount(student),
        sibling_discount_amount: 0,
      })
      .eq("id", student.id);

    if (updateError) throw new Error(updateError.message);
  }
}
