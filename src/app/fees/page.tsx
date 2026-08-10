import { CircleDollarSign, Clock, TrendingUp, Wallet } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { PeriodSelector } from "@/components/period-selector";
import { StatCard } from "@/components/stat-card";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import { getFeeRowsForPeriod, resolvePeriod, summarise } from "@/lib/queries";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { SiblingGroup } from "@/lib/types";

import { FeesTable } from "./fees-table";
import { GenerateFeesButton } from "./generate-fees-button";
import { SyncFeesBanner } from "./sync-fees-banner";

export const dynamic = "force-dynamic";

export default async function FeesPage({
  searchParams,
}: {
  searchParams: { month?: string; year?: string };
}) {
  const { month, year } = resolvePeriod(searchParams);
  const { rows, error } = await getFeeRowsForPeriod(month, year);

  if (error) {
    return (
      <>
        <PageHeader title="Fees" />
        <Card className="p-6 text-sm text-red-600">
          Could not load fees: {error}
        </Card>
      </>
    );
  }

  const summary = summarise(rows);
  const missing = rows.filter((row) => row.fee === null).length;

  // Records generated before a discount change keep their old amount_due (see
  // syncFeeAmounts). Surface them rather than letting the admin collect a
  // stale figure. Records with a payment already recorded are left out — they
  // aren't safe to rewrite, so offering to "fix" them would be misleading.
  const stale = rows.filter(
    (row) =>
      row.fee !== null &&
      Number(row.fee.amount_paid) === 0 &&
      Number(row.fee.amount_due) !== Number(row.final_fee)
  );
  const staleDifference = stale.reduce(
    (sum, row) => sum + (Number(row.fee!.amount_due) - Number(row.final_fee)),
    0
  );

  // Family names for the grouped view, so siblings can be settled together.
  const supabase = createSupabaseAdminClient();
  const { data: groupRows } = await supabase
    .from("siblings")
    .select("id, family_name");

  const familyNames = Object.fromEntries(
    ((groupRows ?? []) as Pick<SiblingGroup, "id" | "family_name">[]).map(
      (group) => [group.id, group.family_name]
    )
  );

  return (
    <>
      <PageHeader
        title="Fees"
        description={`${month} ${year} · ${rows.length} active student${
          rows.length === 1 ? "" : "s"
        }`}
      >
        <PeriodSelector month={month} year={year} />
        <GenerateFeesButton month={month} year={year} />
      </PageHeader>

      {stale.length > 0 && (
        <SyncFeesBanner
          month={month}
          year={year}
          staleCount={stale.length}
          staleDifference={staleDifference}
        />
      )}

      {missing > 0 && (
        <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {missing} student{missing === 1 ? " has" : "s have"} no fee record for{" "}
          {month} {year}. Use <strong>Generate Fees</strong> to create them.
        </Card>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Due"
          value={formatCurrency(summary.totalDue)}
          icon={CircleDollarSign}
          tone="blue"
        />
        <StatCard
          label="Collected"
          value={formatCurrency(summary.totalCollected)}
          hint={`${summary.paidCount} fully paid`}
          icon={TrendingUp}
          tone="green"
        />
        <StatCard
          label="Pending"
          value={formatCurrency(summary.totalPending)}
          hint={`${summary.pendingCount} unpaid`}
          icon={Clock}
          tone="red"
        />
        <StatCard
          label="Partial"
          value={summary.partialCount}
          hint="students paid in part"
          icon={Wallet}
          tone="amber"
        />
      </div>

      <FeesTable
        rows={rows}
        month={month}
        year={year}
        familyNames={familyNames}
      />
    </>
  );
}
