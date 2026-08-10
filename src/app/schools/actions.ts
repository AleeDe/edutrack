"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { ActionResult, School } from "@/lib/types";

export async function createSchool(name: string): Promise<ActionResult<School>> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "School name is required." };

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("schools")
    .insert({ name: trimmed })
    .select()
    .single();

  if (error) {
    return {
      ok: false,
      error:
        error.code === "23505"
          ? `A school named "${trimmed}" already exists.`
          : error.message,
    };
  }

  revalidatePath("/schools");
  revalidatePath("/students");
  return { ok: true, data: data as School };
}

export async function updateSchool(
  id: string,
  name: string
): Promise<ActionResult<School>> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "School name is required." };

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("schools")
    .update({ name: trimmed })
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return {
      ok: false,
      error:
        error.code === "23505"
          ? `A school named "${trimmed}" already exists.`
          : error.message,
    };
  }

  revalidatePath("/schools");
  revalidatePath("/students");
  return { ok: true, data: data as School };
}

/**
 * Refuses to delete a school that still has students. The FK is
 * `on delete set null`, so without this check the students would silently
 * lose their school instead of the admin being told.
 */
export async function deleteSchool(id: string): Promise<ActionResult> {
  const supabase = createSupabaseAdminClient();

  const { count, error: countError } = await supabase
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("school_id", id);

  if (countError) return { ok: false, error: countError.message };

  if ((count ?? 0) > 0) {
    return {
      ok: false,
      error: `Cannot delete: ${count} student${
        count === 1 ? " is" : "s are"
      } still assigned to this school.`,
    };
  }

  const { error } = await supabase.from("schools").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/schools");
  revalidatePath("/students");
  return { ok: true, data: undefined };
}
