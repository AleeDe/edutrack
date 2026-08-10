import "server-only";

import {
  addDays,
  dateRange,
  resolveDay,
  todayInKarachi,
  type ResolvedDay,
  type ScheduleOverride,
} from "@/lib/attendance-shared";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { AttendanceRecord, ScheduleDay, Student } from "@/lib/types";

/** The weekly default timetable, in weekday order. */
export async function getSchedule(): Promise<ScheduleDay[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.from("class_schedule").select("*");
  const rows = (data ?? []) as ScheduleDay[];

  // Ordering by day name in SQL would be alphabetical; sort by weekday here.
  const order = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];
  return rows.sort(
    (a, b) => order.indexOf(a.day_of_week) - order.indexOf(b.day_of_week)
  );
}

/** Overrides between two dates, inclusive. */
export async function getOverrides(
  from: string,
  to: string
): Promise<ScheduleOverride[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("schedule_overrides")
    .select("*")
    .gte("override_date", from)
    .lte("override_date", to)
    .order("override_date");

  return (data ?? []) as ScheduleOverride[];
}

/** Everything needed to decide what a single date looks like. */
export async function resolveDate(date: string): Promise<ResolvedDay> {
  const [schedule, overrides] = await Promise.all([
    getSchedule(),
    getOverrides(date, date),
  ]);
  return resolveDay(date, schedule, overrides);
}

/** Today, resolved through the schedule and any override. */
export async function resolveToday(): Promise<ResolvedDay> {
  return resolveDate(todayInKarachi());
}

/** Active students, in roll order — the register's row set. */
export async function getActiveStudents(): Promise<Student[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("students")
    .select("*")
    .eq("active", true)
    .order("unique_code");

  return (data ?? []) as Student[];
}

/** Attendance rows for one date, keyed by student id. */
export async function getAttendanceForDate(
  date: string
): Promise<Map<string, AttendanceRecord>> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("attendance")
    .select("*")
    .eq("date", date);

  const map = new Map<string, AttendanceRecord>();
  for (const row of (data ?? []) as AttendanceRecord[]) {
    map.set(row.student_id, row);
  }
  return map;
}

/** Attendance across a date range, grouped by student id. */
export async function getAttendanceForRange(
  from: string,
  to: string
): Promise<Map<string, AttendanceRecord[]>> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("attendance")
    .select("*")
    .gte("date", from)
    .lte("date", to)
    .order("date");

  const map = new Map<string, AttendanceRecord[]>();
  for (const row of (data ?? []) as AttendanceRecord[]) {
    const list = map.get(row.student_id) ?? [];
    list.push(row);
    map.set(row.student_id, list);
  }
  return map;
}

/** The last N attendance rows for one student, most recent first. */
export async function getRecentAttendance(
  studentId: string,
  limit = 3
): Promise<AttendanceRecord[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("attendance")
    .select("*")
    .eq("student_id", studentId)
    .order("date", { ascending: false })
    .limit(limit);

  return (data ?? []) as AttendanceRecord[];
}

/**
 * Class days (schedule on, not overridden off) in a range, oldest first.
 * Weekends and holidays are excluded so they never count against a student.
 */
export async function getClassDays(
  from: string,
  to: string
): Promise<ResolvedDay[]> {
  const [schedule, overrides] = await Promise.all([
    getSchedule(),
    getOverrides(from, to),
  ]);

  return dateRange(from, to)
    .map((date) => resolveDay(date, schedule, overrides))
    .filter((day) => !day.isOff);
}

export interface AbsenceAlert {
  student: Student;
  /** Consecutive class days missed, counting back from the most recent. */
  daysAbsent: number;
  /** The dates missed, oldest first. */
  dates: string[];
}

/**
 * Students who have missed 2 or more consecutive class days.
 *
 * A day counts as missed when it is a class day that has already finished and
 * the student has no check-in for it. Today is excluded — a student who simply
 * hasn't arrived yet is not absent. The streak is counted backwards from the
 * most recent class day and stops at the first day they attended.
 */
export async function getAbsenceAlerts(
  lookbackDays = 30,
  threshold = 2
): Promise<AbsenceAlert[]> {
  const today = todayInKarachi();
  const from = addDays(today, -lookbackDays);

  // Yesterday is the latest day that can count — today may still be in progress.
  const classDays = (await getClassDays(from, addDays(today, -1))).map(
    (day) => day.date
  );
  if (classDays.length === 0) return [];

  const [students, byStudent] = await Promise.all([
    getActiveStudents(),
    getAttendanceForRange(classDays[0], classDays[classDays.length - 1]),
  ]);

  const alerts: AbsenceAlert[] = [];

  for (const student of students) {
    const records = byStudent.get(student.id) ?? [];
    // Present-or-late means they showed up; an explicit 'absent' row does not.
    const attended = new Set(
      records
        .filter((row) => row.check_in !== null || row.status !== "absent")
        .filter((row) => row.status !== "absent")
        .map((row) => row.date)
    );

    const missed: string[] = [];
    // Walk backwards from the most recent class day until they attended one.
    for (let i = classDays.length - 1; i >= 0; i -= 1) {
      if (attended.has(classDays[i])) break;
      missed.push(classDays[i]);
    }

    if (missed.length >= threshold) {
      alerts.push({
        student,
        daysAbsent: missed.length,
        dates: missed.reverse(),
      });
    }
  }

  // Longest absence first — that's who needs calling.
  return alerts.sort((a, b) => b.daysAbsent - a.daysAbsent);
}
