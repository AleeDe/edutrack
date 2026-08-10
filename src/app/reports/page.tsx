import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import Link from "next/link";

import { ClassRevenuePieChart, MonthlyCollectionChart } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import { PeriodSelector } from "@/components/period-selector";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, previousPeriod } from "@/lib/format";
import { getFeeRowsForPeriod, resolvePeriod, summarise } from "@/lib/queries";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { MONTHS, type FeeRecord, type Student } from "@/lib/types";

import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: { month?: string; year?: string };
}) {
  const { month, year } = resolvePeriod(searchParams);
  const previous = previousPeriod(month, year);

  const supabase = createSupabaseAdminClient();

  const [current, prior, historyResult] = await Promise.all([
    getFeeRowsForPeriod(month, year),
    getFeeRowsForPeriod(previous.month, previous.year),
    // Two years of records covers the rolling 12-month window in one query.
    supabase
      .from("fee_records")
      .select("*, students(name, class_name)")
      .in("year", [year - 1, year]),
  ]);

  if (current.error) {
    return (
      <>
        <PageHeader title="Reports" />
        <Card className="p-6 text-sm text-red-600">
          Could not load reports: {current.error}
        </Card>
      </>
    );
  }

  const summary = summarise(current.rows);
  const priorSummary = summarise(prior.rows);

  const history = (historyResult.data ?? []) as (FeeRecord & {
    students: Pick<Student, "name" | "class_name"> | null;
  })[];

  // Rolling 12 months ending at the selected period.
  const endIndex = MONTHS.indexOf(month as never);
  const window: { month: string; year: number }[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const absolute = endIndex - offset;
    const yearShift = Math.floor(absolute / 12);
    const monthIndex = ((absolute % 12) + 12) % 12;
    window.push({ month: MONTHS[monthIndex], year: year + yearShift });
  }

  const lineData = window.map(({ month: m, year: y }) => {
    const records = history.filter((r) => r.month === m && r.year === y);
    return {
      period: `${m.slice(0, 3)} ${String(y).slice(2)}`,
      collected: records.reduce((sum, r) => sum + Number(r.amount_paid), 0),
      due: records.reduce((sum, r) => sum + Number(r.amount_due), 0),
    };
  });

  // Class-wise revenue actually collected in the selected month.
  const revenueByClass = new Map<string, number>();
  for (const row of current.rows) {
    const paid = Number(row.fee?.amount_paid ?? 0);
    if (paid <= 0) continue;
    revenueByClass.set(
      row.class_name,
      (revenueByClass.get(row.class_name) ?? 0) + paid
    );
  }

  const pieData = Array.from(revenueByClass.entries())
    .map(([className, revenue]) => ({ className, revenue }))
    .sort((a, b) => b.revenue - a.revenue);

  // Biggest outstanding balances this month.
  const topPending = current.rows
    .map((row) => {
      const due = Number(row.fee?.amount_due ?? row.final_fee);
      const paid = Number(row.fee?.amount_paid ?? 0);
      return { row, balance: Math.max(due - paid, 0) };
    })
    .filter((entry) => entry.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 10);

  const delta = summary.totalCollected - priorSummary.totalCollected;
  const deltaPercent =
    priorSummary.totalCollected > 0
      ? Math.round((delta / priorSummary.totalCollected) * 100)
      : null;

  const DeltaIcon = delta > 0 ? ArrowUp : delta < 0 ? ArrowDown : Minus;
  const deltaTone =
    delta > 0 ? "text-emerald-600" : delta < 0 ? "text-red-600" : "text-slate-500";

  return (
    <>
      <PageHeader title="Reports" description={`${month} ${year}`}>
        <div className="no-print flex gap-2">
          <PeriodSelector month={month} year={year} />
          <PrintButton />
        </div>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:mb-6 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Collected"
          value={formatCurrency(summary.totalCollected)}
          hint={`${month} ${year}`}
          tone="green"
        />
        <StatCard
          label="Pending"
          value={formatCurrency(summary.totalPending)}
          tone="red"
        />
        <StatCard
          label={`vs ${previous.month}`}
          value={formatCurrency(Math.abs(delta))}
          hint={
            deltaPercent === null
              ? "no prior data"
              : `${delta >= 0 ? "+" : "−"}${Math.abs(deltaPercent)}% vs last month`
          }
          tone={delta >= 0 ? "green" : "red"}
        />
        <StatCard
          label="Collection Rate"
          value={
            summary.totalDue > 0
              ? `${Math.round(
                  (summary.totalCollected / summary.totalDue) * 100
                )}%`
              : "—"
          }
          hint={`${summary.paidCount} of ${current.rows.length} fully paid`}
          tone="blue"
        />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">
              Monthly Collection (last 12 months)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <MonthlyCollectionChart data={lineData} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">
              Class-wise Revenue — {month}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <ClassRevenuePieChart data={pieData} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Top Pending Students</CardTitle>
          <span className={`flex items-center gap-1 text-sm ${deltaTone}`}>
            <DeltaIcon className="h-4 w-4" />
            {formatCurrency(Math.abs(delta))} vs {previous.month}
          </span>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="table-scroll overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Father</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topPending.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      No outstanding fees for {month} {year}. All clear.
                    </TableCell>
                  </TableRow>
                )}
                {topPending.map(({ row, balance }) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/students/${row.id}`}
                        className="hover:underline"
                      >
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell>{row.class_name}</TableCell>
                    <TableCell className="text-slate-600">
                      {row.father_name}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.fee?.status ?? null} />
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatCurrency(balance)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
