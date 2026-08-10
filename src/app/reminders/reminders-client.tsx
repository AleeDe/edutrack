"use client";

import { AlertCircle, CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_MESSAGE_TEMPLATE,
  formatCurrency,
  renderTemplate,
} from "@/lib/format";
import type { FeeRow } from "@/lib/types";

type SendState = "idle" | "sending" | "sent" | "failed";

export function RemindersClient({
  rows,
  month,
  year,
  whatsappConfigured,
}: {
  rows: FeeRow[];
  month: string;
  year: number;
  whatsappConfigured: boolean;
}) {
  const router = useRouter();
  const [template, setTemplate] = useState(DEFAULT_MESSAGE_TEMPLATE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, SendState>>({});
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  // Only students with a number can actually be messaged.
  const sendable = useMemo(
    () => rows.filter((row) => Boolean(row.whatsapp_number)),
    [rows]
  );
  const missingNumber = rows.length - sendable.length;

  const allSelected =
    sendable.length > 0 && selected.size === sendable.length;

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(sendable.map((r) => r.id)));
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function messageFor(row: FeeRow): string {
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);
    return renderTemplate(template, {
      fatherName: row.father_name,
      studentName: row.name,
      month,
      amount: Math.max(due - paid, 0),
      className: row.class_name,
    });
  }

  async function sendSelected() {
    const targets = sendable.filter((row) => selected.has(row.id));
    if (targets.length === 0) {
      toast.error("Select at least one student.");
      return;
    }

    setSending(true);
    setProgress({ done: 0, total: targets.length });
    setStates({});

    let succeeded = 0;
    let failed = 0;

    // Sequential on purpose: Evolution/WhatsApp rate-limits bulk sends, and
    // this keeps per-student progress meaningful.
    for (const row of targets) {
      setStates((prev) => ({ ...prev, [row.id]: "sending" }));

      try {
        const response = await fetch("/api/send-whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            number: row.whatsapp_number,
            message: messageFor(row),
            studentId: row.id,
          }),
        });

        const result = await response.json().catch(() => ({ success: false }));

        if (response.ok && result.success) {
          succeeded += 1;
          setStates((prev) => ({ ...prev, [row.id]: "sent" }));
        } else {
          failed += 1;
          setStates((prev) => ({ ...prev, [row.id]: "failed" }));
        }
      } catch {
        failed += 1;
        setStates((prev) => ({ ...prev, [row.id]: "failed" }));
      }

      setProgress((prev) => ({ ...prev, done: prev.done + 1 }));
    }

    setSending(false);

    if (failed === 0) toast.success(`Sent ${succeeded} reminder(s).`);
    else if (succeeded === 0) toast.error(`All ${failed} reminder(s) failed.`);
    else toast.warning(`Sent ${succeeded}, failed ${failed}.`);

    router.refresh();
  }

  return (
    <div className="space-y-6">
      {!whatsappConfigured && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">WhatsApp is not configured.</p>
              <p>
                Add <code>EVOLUTION_API_URL</code>, <code>EVOLUTION_API_KEY</code>{" "}
                and <code>EVOLUTION_INSTANCE_NAME</code> to{" "}
                <code>.env.local</code> and restart the dev server. You can still
                review and edit the message below.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Message Template</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <Textarea
            rows={3}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          />
          <p className="text-xs text-slate-500">
            Placeholders: <code>[Father Name]</code>, <code>[Student Name]</code>,{" "}
            <code>[Month]</code>, <code>[Amount]</code>, <code>[Class]</code>
          </p>
          {sendable.length > 0 && (
            <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
              <span className="mb-1 block text-xs font-medium text-slate-500">
                Preview — {sendable[0].name}
              </span>
              {messageFor(sendable[0])}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">
            Pending Students — {month} {year}
          </CardTitle>
          <div className="flex items-center gap-3">
            {sending && (
              <span className="text-sm text-slate-500">
                Sending {progress.done}/{progress.total}…
              </span>
            )}
            <Button
              onClick={sendSelected}
              disabled={sending || selected.size === 0 || !whatsappConfigured}
            >
              {sending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              Send Selected ({selected.size})
            </Button>
          </div>
        </CardHeader>

        <CardContent className="pt-0">
          {missingNumber > 0 && (
            <p className="mb-3 text-xs text-amber-700">
              {missingNumber} student{missingNumber === 1 ? "" : "s"} hidden —
              no WhatsApp number on file.
            </p>
          )}

          <div className="mb-3 flex items-center gap-2">
            <Checkbox
              id="select-all"
              checked={allSelected}
              onCheckedChange={toggleAll}
              disabled={sendable.length === 0 || sending}
            />
            <Label htmlFor="select-all" className="text-sm font-normal">
              Select all ({sendable.length})
            </Label>
          </div>

          <div className="table-scroll overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Student</TableHead>
                  <TableHead>Father</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>WhatsApp</TableHead>
                  <TableHead className="text-right">Pending</TableHead>
                  <TableHead className="w-24">Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sendable.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      No pending fees for {month} {year}. Nothing to remind.
                    </TableCell>
                  </TableRow>
                )}

                {sendable.map((row) => {
                  const due = Number(row.fee?.amount_due ?? row.final_fee);
                  const paid = Number(row.fee?.amount_paid ?? 0);
                  const state = states[row.id] ?? "idle";

                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <Checkbox
                          checked={selected.has(row.id)}
                          onCheckedChange={() => toggleOne(row.id)}
                          disabled={sending}
                          aria-label={`Select ${row.name}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-slate-600">
                        {row.father_name}
                      </TableCell>
                      <TableCell>{row.class_name}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">
                        {row.whatsapp_number}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(Math.max(due - paid, 0))}
                      </TableCell>
                      <TableCell>
                        {state === "sending" && (
                          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                        )}
                        {state === "sent" && (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        )}
                        {state === "failed" && (
                          <XCircle className="h-4 w-4 text-red-600" />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
