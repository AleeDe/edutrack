import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { getAbsenceAlerts } from "@/lib/attendance-queries";

import { AlertsClient, type AlertRow } from "./alerts-client";

export const dynamic = "force-dynamic";

export default async function AttendanceAlertsPage() {
  const alerts = await getAbsenceAlerts();

  const rows: AlertRow[] = alerts.map((alert) => ({
    id: alert.student.id,
    name: alert.student.name,
    class_name: alert.student.class_name,
    unique_code: alert.student.unique_code,
    father_name: alert.student.father_name,
    whatsapp_number: alert.student.whatsapp_number,
    daysAbsent: alert.daysAbsent,
    dates: alert.dates,
  }));

  return (
    <>
      <PageHeader
        title="Attendance Alerts"
        description="Students absent for 2 or more consecutive class days"
      />

      {rows.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-lg font-medium text-slate-900">
            No alerts right now 🎉
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Every active student has attended within the last two class days.
          </p>
        </Card>
      ) : (
        <AlertsClient rows={rows} />
      )}
    </>
  );
}
