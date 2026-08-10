/**
 * Attendance helpers shared by Server Components, Server Actions and Client
 * Components. Nothing here may import "server-only" — the QR scanner and the
 * register table run in the browser.
 */

import type { AttendanceRecord, DayOfWeek, ScheduleDay } from "@/lib/types";

/**
 * The institute operates in one timezone and Pakistan has no daylight saving,
 * so every date/time decision is pinned to Asia/Karachi. Without this, a
 * UTC-hosted deploy would roll "today" over at 5 AM local time and file an
 * evening class under the wrong date.
 */
export const TIMEZONE = "Asia/Karachi";

export const DAYS_OF_WEEK: DayOfWeek[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** A check-in this many minutes past the start time counts as late. */
export const LATE_GRACE_MINUTES = 15;

/** Today's date in Asia/Karachi as YYYY-MM-DD — the `attendance.date` key. */
export function todayInKarachi(): string {
  return toKarachiDate(new Date());
}

/** The Asia/Karachi calendar date of an instant, as YYYY-MM-DD. */
export function toKarachiDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // en-CA renders as YYYY-MM-DD, which is exactly the storage format.
  return date.toLocaleDateString("en-CA", { timeZone: TIMEZONE });
}

/** Which weekday a YYYY-MM-DD date falls on. */
export function dayOfWeekFor(date: string): DayOfWeek {
  // Noon UTC keeps the date from slipping across the zone offset.
  const parsed = new Date(`${date}T12:00:00Z`);
  const name = parsed.toLocaleDateString("en-US", {
    timeZone: TIMEZONE,
    weekday: "long",
  });
  return name as DayOfWeek;
}

/** "17:00:00" → "5:00 PM". Accepts "17:00" too. */
export function formatTime(time: string | null | undefined): string {
  if (!time) return "—";
  const [hourText, minuteText] = time.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "—";

  const period = hour >= 12 ? "PM" : "AM";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${String(minute).padStart(2, "0")} ${period}`;
}

/** A stored timestamptz → "5:02 PM" in Asia/Karachi. Em dash when absent. */
export function formatClock(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-US", {
    timeZone: TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/** "Mon", for the weekly report's day column. */
export function shortDay(day: DayOfWeek): string {
  return day.slice(0, 3);
}

/** A date for display — "08 Aug 2026". */
export function formatDayDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-GB", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * What a given date actually looks like once overrides are applied.
 *
 * Precedence: an override wins over the weekly default. A date with no
 * override falls back to its weekday row, and a weekday marked inactive is a
 * regular non-class day (no reason text — it isn't a holiday).
 */
export interface ResolvedDay {
  date: string;
  dayOfWeek: DayOfWeek;
  isOff: boolean;
  startTime: string | null;
  endTime: string | null;
  /** Why it's off or retimed. Null for an ordinary weekend. */
  reason: string | null;
  /** True when a schedule_overrides row applied to this date. */
  isOverridden: boolean;
}

export function resolveDay(
  date: string,
  schedule: ScheduleDay[],
  overrides: ScheduleOverride[]
): ResolvedDay {
  const dayOfWeek = dayOfWeekFor(date);
  const base = schedule.find((row) => row.day_of_week === dayOfWeek) ?? null;
  const override = overrides.find((row) => row.override_date === date) ?? null;

  if (override) {
    if (override.is_off) {
      return {
        date,
        dayOfWeek,
        isOff: true,
        startTime: null,
        endTime: null,
        reason: override.reason,
        isOverridden: true,
      };
    }

    return {
      date,
      dayOfWeek,
      isOff: false,
      startTime: override.start_time,
      endTime: override.end_time,
      reason: override.reason,
      isOverridden: true,
    };
  }

  if (!base || !base.is_active) {
    return {
      date,
      dayOfWeek,
      isOff: true,
      startTime: null,
      endTime: null,
      reason: null,
      isOverridden: false,
    };
  }

  return {
    date,
    dayOfWeek,
    isOff: false,
    startTime: base.start_time,
    endTime: base.end_time,
    reason: null,
    isOverridden: false,
  };
}

export interface ScheduleOverride {
  id: string;
  override_date: string;
  is_off: boolean;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  created_at: string;
}

/**
 * Whether a check-in counts as late: more than LATE_GRACE_MINUTES past the
 * day's start. Returns false when the day has no start time to measure from.
 */
export function isLateCheckIn(
  checkIn: Date | string,
  startTime: string | null
): boolean {
  if (!startTime) return false;

  const instant = checkIn instanceof Date ? checkIn : new Date(checkIn);
  if (Number.isNaN(instant.getTime())) return false;

  const minutesNow = karachiMinutesOfDay(instant);
  const [hour, minute] = startTime.split(":").map(Number);
  if (!Number.isFinite(hour)) return false;

  return minutesNow > hour * 60 + (minute || 0) + LATE_GRACE_MINUTES;
}

/** Minutes since midnight, Asia/Karachi. */
function karachiMinutesOfDay(instant: Date): number {
  const text = instant.toLocaleTimeString("en-GB", {
    timeZone: TIMEZONE,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });
  const [hour, minute] = text.split(":").map(Number);
  return hour * 60 + minute;
}

/** The status a row should carry, given the day's start time. */
export function statusForCheckIn(
  checkIn: Date | string,
  startTime: string | null
): "present" | "late" {
  return isLateCheckIn(checkIn, startTime) ? "late" : "present";
}

/**
 * Monday of the week containing `date`, as YYYY-MM-DD. The report's default
 * range runs Monday–Saturday, matching how the institute thinks about a week.
 */
export function weekStart(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  // getUTCDay: 0 = Sunday. Sunday belongs to the week that just ended.
  const weekday = parsed.getUTCDay();
  const backtrack = weekday === 0 ? 6 : weekday - 1;
  parsed.setUTCDate(parsed.getUTCDate() - backtrack);
  return parsed.toISOString().slice(0, 10);
}

/** Adds days to a YYYY-MM-DD date, returning the same format. */
export function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

/** Every date from `from` to `to` inclusive. */
export function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  // Guard against an inverted range spinning forever.
  let guard = 0;
  while (cursor <= to && guard < 400) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return dates;
}

/** Emoji for a day's outcome, used in the report and WhatsApp messages. */
export function statusEmoji(status: AttendanceRecord["status"] | null): string {
  if (status === "present") return "✅";
  if (status === "late") return "⚠️";
  if (status === "absent") return "❌";
  return "⏳";
}
