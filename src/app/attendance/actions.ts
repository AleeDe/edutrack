"use server";

import { revalidatePath } from "next/cache";

import { getRecentAttendance, resolveDate } from "@/lib/attendance-queries";
import { statusForCheckIn, todayInKarachi } from "@/lib/attendance-shared";
import { requireAdmin, requireMarkAccess } from "@/lib/scan-guard";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type {
  ActionResult,
  AttendanceRecord,
  AttendanceStatus,
  MarkedBy,
  Student,
} from "@/lib/types";

/**
 * Which half of the visit to record.
 *
 * "auto" keeps the original behaviour — first contact checks in, second checks
 * out — which suits a single door where students pass once each way. The
 * explicit modes matter when that assumption breaks: a student who left
 * without checking out yesterday, or a desk that only handles departures.
 */
export type MarkMode = "auto" | "in" | "out";

/** What the scanner shows on the confirmation card. */
export interface MarkResult {
  student: Pick<Student, "id" | "name" | "class_name" | "unique_code">;
  record: AttendanceRecord;
  /** Which half of the visit was just recorded. */
  action: "check-in" | "check-out" | "already-complete";
  /** The three days before today, for the card's history strip. */
  recent: AttendanceRecord[];
  message: string;
}

/**
 * What the confirmation sheet shows *before* anything is written.
 *
 * The scan used to mark attendance the instant a code decoded, which made a
 * mis-scan an irreversible database write and gave the operator no chance to
 * notice they had the wrong student. This is the read-only half: identify the
 * student, work out what the next action *would* be, and hand it to the UI to
 * confirm. Nothing is persisted until markStudent runs.
 */
export interface ScanPreview {
  student: Pick<Student, "id" | "name" | "class_name" | "unique_code">;
  /** Today's row, if the student has already been marked. */
  today: AttendanceRecord | null;
  /** What a confirmation would do — drives the button's label and colour. */
  nextAction: "check-in" | "check-out" | "already-complete";
  /** The two days before today, so the operator sees a pattern before acting. */
  recent: AttendanceRecord[];
  /** Class start for today. Null on an off day, where there is no timing. */
  startTime: string | null;
  /** Set when today is a holiday/off day — confirmation is blocked. */
  offReason: string | null;
  /** True when confirming now would land as late, so the sheet can warn first. */
  wouldBeLate: boolean;
}

/** Looks a student up by unique code, for the preview sheet. */
export async function previewByCode(
  rawCode: string,
  mode: MarkMode = "auto"
): Promise<ActionResult<ScanPreview>> {
  const code = rawCode.trim();
  if (!code) return { ok: false, error: "Enter a student code." };

  // As in markByCode — authorise before the lookup so the "Invalid code"
  // response can't be used to enumerate student codes.
  const access = await requireMarkAccess();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("students")
    .select("id")
    .ilike("unique_code", code)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Invalid code" };

  return previewStudent(data.id, mode);
}

/** Looks a student up by id — the QR path. */
export async function previewByQr(
  studentId: string,
  mode: MarkMode = "auto"
): Promise<ActionResult<ScanPreview>> {
  return previewStudent(studentId, mode);
}

/**
 * Builds the preview. Mirrors markStudent's decision logic exactly so the
 * button never promises an action different from the one that runs.
 */
async function previewStudent(
  studentId: string,
  mode: MarkMode
): Promise<ActionResult<ScanPreview>> {
  // Guarded here rather than in each caller: every preview entry point funnels
  // through this function, so there is no path that can forget the check.
  const access = await requireMarkAccess();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();

  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id, name, class_name, unique_code, active")
    .eq("id", studentId)
    .maybeSingle();

  if (studentError) return { ok: false, error: studentError.message };
  if (!student) return { ok: false, error: "Invalid code" };
  if (!student.active) {
    return { ok: false, error: `${student.name} is not an active student.` };
  }

  const date = todayInKarachi();
  const day = await resolveDate(date);

  const { data: todayRow } = await supabase
    .from("attendance")
    .select("*")
    .eq("student_id", studentId)
    .eq("date", date)
    .maybeSingle();

  const today = todayRow as AttendanceRecord | null;

  // Same predicates as markStudent — kept in step deliberately.
  const wantsCheckIn =
    mode === "in" || (mode === "auto" && (!today || today.check_in === null));
  const wantsCheckOut =
    mode === "out" ||
    (mode === "auto" &&
      Boolean(today) &&
      today!.check_in !== null &&
      today!.check_out === null);

  const nextAction: ScanPreview["nextAction"] = wantsCheckIn
    ? "check-in"
    : wantsCheckOut
      ? "check-out"
      : "already-complete";

  const recent = (await getRecentAttendance(studentId, 3)).filter(
    (row) => row.date !== date
  );

  return {
    ok: true,
    data: {
      student: {
        id: student.id,
        name: student.name,
        class_name: student.class_name,
        unique_code: student.unique_code,
      },
      today,
      nextAction,
      recent: recent.slice(0, 2),
      startTime: day.startTime,
      offReason: day.isOff
        ? day.reason ?? `${day.dayOfWeek} is not a class day.`
        : null,
      wouldBeLate:
        nextAction === "check-in" &&
        statusForCheckIn(new Date(), day.startTime) === "late",
    },
  };
}

function revalidateAttendance() {
  revalidatePath("/attendance");
  revalidatePath("/attendance/report");
  revalidatePath("/attendance/alerts");
}

/**
 * Marks a student by their unique code — the "Enter Code" path.
 *
 * Codes are matched case-insensitively so the operator can type stu-003.
 */
export async function markByCode(
  rawCode: string,
  mode: MarkMode = "auto"
): Promise<ActionResult<MarkResult>> {
  const code = rawCode.trim();
  if (!code) return { ok: false, error: "Enter a student code." };

  // Checked before the lookup, not just in markStudent: without this an
  // unauthorised caller could probe which codes exist from the error message.
  const access = await requireMarkAccess();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("students")
    .select("id, name, class_name, unique_code, active")
    .ilike("unique_code", code)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Invalid code" };
  if (!data.active) {
    return { ok: false, error: `${data.name} is not an active student.` };
  }

  return markStudent(data.id, "code", mode);
}

/**
 * Marks a student by id — the QR path. The payload signature is verified in
 * the browser before this is called, and the id is re-checked here against a
 * real active student, so a forged id still cannot mark anyone.
 */
export async function markByQr(
  studentId: string,
  mode: MarkMode = "auto"
): Promise<ActionResult<MarkResult>> {
  return markStudent(studentId, "qr", mode);
}

/**
 * The shared marking flow.
 *
 * First contact of the day writes check_in and derives present/late from the
 * schedule. A second contact writes check_out. A third is a no-op that says so
 * — the row is already complete.
 */
async function markStudent(
  studentId: string,
  markedBy: MarkedBy,
  mode: MarkMode = "auto"
): Promise<ActionResult<MarkResult>> {
  // The single write chokepoint for both the code and QR paths — and the one
  // the public /scan route reaches, so it must never be assumed authorised.
  const access = await requireMarkAccess();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();

  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id, name, class_name, unique_code, active")
    .eq("id", studentId)
    .maybeSingle();

  if (studentError) return { ok: false, error: studentError.message };
  if (!student) return { ok: false, error: "Invalid code" };
  if (!student.active) {
    return { ok: false, error: `${student.name} is not an active student.` };
  }

  const date = todayInKarachi();
  const day = await resolveDate(date);

  if (day.isOff) {
    return {
      ok: false,
      error: day.reason
        ? `Today is off — ${day.reason}.`
        : "Today is not a class day.",
    };
  }

  const { data: existingRow } = await supabase
    .from("attendance")
    .select("*")
    .eq("student_id", studentId)
    .eq("date", date)
    .maybeSingle();

  const existing = existingRow as AttendanceRecord | null;
  const now = new Date();
  let record: AttendanceRecord;
  let action: MarkResult["action"];
  let message: string;

  /**
   * Decide what this contact means.
   *
   * In "auto" the row's state decides. An explicit mode overrides that, so a
   * student who forgot to check out can be checked out later, and an arrival
   * recorded by mistake can be corrected by checking in again.
   */
  const wantsCheckIn =
    mode === "in" ||
    (mode === "auto" && (!existing || existing.check_in === null));
  const wantsCheckOut =
    mode === "out" ||
    (mode === "auto" && Boolean(existing) && existing!.check_in !== null &&
      existing!.check_out === null);

  if (wantsCheckIn) {
    // A row may already exist if the student was marked absent earlier, so
    // upsert onto the unique (student, date) pair rather than inserting.
    const status = statusForCheckIn(now, day.startTime);
    const { data, error } = await supabase
      .from("attendance")
      .upsert(
        {
          student_id: studentId,
          date,
          check_in: now.toISOString(),
          status,
          marked_by: markedBy,
        },
        { onConflict: "student_id,date" }
      )
      .select()
      .single();

    if (error) return { ok: false, error: error.message };
    record = data as AttendanceRecord;
    action = "check-in";
    const again = existing?.check_in ? " (check-in updated)" : "";
    message =
      status === "late"
        ? `${student.name} checked in — marked late.${again}`
        : `${student.name} checked in.${again}`;
  } else if (wantsCheckOut) {
    // Checking out without a check-in would leave a row that claims a
    // departure but no arrival, so stamp both.
    const patch: Partial<AttendanceRecord> = {
      check_out: now.toISOString(),
    };
    let backfilled = false;
    if (!existing || existing.check_in === null) {
      patch.check_in = now.toISOString();
      patch.status = statusForCheckIn(now, day.startTime);
      backfilled = true;
    }

    const { data, error } = await supabase
      .from("attendance")
      .upsert(
        {
          student_id: studentId,
          date,
          marked_by: markedBy,
          ...patch,
        },
        { onConflict: "student_id,date" }
      )
      .select()
      .single();

    if (error) return { ok: false, error: error.message };
    record = data as AttendanceRecord;
    action = "check-out";
    message = backfilled
      ? `${student.name} checked out — no check-in was recorded, so both were stamped.`
      : existing?.check_out
        ? `${student.name} checked out (time updated).`
        : `${student.name} checked out.`;
  } else {
    record = existing!;
    action = "already-complete";
    message = "Attendance already complete for today";
  }

  // History strip shows the days before today, so fetch one extra and drop it.
  const recent = (await getRecentAttendance(studentId, 4)).filter(
    (row) => row.date !== date
  );

  revalidateAttendance();

  return {
    ok: true,
    data: {
      student,
      record,
      action,
      recent: recent.slice(0, 3),
      message,
    },
  };
}

/**
 * Manual override from the register tab.
 *
 * Marking present stamps a check-in if there isn't one, so the row looks the
 * same as a scanned one. Marking absent clears the timestamps — an absent
 * student cannot have attended.
 */
export async function setAttendanceStatus(
  studentId: string,
  status: AttendanceStatus
): Promise<ActionResult<AttendanceRecord>> {
  // Admin only. A scan-token holder may mark arrivals and departures, but
  // must not be able to override a status by hand.
  const access = await requireAdmin();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();
  const date = todayInKarachi();

  const { data: existingRow } = await supabase
    .from("attendance")
    .select("*")
    .eq("student_id", studentId)
    .eq("date", date)
    .maybeSingle();

  const existing = existingRow as AttendanceRecord | null;
  const now = new Date().toISOString();

  const payload = {
    student_id: studentId,
    date,
    status,
    marked_by: "manual" as const,
    check_in:
      status === "absent" ? null : existing?.check_in ?? now,
    check_out: status === "absent" ? null : existing?.check_out ?? null,
  };

  const { data, error } = await supabase
    .from("attendance")
    .upsert(payload, { onConflict: "student_id,date" })
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  revalidateAttendance();
  return { ok: true, data: data as AttendanceRecord };
}

/** Clears a row entirely, returning the student to "not marked". */
export async function clearAttendance(
  studentId: string
): Promise<ActionResult> {
  // Admin only — deletion is never part of the scanner's job.
  const access = await requireAdmin();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("attendance")
    .delete()
    .eq("student_id", studentId)
    .eq("date", todayInKarachi());

  if (error) return { ok: false, error: error.message };

  revalidateAttendance();
  return { ok: true, data: undefined };
}

/** Register rows for today, for the tab's 30-second refresh. */
export async function refreshRegister(): Promise<
  ActionResult<{
    students: Pick<
      Student,
      "id" | "name" | "class_name" | "unique_code"
    >[];
    records: AttendanceRecord[];
  }>
> {
  // Admin only — this returns the entire active roster, which the scanner
  // has no need for and must not be able to enumerate.
  const access = await requireAdmin();
  if (!access.ok) return { ok: false, error: access.error };

  const supabase = createSupabaseAdminClient();
  const date = todayInKarachi();

  const [studentsResult, attendanceResult] = await Promise.all([
    supabase
      .from("students")
      .select("id, name, class_name, unique_code")
      .eq("active", true)
      .order("unique_code"),
    supabase.from("attendance").select("*").eq("date", date),
  ]);

  if (studentsResult.error) {
    return { ok: false, error: studentsResult.error.message };
  }
  if (attendanceResult.error) {
    return { ok: false, error: attendanceResult.error.message };
  }

  return {
    ok: true,
    data: {
      students: studentsResult.data ?? [],
      records: (attendanceResult.data ?? []) as AttendanceRecord[],
    },
  };
}
