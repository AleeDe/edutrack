import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  getActiveStudents,
  getAttendanceForDate,
  getSchedule,
  resolveToday,
} from "@/lib/attendance-queries";
import { todayInKarachi } from "@/lib/attendance-shared";
import Link from "next/link";
import { BarChart3, BellRing, Camera } from "lucide-react";

import { AttendanceClient } from "./attendance-client";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  const date = todayInKarachi();
  const [day, students, attendance, schedule] = await Promise.all([
    resolveToday(),
    getActiveStudents(),
    getAttendanceForDate(date),
    getSchedule(),
  ]);

  // With no timetable every day resolves as "off", which would otherwise look
  // like a holiday rather than an unapplied migration.
  if (schedule.length === 0) {
    return (
      <>
        <PageHeader title="Attendance" />
        <Card className="p-6 text-sm text-red-600">
          No class schedule found. Apply the attendance migration
          (supabase/migrations/20260808000001_add_attendance.sql), then run{" "}
          <code className="font-mono">
            node scripts/verify-attendance-schema.mjs
          </code>{" "}
          to confirm.
        </Card>
      </>
    );
  }

  const rows = students.map((student) => ({
    id: student.id,
    name: student.name,
    class_name: student.class_name,
    unique_code: student.unique_code,
    record: attendance.get(student.id) ?? null,
  }));

  return (
    <>
      <PageHeader title="Attendance" description="Mark and review today">
        {/* Leads the actions: on a phone this is the thing being opened, and
            it's the page worth saving to the home screen. */}
        <Button asChild>
          <Link href="/scan">
            <Camera className="mr-2 h-4 w-4" />
            Open Scanner
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/attendance/report">
            <BarChart3 className="mr-2 h-4 w-4" />
            Weekly Report
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/attendance/alerts">
            <BellRing className="mr-2 h-4 w-4" />
            Alerts
          </Link>
        </Button>
      </PageHeader>

      {students.length === 0 ? (
        <Card className="p-6 text-sm text-slate-500">
          No active students yet. Add students first, then come back to mark
          attendance.
        </Card>
      ) : (
        <AttendanceClient day={day} rows={rows} />
      )}
    </>
  );
}
