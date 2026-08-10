"use server";

import { revalidatePath } from "next/cache";

import {
  clearSiblingDiscounts,
  recalculateGroup,
} from "@/lib/sibling-discount";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { ActionResult, SiblingGroup } from "@/lib/types";

export interface SiblingGroupInput {
  family_name: string;
  discount_type: "percentage" | "fixed";
  discount_percentage: number;
  discount_amount: number;
  student_ids: string[];
}

function validate(input: SiblingGroupInput): string | null {
  if (!input.family_name.trim()) return "Family name is required.";

  if (input.discount_type === "fixed") {
    if (!Number.isFinite(input.discount_amount) || input.discount_amount < 0) {
      return "Discount amount must be zero or more.";
    }
  } else if (
    !Number.isFinite(input.discount_percentage) ||
    input.discount_percentage < 0 ||
    input.discount_percentage > 100
  ) {
    return "Discount must be between 0 and 100 percent.";
  }

  if (input.student_ids.length < 2) {
    return "A sibling group needs at least 2 students.";
  }
  return null;
}

/** Only the field matching the chosen type is stored; the other resets to 0. */
function toGroupRow(input: SiblingGroupInput) {
  const isFixed = input.discount_type === "fixed";
  return {
    family_name: input.family_name.trim(),
    discount_type: input.discount_type,
    discount_percentage: isFixed ? 0 : input.discount_percentage,
    discount_amount: isFixed ? input.discount_amount : 0,
  };
}

function revalidateAll(id?: string) {
  revalidatePath("/siblings");
  revalidatePath("/students");
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/students/${id}`);
}

export async function createSiblingGroup(
  input: SiblingGroupInput
): Promise<ActionResult<SiblingGroup>> {
  const invalid = validate(input);
  if (invalid) return { ok: false, error: invalid };

  try {
    const supabase = createSupabaseAdminClient();

    const { data, error } = await supabase
      .from("siblings")
      .insert(toGroupRow(input))
      .select()
      .single();

    if (error) return { ok: false, error: error.message };

    const group = data as SiblingGroup;

    // Students moving in from another group keep that group's stale discount
    // until recalculated, so clear first.
    await clearSiblingDiscounts(input.student_ids);

    const { error: assignError } = await supabase
      .from("students")
      .update({ sibling_group_id: group.id })
      .in("id", input.student_ids);

    if (assignError) return { ok: false, error: assignError.message };

    await recalculateGroup(group.id);

    revalidateAll();
    return { ok: true, data: group };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to create the group.",
    };
  }
}

export async function updateSiblingGroup(
  id: string,
  input: SiblingGroupInput
): Promise<ActionResult<SiblingGroup>> {
  const invalid = validate(input);
  if (invalid) return { ok: false, error: invalid };

  try {
    const supabase = createSupabaseAdminClient();

    const { data, error } = await supabase
      .from("siblings")
      .update(toGroupRow(input))
      .eq("id", id)
      .select()
      .single();

    if (error) return { ok: false, error: error.message };

    const { data: currentRows, error: currentError } = await supabase
      .from("students")
      .select("id")
      .eq("sibling_group_id", id);

    if (currentError) return { ok: false, error: currentError.message };

    const current = ((currentRows ?? []) as { id: string }[]).map((s) => s.id);
    const removed = current.filter((sid) => !input.student_ids.includes(sid));
    const added = input.student_ids.filter((sid) => !current.includes(sid));

    if (removed.length > 0) {
      const { error: detachError } = await supabase
        .from("students")
        .update({ sibling_group_id: null })
        .in("id", removed);
      if (detachError) return { ok: false, error: detachError.message };

      await clearSiblingDiscounts(removed);
    }

    if (added.length > 0) {
      await clearSiblingDiscounts(added);
      const { error: attachError } = await supabase
        .from("students")
        .update({ sibling_group_id: id })
        .in("id", added);
      if (attachError) return { ok: false, error: attachError.message };
    }

    // Always recalculate: the percentage may have changed even if membership
    // did not.
    await recalculateGroup(id);

    revalidateAll();
    return { ok: true, data: data as SiblingGroup };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to update the group.",
    };
  }
}

export async function deleteSiblingGroup(id: string): Promise<ActionResult> {
  try {
    const supabase = createSupabaseAdminClient();

    const { data: memberRows, error: memberError } = await supabase
      .from("students")
      .select("id")
      .eq("sibling_group_id", id);

    if (memberError) return { ok: false, error: memberError.message };

    const memberIds = ((memberRows ?? []) as { id: string }[]).map((s) => s.id);

    // Detach members and undo their discounts before the row disappears.
    if (memberIds.length > 0) {
      await supabase
        .from("students")
        .update({ sibling_group_id: null })
        .in("id", memberIds);
      await clearSiblingDiscounts(memberIds);
    }

    const { error } = await supabase.from("siblings").delete().eq("id", id);
    if (error) return { ok: false, error: error.message };

    revalidateAll();
    return { ok: true, data: undefined };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Failed to delete the group.",
    };
  }
}
