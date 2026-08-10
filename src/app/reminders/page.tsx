import { PageHeader } from "@/components/page-header";
import { PeriodSelector } from "@/components/period-selector";
import { Card } from "@/components/ui/card";
import { isWhatsAppConfigured } from "@/lib/env";
import { getFeeRowsForPeriod, resolvePeriod } from "@/lib/queries";

import { RemindersClient } from "./reminders-client";

export const dynamic = "force-dynamic";

export default async function RemindersPage({
  searchParams,
}: {
  searchParams: { month?: string; year?: string };
}) {
  const { month, year } = resolvePeriod(searchParams);
  const { rows, error } = await getFeeRowsForPeriod(month, year);

  if (error) {
    return (
      <>
        <PageHeader title="Reminders" />
        <Card className="p-6 text-sm text-red-600">
          Could not load reminders: {error}
        </Card>
      </>
    );
  }

  // Anyone who still owes money: pending, partial, or no record generated yet.
  const outstanding = rows.filter((row) => {
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);
    return due - paid > 0;
  });

  return (
    <>
      <PageHeader
        title="Reminders"
        description={`${outstanding.length} student${
          outstanding.length === 1 ? "" : "s"
        } with pending fees`}
      >
        <PeriodSelector month={month} year={year} />
      </PageHeader>

      <RemindersClient
        rows={outstanding}
        month={month}
        year={year}
        whatsappConfigured={isWhatsAppConfigured()}
      />
    </>
  );
}
