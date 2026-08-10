export type FeeStatus = "paid" | "pending" | "partial";
export type WhatsAppStatus = "sent" | "failed";

export interface Student {
  id: string;
  name: string;
  father_name: string;
  school_name: string | null;
  date_of_birth: string | null;
  class_name: string;
  whatsapp_number: string | null;
  monthly_fee: number;
  discount: number;
  discount_reason: string | null;
  final_fee: number;
  sibling_id: string | null;
  school_id: string | null;
  sibling_group_id: string | null;
  /** Rupee value of the sibling discount folded into `discount`. */
  sibling_discount_amount: number;
  unique_code: string;
  active: boolean;
  created_at: string;
}

export interface School {
  id: string;
  name: string;
  created_at: string;
}

export interface SiblingGroup {
  id: string;
  family_name: string;
  /** Which of the two fields below applies. */
  discount_type: "percentage" | "fixed";
  discount_percentage: number;
  /** Rupees off the family total, when discount_type is "fixed". */
  discount_amount: number;
  created_at: string;
}

/** One row of the family_invoices view, for a single month/year. */
export interface FamilyInvoice {
  family_key: string;
  sibling_group_id: string | null;
  family_name: string;
  month: string;
  year: number;
  student_count: number;
  student_names: string;
  total_due: number;
  total_paid: number;
  total_discount: number;
  net_payable: number;
}

export interface FeeRecord {
  id: string;
  student_id: string;
  month: string;
  year: number;
  /** The fee before any one-off discount for this month. */
  gross_fee: number;
  /**
   * A discount applied to this month only — a waiver or concession that
   * doesn't change the student's standing fee. Separate from the recurring
   * sibling discount, which lives on `students.discount`.
   */
  monthly_discount: number;
  /** Why the one-off discount was given. */
  discount_reason: string | null;
  /** Generated: greatest(gross_fee - monthly_discount, 0). */
  amount_due: number;
  amount_paid: number;
  status: FeeStatus;
  paid_date: string | null;
  notes: string | null;
  created_at: string;
}

export type AttendanceStatus = "present" | "absent" | "late";
export type MarkedBy = "qr" | "manual" | "code";

export type DayOfWeek =
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday"
  | "Sunday";

/** One row of the default weekly timetable. */
export interface ScheduleDay {
  id: string;
  day_of_week: DayOfWeek;
  /** Stored as "HH:MM:SS". */
  start_time: string;
  end_time: string;
  is_active: boolean;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  student_id: string;
  /** YYYY-MM-DD, the Asia/Karachi calendar date. */
  date: string;
  check_in: string | null;
  check_out: string | null;
  status: AttendanceStatus;
  marked_by: MarkedBy;
  created_at: string;
}

/** An attendance row joined to the student it belongs to. */
export interface AttendanceRow
  extends Pick<
    Student,
    "id" | "name" | "class_name" | "unique_code" | "father_name" | "whatsapp_number"
  > {
  attendance: AttendanceRecord | null;
}

export interface WhatsAppLog {
  id: string;
  student_id: string | null;
  message: string;
  sent_at: string;
  status: WhatsAppStatus;
}

/** A fee row joined to its student — the shape the /fees table renders. */
export interface FeeRow extends Student {
  fee: FeeRecord | null;
}

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type Month = (typeof MONTHS)[number];

/** Result shape returned by every Server Action. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };
