import {
  BadgePercent,
  CircleDollarSign,
  Clock,
  MessageSquare,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";

import { ClassBreakdownChart } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import {
  Sensitive,
  SensitiveBlock,
  SensitiveProvider,
  SensitiveToggle,
} from "@/components/sensitive-values";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { currentPeriod, formatCurrency, formatDate } from "@/lib/format";
import { getFeeRowsForPeriod, summarise } from "@/lib/queries";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { FeeRecord, Student } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { month, year } = currentPeriod();
  const { rows, error } = await getFeeRowsForPeriod(month, year);

  if (error) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <Card className="p-6 text-sm text-red-600">
          Could not load dashboard: {error}
        </Card>
      </>
    );
  }

  const summary = summarise(rows);

  // Class-wise collected/pending for the bar chart.
  const byClass = new Map<string, { collected: number; pending: number }>();
  for (const row of rows) {
    const entry = byClass.get(row.class_name) ?? { collected: 0, pending: 0 };
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);
    entry.collected += paid;
    entry.pending += Math.max(due - paid, 0);
    byClass.set(row.class_name, entry);
  }

  const classData = Array.from(byClass.entries())
    .map(([className, values]) => ({ className, ...values }))
    .sort((a, b) => a.className.localeCompare(b.className));

  // Recent payments across all periods.
  const supabase = createSupabaseAdminClient();
  const { data: recentRows } = await supabase
    .from("fee_records")
    .select("*, students(id, name, class_name)")
    .gt("amount_paid", 0)
    .not("paid_date", "is", null)
    .order("paid_date", { ascending: false })
    .limit(8);

  const recent = (recentRows ?? []) as (FeeRecord & {
    students: Pick<Student, "id" | "name" | "class_name"> | null;
  })[];

  // Family-level rollup. A student with no sibling group is their own family,
  // mirroring how /invoices and the family_invoices view treat them.
  const familyKeys = new Set<string>();
  let siblingDiscountTotal = 0;
  for (const row of rows) {
    familyKeys.add(row.sibling_group_id ?? row.id);
    siblingDiscountTotal += Number(row.sibling_discount_amount);
  }

  const { count: groupCount } = await supabase
    .from("siblings")
    .select("id", { count: "exact", head: true });

  const collectionRate =
    summary.totalDue > 0
      ? Math.round((summary.totalCollected / summary.totalDue) * 100)
      : 0;

  return (
    <SensitiveProvider>
      <PageHeader
        title="Dashboard"
        description={`Overview for ${month} ${year}`}
      >
        <SensitiveToggle />
        <Button asChild variant="outline">
          <Link href="/fees">
            <Wallet className="mr-2 h-4 w-4" />
            Mark Fees
          </Link>
        </Button>
        <Button asChild>
          <Link href="/reminders">
            <MessageSquare className="mr-2 h-4 w-4" />
            Send Reminders
          </Link>
        </Button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:mb-6 sm:gap-4 lg:grid-cols-5">
        <StatCard
          label="Total Students"
          value={rows.length}
          hint="active this month"
          icon={Users}
          tone="blue"
        />
        <StatCard
          label="Fees Due"
          value={formatCurrency(summary.totalDue)}
          hint={`${month} ${year}`}
          icon={CircleDollarSign}
          sensitive
        />
        <StatCard
          label="Discount"
          value={formatCurrency(siblingDiscountTotal)}
          hint="sibling discount applied"
          icon={BadgePercent}
          tone="amber"
          sensitive
        />
        <StatCard
          label="Collected"
          value={formatCurrency(summary.totalCollected)}
          hint={`${collectionRate}% of total due`}
          icon={TrendingUp}
          tone="green"
          sensitive
        />
        <StatCard
          label="Pending"
          value={formatCurrency(summary.totalPending)}
          hint={`${summary.pendingCount} unpaid · ${summary.partialCount} partial`}
          icon={Clock}
          tone="red"
          sensitive
        />
      </div>

      <Card className="mb-6">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Families</CardTitle>
          <Button asChild variant="ghost" size="sm">
            <Link href="/invoices">View invoices</Link>
          </Button>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 pt-0 sm:gap-4 sm:grid-cols-4">
          <div>
            <div className="text-2xl font-semibold text-slate-900">
              {familyKeys.size}
            </div>
            <p className="text-xs text-slate-500">
              billable families this month
            </p>
          </div>
          <div>
            <div className="text-2xl font-semibold text-slate-900">
              {groupCount ?? 0}
            </div>
            <p className="text-xs text-slate-500">sibling groups</p>
          </div>
          <div>
            <div className="text-2xl font-semibold text-emerald-600">
              <Sensitive>{formatCurrency(siblingDiscountTotal)}</Sensitive>
            </div>
            <p className="text-xs text-slate-500">sibling discount applied</p>
          </div>
          <div>
            <div className="text-2xl font-semibold text-slate-900">
              <Sensitive>
                {familyKeys.size > 0
                  ? formatCurrency(
                      Math.round(summary.totalDue / familyKeys.size)
                    )
                  : formatCurrency(0)}
              </Sensitive>
            </div>
            <p className="text-xs text-slate-500">average due per family</p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Class-wise Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <SensitiveBlock>
              <ClassBreakdownChart data={classData} />
            </SensitiveBlock>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Recent Payments</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {recent.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No payments recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recent.map((record) => (
                  <li
                    key={record.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      {record.students ? (
                        <Link
                          href={`/students/${record.students.id}`}
                          className="truncate text-sm font-medium text-slate-900 hover:underline"
                        >
                          {record.students.name}
                        </Link>
                      ) : (
                        <span className="text-sm text-slate-500">
                          Deleted student
                        </span>
                      )}
                      <div className="text-xs text-slate-500">
                        {record.month} {record.year} ·{" "}
                        {formatDate(record.paid_date)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        <Sensitive>
                          {formatCurrency(record.amount_paid)}
                        </Sensitive>
                      </span>
                      <StatusBadge status={record.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </SensitiveProvider>
  );
}
