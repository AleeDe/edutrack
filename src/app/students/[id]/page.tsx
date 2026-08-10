import { ArrowLeft, MessageSquare, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  MONTHS,
  type FeeRecord,
  type School,
  type SiblingGroup,
  type Student,
  type WhatsAppLog,
} from "@/lib/types";

import { StudentFormDialog } from "../student-form-dialog";

export const dynamic = "force-dynamic";

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className="text-right text-sm font-medium text-slate-900">
        {value}
      </span>
    </div>
  );
}

export default async function StudentDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const supabase = createSupabaseAdminClient();

  const { data: studentRow, error } = await supabase
    .from("students")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();

  if (error) {
    return (
      <Card className="p-6 text-sm text-red-600">
        Could not load student: {error.message}
      </Card>
    );
  }
  if (!studentRow) notFound();

  const student = studentRow as Student;

  const [
    feesResult,
    logsResult,
    siblingResult,
    rosterResult,
    schoolsResult,
    groupsResult,
  ] = await Promise.all([
      supabase
        .from("fee_records")
        .select("*")
        .eq("student_id", student.id)
        .order("year", { ascending: false }),
      supabase
        .from("whatsapp_logs")
        .select("*")
        .eq("student_id", student.id)
        .order("sent_at", { ascending: false })
        .limit(50),
      student.sibling_id
        ? supabase
            .from("students")
            .select("id, name, class_name, unique_code")
            .eq("id", student.sibling_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.from("students").select("id, name, class_name").order("name"),
      supabase.from("schools").select("*").order("name"),
      supabase.from("siblings").select("*").order("family_name"),
    ]);

  const fees = (feesResult.data ?? []) as FeeRecord[];
  const logs = (logsResult.data ?? []) as WhatsAppLog[];
  const sibling = siblingResult.data as
    | Pick<Student, "id" | "name" | "class_name" | "unique_code">
    | null;
  const roster = (rosterResult.data ?? []).filter(
    (s: { id: string }) => s.id !== student.id
  ) as Pick<Student, "id" | "name" | "class_name">[];
  const schools = (schoolsResult.data ?? []) as School[];
  const siblingGroups = (groupsResult.data ?? []) as SiblingGroup[];

  // Newest first within a year — month is stored as a name, so sort by index.
  const feeHistory = [...fees].sort((a, b) =>
    b.year !== a.year
      ? b.year - a.year
      : MONTHS.indexOf(b.month as never) - MONTHS.indexOf(a.month as never)
  );

  const totalPaid = fees.reduce((sum, f) => sum + Number(f.amount_paid), 0);
  const totalDue = fees.reduce((sum, f) => sum + Number(f.amount_due), 0);
  const outstanding = Math.max(totalDue - totalPaid, 0);

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2">
        <Link href="/students">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Students
        </Link>
      </Button>

      <PageHeader
        title={student.name}
        description={`${student.unique_code} · Class ${student.class_name}`}
      >
        <StudentFormDialog
          student={student}
          siblings={roster}
          schools={schools}
          siblingGroups={siblingGroups}
          trigger={<Button variant="outline">Edit Student</Button>}
        />
      </PageHeader>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Monthly Fee"
          value={formatCurrency(student.final_fee)}
          hint={
            Number(student.discount) > 0
              ? `${formatCurrency(student.monthly_fee)} − ${formatCurrency(
                  student.discount
                )} discount`
              : undefined
          }
        />
        <StatCard
          label="Total Collected"
          value={formatCurrency(totalPaid)}
          tone="green"
        />
        <StatCard
          label="Outstanding"
          value={formatCurrency(outstanding)}
          tone={outstanding > 0 ? "red" : "green"}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <DetailRow label="Unique Code" value={student.unique_code} />
            <DetailRow label="Father Name" value={student.father_name} />
            <DetailRow label="Class" value={student.class_name} />
            <DetailRow
              label="School"
              value={
                // Prefers the linked school, falling back to the legacy
                // free-text name for students recorded before /schools existed.
                schools.find((s) => s.id === student.school_id)?.name ??
                student.school_name ??
                "—"
              }
            />
            <DetailRow
              label="Sibling Group"
              value={
                siblingGroups.find((g) => g.id === student.sibling_group_id)
                  ?.family_name ?? "—"
              }
            />
            <DetailRow
              label="Date of Birth"
              value={formatDate(student.date_of_birth)}
            />
            <DetailRow
              label="WhatsApp"
              value={
                <span className="font-mono text-xs">
                  {student.whatsapp_number ?? "—"}
                </span>
              }
            />
            <DetailRow
              label="Discount"
              value={
                Number(student.discount) > 0
                  ? `${formatCurrency(student.discount)}${
                      student.discount_reason
                        ? ` (${student.discount_reason})`
                        : ""
                    }`
                  : "—"
              }
            />
            <DetailRow
              label="Status"
              value={
                student.active ? (
                  <Badge
                    variant="secondary"
                    className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                  >
                    Active
                  </Badge>
                ) : (
                  <Badge variant="secondary">Inactive</Badge>
                )
              }
            />
            <DetailRow label="Enrolled" value={formatDate(student.created_at)} />

            <div className="mt-4 border-t border-slate-100 pt-4">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
                <Users className="h-4 w-4" />
                Sibling
              </div>
              {sibling ? (
                <Link
                  href={`/students/${sibling.id}`}
                  className="text-sm text-blue-600 hover:underline"
                >
                  {sibling.name} · {sibling.unique_code} (Class{" "}
                  {sibling.class_name})
                </Link>
              ) : (
                <p className="text-sm text-slate-500">No sibling linked.</p>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Fee History</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="table-scroll overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Period</TableHead>
                      <TableHead className="text-right">Due</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Paid Date</TableHead>
                      <TableHead>Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {feeHistory.length === 0 && (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="py-8 text-center text-sm text-slate-500"
                        >
                          No fee records yet. Generate them from the Fees page.
                        </TableCell>
                      </TableRow>
                    )}
                    {feeHistory.map((fee) => (
                      <TableRow key={fee.id}>
                        <TableCell className="font-medium">
                          {fee.month} {fee.year}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(fee.amount_due)}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(fee.amount_paid)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={fee.status} />
                        </TableCell>
                        <TableCell className="text-sm text-slate-600">
                          {formatDate(fee.paid_date)}
                        </TableCell>
                        <TableCell className="max-w-[200px] truncate text-sm text-slate-600">
                          {fee.notes ?? "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="h-4 w-4" />
                WhatsApp Log
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {logs.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No messages sent to this parent yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {logs.map((log) => (
                    <li key={log.id} className="py-3">
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-500">
                          {new Date(log.sent_at).toLocaleString("en-GB")}
                        </span>
                        <Badge
                          variant="secondary"
                          className={
                            log.status === "sent"
                              ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                              : "bg-red-100 text-red-700 hover:bg-red-100"
                          }
                        >
                          {log.status}
                        </Badge>
                      </div>
                      <p className="text-sm text-slate-700">{log.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
