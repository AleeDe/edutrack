"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatClock, type ResolvedDay } from "@/lib/attendance-shared";
import type { AttendanceRecord } from "@/lib/types";

import { refreshRegister, setAttendanceStatus } from "./actions";

/** Poll interval for the register — the door and the desk stay in sync. */
const REFRESH_MS = 30_000;

export interface RegisterRow {
  id: string;
  name: string;
  class_name: string;
  unique_code: string;
  record: AttendanceRecord | null;
}

export function RegisterTable({
  initialRows,
  day,
}: {
  initialRows: RegisterRow[];
  day: ResolvedDay;
}) {
  const [rows, setRows] = useState(initialRows);
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async (announce = false) => {
    setRefreshing(true);
    try {
      const result = await refreshRegister();
      if (!result.ok) {
        if (announce) toast.error(result.error);
        return;
      }

      const byStudent = new Map(
        result.data.records.map((row) => [row.student_id, row])
      );
      setRows(
        result.data.students.map((student) => ({
          id: student.id,
          name: student.name,
          class_name: student.class_name,
          unique_code: student.unique_code,
          record: byStudent.get(student.id) ?? null,
        }))
      );
      if (announce) toast.success("Register refreshed.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Auto-refresh. Skipped while the tab is hidden so a page left open
  // overnight isn't polling for nothing.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);

    return () => clearInterval(timer);
  }, [refresh]);

  /** Replaces one row in place, so a manual mark shows without a full reload. */
  const applyRecord = useCallback(
    (studentId: string, record: AttendanceRecord) => {
      setRows((current) =>
        current.map((row) =>
          row.id === studentId ? { ...row, record } : row
        )
      );
    },
    []
  );

  const term = query.trim().toLowerCase();
  const visible = term
    ? rows.filter(
        (row) =>
          row.name.toLowerCase().includes(term) ||
          row.class_name.toLowerCase().includes(term) ||
          row.unique_code.toLowerCase().includes(term)
      )
    : rows;

  const present = rows.filter(
    (row) => row.record?.status === "present" || row.record?.status === "late"
  ).length;
  const absent = rows.filter((row) => row.record?.status === "absent").length;
  const notMarked = rows.length - present - absent;

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        <SummaryTile label="Present" value={present} tone="emerald" />
        <SummaryTile label="Absent" value={absent} tone="red" />
        <SummaryTile label="Not Marked" value={notMarked} tone="slate" />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, class or code…"
          className="flex-1"
        />
        <Button
          variant="outline"
          onClick={() => void refresh(true)}
          disabled={refreshing}
        >
          {refreshing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Refresh
        </Button>
      </div>

      {day.isOff && (
        <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Today is off{day.reason ? ` — ${day.reason}` : ""}. Marking is still
          possible, but the day won&apos;t count in reports.
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Check In</TableHead>
                <TableHead>Check Out</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    No students match your search.
                  </TableCell>
                </TableRow>
              )}

              {visible.map((row) => (
                <RegisterRowView
                  key={row.id}
                  row={row}
                  onApply={applyRecord}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <p className="text-center text-xs text-slate-400">
        Auto-refreshes every 30 seconds.
      </p>
    </div>
  );
}

function RegisterRowView({
  row,
  onApply,
}: {
  row: RegisterRow;
  onApply: (studentId: string, record: AttendanceRecord) => void;
}) {
  const [pending, startTransition] = useTransition();

  function mark(status: "present" | "absent") {
    startTransition(async () => {
      const result = await setAttendanceStatus(row.id, status);
      if (result.ok) {
        onApply(row.id, result.data);
        toast.success(
          `${row.name} marked ${status === "present" ? "present" : "absent"}.`
        );
      } else {
        toast.error(result.error);
      }
    });
  }

  const status = row.record?.status ?? null;
  const isPresent = status === "present" || status === "late";

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium text-slate-900">{row.name}</div>
        <div className="font-mono text-xs text-slate-500">
          {row.unique_code}
        </div>
      </TableCell>
      <TableCell className="text-slate-600">{row.class_name}</TableCell>
      <TableCell>
        <RegisterStatusBadge status={status} />
      </TableCell>
      <TableCell className="tabular-nums text-slate-600">
        {formatClock(row.record?.check_in)}
      </TableCell>
      <TableCell className="tabular-nums text-slate-600">
        {formatClock(row.record?.check_out)}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant={isPresent ? "secondary" : "outline"}
            onClick={() => mark("present")}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              "Present"
            )}
          </Button>
          <Button
            size="sm"
            variant={status === "absent" ? "secondary" : "outline"}
            onClick={() => mark("absent")}
            disabled={pending}
          >
            Absent
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function RegisterStatusBadge({ status }: { status: string | null }) {
  if (status === "present") {
    return (
      <Badge
        variant="secondary"
        className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
      >
        ✅ Present
      </Badge>
    );
  }
  if (status === "late") {
    return (
      <Badge
        variant="secondary"
        className="bg-orange-100 text-orange-700 hover:bg-orange-100"
      >
        🕐 Late
      </Badge>
    );
  }
  if (status === "absent") {
    return (
      <Badge
        variant="secondary"
        className="bg-red-100 text-red-700 hover:bg-red-100"
      >
        ❌ Absent
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="bg-slate-100 text-slate-500 hover:bg-slate-100"
    >
      ⏳ Not marked
    </Badge>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "emerald" | "red" | "slate";
}) {
  const tones = {
    emerald: "text-emerald-600",
    red: "text-red-600",
    slate: "text-slate-500",
  } as const;

  return (
    <Card className="p-4 text-center">
      <div className={`text-3xl font-semibold tabular-nums ${tones[tone]}`}>
        {value}
      </div>
      <div className="text-xs text-slate-500">{label}</div>
    </Card>
  );
}
