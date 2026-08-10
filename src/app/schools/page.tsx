import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { School } from "@/lib/types";

import { SchoolFormDialog } from "./school-form-dialog";
import { SchoolRowActions } from "./school-row-actions";

export const dynamic = "force-dynamic";

export default async function SchoolsPage() {
  const supabase = createSupabaseAdminClient();

  const [schoolsResult, studentsResult] = await Promise.all([
    supabase.from("schools").select("*").order("name"),
    supabase.from("students").select("school_id").not("school_id", "is", null),
  ]);

  if (schoolsResult.error) {
    return (
      <>
        <PageHeader title="Schools" />
        <Card className="p-6 text-sm text-red-600">
          Could not load schools: {schoolsResult.error.message}
        </Card>
      </>
    );
  }

  const schools = (schoolsResult.data ?? []) as School[];

  const counts = new Map<string, number>();
  for (const row of (studentsResult.data ?? []) as { school_id: string }[]) {
    counts.set(row.school_id, (counts.get(row.school_id) ?? 0) + 1);
  }

  return (
    <>
      <PageHeader
        title="Schools"
        description={`${schools.length} school${
          schools.length === 1 ? "" : "s"
        }`}
      >
        <SchoolFormDialog />
      </PageHeader>

      <Card>
        <div className="table-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="text-right">Students</TableHead>
                <TableHead>Added</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schools.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No schools yet. Add one to start assigning students.
                  </TableCell>
                </TableRow>
              )}

              {schools.map((school) => {
                const studentCount = counts.get(school.id) ?? 0;

                return (
                  <TableRow key={school.id}>
                    <TableCell className="font-medium">{school.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {studentCount}
                    </TableCell>
                    <TableCell className="text-slate-500">
                      {formatDate(school.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <SchoolRowActions
                        school={school}
                        studentCount={studentCount}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}
