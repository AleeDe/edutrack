import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { getOverrides, getSchedule } from "@/lib/attendance-queries";
import { addDays, todayInKarachi } from "@/lib/attendance-shared";

import { ScheduleClient } from "./schedule-client";

export const dynamic = "force-dynamic";

export default async function SchedulePage() {
  const today = todayInKarachi();

  // Upcoming overrides only — past holidays are history, not something to
  // manage. 30 days ahead matches how far the institute plans.
  const [schedule, overrides] = await Promise.all([
    getSchedule(),
    getOverrides(today, addDays(today, 30)),
  ]);

  if (schedule.length === 0) {
    return (
      <>
        <PageHeader title="Schedule" />
        <Card className="p-6 text-sm text-red-600">
          No class schedule found. Run the attendance migration
          (supabase/migrations/20260808000001_add_attendance.sql) to seed the
          default weekly timetable.
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Schedule"
        description="Weekly class timings and day-off overrides"
      />
      <ScheduleClient schedule={schedule} overrides={overrides} today={today} />
    </>
  );
}
