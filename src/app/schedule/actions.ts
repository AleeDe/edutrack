"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { ActionResult, DayOfWeek } from "@/lib/types";

function revalidateSchedule() {
  revalidatePath("/schedule");
  revalidatePath("/attendance");
  revalidatePath("/attendance/report");
  revalidatePath("/attendance/alerts");
}

/** "17:00" or "17:00:00" → "17:00:00". Null when unparseable. */
function normalizeTime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
}

export interface ScheduleDayInput {
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

/** Updates one weekday of the default timetable. */
export async function updateScheduleDay(
  input: ScheduleDayInput
): Promise<ActionResult> {
  const start = normalizeTime(input.start_time);
  const end = normalizeTime(input.end_time);

  if (!start || !end) return { ok: false, error: "Enter valid times." };
  if (end <= start) {
    return { ok: false, error: "End time must be after the start time." };
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("class_schedule")
    .upsert(
      {
        day_of_week: input.day_of_week,
        start_time: start,
        end_time: end,
        is_active: input.is_active,
      },
      { onConflict: "day_of_week" }
    );

  if (error) return { ok: false, error: error.message };

  revalidateSchedule();
  return { ok: true, data: undefined };
}

export interface OverrideInput {
  override_date: string;
  is_off: boolean;
  start_time?: string | null;
  end_time?: string | null;
  reason?: string | null;
}

/**
 * Creates or replaces the override for a date. Upserting on override_date
 * means re-saving the same date edits it rather than failing on the unique
 * constraint.
 */
export async function saveOverride(
  input: OverrideInput
): Promise<ActionResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.override_date)) {
    return { ok: false, error: "Pick a valid date." };
  }

  // A full day off stores no timings; a timing change requires both.
  let start: string | null = null;
  let end: string | null = null;

  if (!input.is_off) {
    start = normalizeTime(input.start_time);
    end = normalizeTime(input.end_time);
    if (!start || !end) {
      return { ok: false, error: "Enter both start and end times." };
    }
    if (end <= start) {
      return { ok: false, error: "End time must be after the start time." };
    }
  }

  const reason = input.reason?.trim() || null;

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("schedule_overrides").upsert(
    {
      override_date: input.override_date,
      is_off: input.is_off,
      start_time: start,
      end_time: end,
      reason,
    },
    { onConflict: "override_date" }
  );

  if (error) return { ok: false, error: error.message };

  revalidateSchedule();
  return { ok: true, data: undefined };
}

export async function deleteOverride(id: string): Promise<ActionResult> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("schedule_overrides")
    .delete()
    .eq("id", id);

  if (error) return { ok: false, error: error.message };

  revalidateSchedule();
  return { ok: true, data: undefined };
}
