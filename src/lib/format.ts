import { MONTHS, type Month } from "@/lib/types";

/** Currency is always Rs. — no decimals, since fees are whole rupees. */
export function formatCurrency(amount: number | null | undefined): string {
  const value = Number(amount ?? 0);
  return `Rs. ${value.toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Stable invoice number for a family in a given period, e.g. INV-2608-A1B2C3.
 * Derived from the period and family key rather than a counter, so reprinting
 * the same invoice always yields the same number.
 */
export function invoiceNumber(
  familyKey: string,
  month: string,
  year: number
): string {
  const monthIndex = MONTHS.indexOf(month as Month) + 1;
  const period = `${String(year).slice(-2)}${String(monthIndex).padStart(2, "0")}`;
  const suffix = familyKey.replace(/-/g, "").slice(0, 6).toUpperCase();
  return `INV-${period}-${suffix}`;
}

/** Today, formatted for the invoice's "Issue Date" line. */
export function todayFormatted(): string {
  return new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Date and time together, for the invoice's generated-at stamp — e.g.
 * "07 Aug 2026, 03:45 PM".
 *
 * Pakistan has no daylight saving and the institute operates in one timezone,
 * so the timestamp is rendered in Asia/Karachi explicitly rather than the
 * viewer's local zone. Otherwise the same invoice would claim a different
 * generation time depending on where it was opened.
 */
export function formatTimestamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function currentPeriod(): { month: Month; year: number } {
  const now = new Date();
  return { month: MONTHS[now.getMonth()], year: now.getFullYear() };
}

/** The month/year immediately before the given period. */
export function previousPeriod(month: string, year: number) {
  const index = MONTHS.indexOf(month as Month);
  if (index <= 0) return { month: MONTHS[11], year: year - 1 };
  return { month: MONTHS[index - 1], year };
}

/** Year list for selectors: two back, one forward. */
export function yearOptions(): number[] {
  const current = new Date().getFullYear();
  return [current - 2, current - 1, current, current + 1];
}

/**
 * Normalises a Pakistani number to the digits-only form Evolution expects
 * (923001234567). Accepts 03001234567, +92 300 1234567, etc.
 * Returns null when the input can't be salvaged.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");

  if (digits.startsWith("00")) digits = digits.slice(2);
  // Local format 03001234567 -> 923001234567
  if (digits.startsWith("0")) digits = `92${digits.slice(1)}`;
  // Bare 3001234567 -> 923001234567
  if (digits.length === 10 && digits.startsWith("3")) digits = `92${digits}`;

  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

export const DEFAULT_MESSAGE_TEMPLATE =
  "Assalam o Alaikum [Father Name] sahab, [Student Name] ki [Month] fees Rs.[Amount] pending hai. Please jald ada karein. Shukriya.";

/** Fills the reminder template placeholders for one student. */
export function renderTemplate(
  template: string,
  values: {
    fatherName: string;
    studentName: string;
    month: string;
    amount: number;
    className: string;
  }
): string {
  return template
    .replaceAll("[Father Name]", values.fatherName)
    .replaceAll("[Student Name]", values.studentName)
    .replaceAll("[Month]", values.month)
    .replaceAll("[Class]", values.className)
    .replaceAll(
      "[Amount]",
      Number(values.amount).toLocaleString("en-PK", { maximumFractionDigits: 0 })
    );
}
