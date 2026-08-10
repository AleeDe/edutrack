import { Eye } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/format";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { School, SiblingGroup, Student } from "@/lib/types";

import { PrintAllQrButton, PrintQrButton } from "./qr-print";
import { StudentFormDialog } from "./student-form-dialog";
import { StudentsFilters } from "./students-filters";

export const dynamic = "force-dynamic";

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: { q?: string; class?: string; status?: string };
}) {
  const supabase = createSupabaseAdminClient();

  let query = supabase.from("students").select("*").order("unique_code");

  const status = searchParams.status ?? "active";
  if (status === "active") query = query.eq("active", true);
  else if (status === "inactive") query = query.eq("active", false);

  if (searchParams.class) query = query.eq("class_name", searchParams.class);

  if (searchParams.q) {
    // Escape PostgREST's `or` delimiters so a comma or paren can't break out.
    const term = searchParams.q.replace(/[,()]/g, " ").trim();
    if (term) {
      query = query.or(
        `name.ilike.%${term}%,father_name.ilike.%${term}%,class_name.ilike.%${term}%,unique_code.ilike.%${term}%`
      );
    }
  }

  const { data, error } = await query;

  if (error) {
    return (
      <>
        <PageHeader title="Students" />
        <Card className="p-6 text-sm text-red-600">
          Could not load students: {error.message}
        </Card>
      </>
    );
  }

  const students = (data ?? []) as Student[];

  // Class list for the filter comes from all students, not the filtered set,
  // so choosing a class doesn't collapse the dropdown to one option.
  const [rosterResult, schoolsResult, groupsResult] = await Promise.all([
    supabase.from("students").select("id, name, class_name").order("name"),
    supabase.from("schools").select("*").order("name"),
    supabase.from("siblings").select("*").order("family_name"),
  ]);

  const roster = (rosterResult.data ?? []) as Pick<
    Student,
    "id" | "name" | "class_name"
  >[];
  const classes = Array.from(new Set(roster.map((s) => s.class_name))).sort();

  const schools = (schoolsResult.data ?? []) as School[];
  const siblingGroups = (groupsResult.data ?? []) as SiblingGroup[];

  const schoolNames = new Map(schools.map((s) => [s.id, s.name]));
  const groupNames = new Map(siblingGroups.map((g) => [g.id, g.family_name]));

  return (
    <>
      <PageHeader
        title="Students"
        description={`${students.length} student${
          students.length === 1 ? "" : "s"
        } shown`}
      >
        {/* Prints cards for the active students currently listed, so the
            search and class filters carry through to the print run. */}
        <PrintAllQrButton
          students={students
            .filter((student) => student.active)
            .map((student) => ({
              id: student.id,
              name: student.name,
              class_name: student.class_name,
              unique_code: student.unique_code,
              father_name: student.father_name,
            }))}
        />
        <StudentFormDialog
          siblings={roster}
          schools={schools}
          siblingGroups={siblingGroups}
        />
      </PageHeader>

      <StudentsFilters classes={classes} />

      {/* Phone layout — a twelve-column table can't be read on a 390px screen,
          so each student becomes a card carrying the fields that actually get
          looked up on a phone (who, class, fee, status) with the rest a tap
          away on the detail page. */}
      <div className="space-y-2 lg:hidden">
        {students.length === 0 && (
          <Card className="p-8 text-center text-sm text-slate-500">
            No students found. Add your first student to get started.
          </Card>
        )}

        {students.map((student) => (
          <Card key={student.id} className="p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <Link
                  href={`/students/${student.id}`}
                  className="block truncate font-medium text-slate-900 hover:underline"
                >
                  {student.name}
                </Link>
                <p className="truncate text-xs text-slate-500">
                  <span className="font-mono">{student.unique_code}</span> ·{" "}
                  {student.class_name}
                </p>
                <p className="truncate text-xs text-slate-500">
                  s/o {student.father_name}
                </p>
              </div>
              {student.active ? (
                <Badge
                  variant="secondary"
                  className="shrink-0 bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                >
                  Active
                </Badge>
              ) : (
                <Badge variant="secondary" className="shrink-0">
                  Inactive
                </Badge>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 border-t pt-2">
              <div className="text-sm">
                <span className="text-slate-500">Fee: </span>
                <span className="font-semibold text-slate-900">
                  {formatCurrency(student.final_fee)}
                </span>
                {Number(student.discount) > 0 && (
                  <span className="ml-1 text-xs text-slate-500">
                    (−{formatCurrency(student.discount)})
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="sm" asChild className="h-9 px-2">
                  <Link
                    href={`/students/${student.id}`}
                    aria-label={`View ${student.name}`}
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                </Button>
                <PrintQrButton
                  student={{
                    id: student.id,
                    name: student.name,
                    class_name: student.class_name,
                    unique_code: student.unique_code,
                    father_name: student.father_name,
                  }}
                />
                <StudentFormDialog
                  student={student}
                  siblings={roster.filter((s) => s.id !== student.id)}
                  schools={schools}
                  siblingGroups={siblingGroups}
                  trigger={
                    <Button variant="ghost" size="sm" className="h-9 px-2">
                      Edit
                    </Button>
                  }
                />
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="hidden lg:block">
        <div className="table-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>School</TableHead>
                <TableHead>Sibling Group</TableHead>
                <TableHead>Father Name</TableHead>
                <TableHead>WhatsApp</TableHead>
                <TableHead className="text-right">Monthly</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead className="text-right">Final Fee</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={12}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No students found. Add your first student to get started.
                  </TableCell>
                </TableRow>
              )}

              {students.map((student) => (
                <TableRow key={student.id}>
                  <TableCell className="font-mono text-xs text-slate-500">
                    {student.unique_code}
                  </TableCell>
                  <TableCell className="font-medium">
                    <Link
                      href={`/students/${student.id}`}
                      className="hover:underline"
                    >
                      {student.name}
                    </Link>
                  </TableCell>
                  <TableCell>{student.class_name}</TableCell>
                  <TableCell className="text-slate-600">
                    {/* Falls back to the free-text school_name for students
                        recorded before the schools table existed. */}
                    {student.school_id
                      ? schoolNames.get(student.school_id) ?? "—"
                      : student.school_name ?? "—"}
                  </TableCell>
                  <TableCell className="text-slate-600">
                    {student.sibling_group_id ? (
                      <Link
                        href="/siblings"
                        className="hover:underline"
                      >
                        {groupNames.get(student.sibling_group_id) ?? "—"}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-slate-600">
                    {student.father_name}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-600">
                    {student.whatsapp_number ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(student.monthly_fee)}
                  </TableCell>
                  <TableCell className="text-right text-slate-600">
                    {Number(student.discount) > 0
                      ? formatCurrency(student.discount)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(student.final_fee)}
                  </TableCell>
                  <TableCell>
                    {student.active ? (
                      <Badge
                        variant="secondary"
                        className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                      >
                        Active
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/students/${student.id}`}>
                          <Eye className="h-4 w-4" />
                        </Link>
                      </Button>
                      <PrintQrButton
                        student={{
                          id: student.id,
                          name: student.name,
                          class_name: student.class_name,
                          unique_code: student.unique_code,
                          father_name: student.father_name,
                        }}
                      />
                      <StudentFormDialog
                        student={student}
                        siblings={roster.filter((s) => s.id !== student.id)}
                        schools={schools}
                        siblingGroups={siblingGroups}
                        trigger={
                          <Button variant="ghost" size="sm">
                            Edit
                          </Button>
                        }
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}
