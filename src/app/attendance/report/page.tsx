import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import {
  getActiveStudents,
  getAttendanceForRange,
  getClassDays,
} from "@/lib/attendance-queries";
import {
  addDays,
  todayInKarachi,
  weekStart,
} from "@/lib/attendance-shared";

import { ReportClient, type StudentReport } from "./report-client";

export const dynamic = "force-dynamic";

export default async function AttendanceReportPage({
  searchParams,
}: {
  searchParams: { from?: string; to?: string; student?: string };
}) {
  const today = todayInKarachi();

  // Default range is the current week, Monday to Saturday.
  const defaultFrom = weekStart(today);
  const from = isValidDate(searchParams.from) ? searchParams.from! : defaultFrom;
  const to = isValidDate(searchParams.to)
    ? searchParams.to!
    : addDays(defaultFrom, 5);

  const [students, classDays, attendance] = await Promise.all([
    getActiveStudents(),
    getClassDays(from, to),
    getAttendanceForRange(from, to),
  ]);

  const selected = searchParams.student ?? "all";
  const scoped =
    selected === "all"
      ? students
      : students.filter((student) => student.id === selected);

  const reports: StudentReport[] = scoped.map((student) => {
    const records = attendance.get(student.id) ?? [];
    const byDate = new Map(records.map((row) => [row.date, row]));

    // Only class days count — a holiday must never read as an absence.
    const days = classDays.map((day) => {
      const record = byDate.get(day.date) ?? null;
      return {
        date: day.date,
        dayOfWeek: day.dayOfWeek,
        // A class day in the past with no record is an absence; a day still
        // to come is simply not marked yet.
        status: record?.status ?? (day.date < today ? "absent" : null),
        checkIn: record?.check_in ?? null,
        checkOut: record?.check_out ?? null,
      };
    });

    const attended = days.filter(
      (day) => day.status === "present" || day.status === "late"
    ).length;

    return {
      student: {
        id: student.id,
        name: student.name,
        class_name: student.class_name,
        unique_code: student.unique_code,
        father_name: student.father_name,
        whatsapp_number: student.whatsapp_number,
      },
      days,
      attended,
      totalDays: days.length,
    };
  });

  return (
    <>
      <PageHeader
        title="Weekly Report"
        description="Attendance per student, with WhatsApp sharing"
      />

      {students.length === 0 ? (
        <Card className="p-6 text-sm text-slate-500">
          No active students to report on.
        </Card>
      ) : (
        <ReportClient
          reports={reports}
          students={students.map((s) => ({
            id: s.id,
            name: s.name,
            class_name: s.class_name,
          }))}
          from={from}
          to={to}
          selected={selected}
        />
      )}
    </>
  );
}

function isValidDate(value: string | undefined): boolean {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}
