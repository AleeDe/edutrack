"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { toast } from "sonner";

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
import { formatDayDate } from "@/lib/attendance-shared";
import { normalizeWhatsAppNumber } from "@/lib/format";
import { INSTITUTE } from "@/lib/institute";

export interface AlertRow {
  id: string;
  name: string;
  class_name: string;
  unique_code: string;
  father_name: string;
  whatsapp_number: string | null;
  daysAbsent: number;
  dates: string[];
}

/**
 * Short and concerned, not accusatory. The parent may not know the child has
 * been missing class, so this asks after them rather than reporting a fault.
 */
function buildMessage(row: AlertRow): string {
  return [
    `Assalam o Alaikum *${row.father_name}* sahab! 🙏`,
    "",
    `*${row.name}* (${row.class_name}) pichhlay *${row.daysAbsent} class din*`,
    "se class mein nahi aaye.",
    "",
    "Umeed hai sab khairiyat hai? Agar koi masla ho to hamein zaroor",
    "batayein — hum madad ke liye hazir hain. 🤲",
    "",
    `_${INSTITUTE.name}_`,
  ].join("\n");
}

export function AlertsClient({ rows }: { rows: AlertRow[] }) {
  const sendReminder = useCallback((row: AlertRow) => {
    const number = normalizeWhatsAppNumber(row.whatsapp_number);
    if (!number) {
      toast.error(`No valid WhatsApp number for ${row.name}.`);
      return;
    }

    const text = encodeURIComponent(buildMessage(row));
    window.open(
      `https://wa.me/${number}?text=${text}`,
      "_blank",
      "noopener,noreferrer"
    );
  }, []);

  return (
    <div className="space-y-4">
      <Card className="p-4 text-sm text-slate-600">
        <strong className="text-slate-900">{rows.length}</strong> student
        {rows.length === 1 ? "" : "s"} need following up. Absences are counted
        across class days only — holidays and days off don&apos;t count.
      </Card>

      <Card className="overflow-hidden">
        <div className="table-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Father Name</TableHead>
                <TableHead>WhatsApp</TableHead>
                <TableHead className="text-center">Days Absent</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const number = normalizeWhatsAppNumber(row.whatsapp_number);

                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/students/${row.id}`}
                        className="font-medium text-slate-900 hover:underline"
                      >
                        {row.name}
                      </Link>
                      <div className="font-mono text-xs text-slate-500">
                        {row.unique_code}
                      </div>
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {row.class_name}
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {row.father_name}
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {row.whatsapp_number ?? (
                        <span className="text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge
                        variant="secondary"
                        className="bg-red-100 text-red-700 hover:bg-red-100"
                      >
                        {row.daysAbsent} days
                      </Badge>
                      <div className="mt-1 text-[10px] text-slate-400">
                        since {formatDayDate(row.dates[0])}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => sendReminder(row)}
                        disabled={!number}
                        title={
                          number
                            ? `Message ${row.father_name}`
                            : "No valid WhatsApp number saved."
                        }
                      >
                        <MessageCircle className="mr-2 h-4 w-4" />
                        📱 Send Reminder
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
