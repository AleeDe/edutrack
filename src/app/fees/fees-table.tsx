"use client";

import {
  Check,
  Loader2,
  Percent,
  StickyNote,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { formatCurrency } from "@/lib/format";
import type { FeeRow } from "@/lib/types";

import { markFamilyPaid, recordPayment, setMonthlyDiscount } from "./actions";

/** One family's rows for the period, with their totals pre-computed. */
interface FamilyBlock {
  key: string;
  name: string;
  /** False for a student with no sibling group — billed on their own. */
  isFamily: boolean;
  rows: FeeRow[];
  /** Combined monthly fee before any discount. */
  grossFee: number;
  /** Combined sibling discount across the family. */
  discount: number;
  due: number;
  paid: number;
  balance: number;
  /** Fee ids that still owe something, i.e. what "settle family" would touch. */
  unsettledFeeIds: string[];
  /** True when at least one sibling has no fee record yet. */
  hasMissingRecords: boolean;
}

export function FeesTable({
  rows,
  month,
  year,
  familyNames,
}: {
  rows: FeeRow[];
  month: string;
  year: number;
  familyNames: Record<string, string>;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [dialogRow, setDialogRow] = useState<FeeRow | null>(null);
  const [partialAmount, setPartialAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  // Families first: that's how guardians actually pay at the counter.
  const [groupByFamily, setGroupByFamily] = useState(true);
  const [familyDialog, setFamilyDialog] = useState<FamilyBlock | null>(null);
  const [discountRow, setDiscountRow] = useState<FeeRow | null>(null);
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [familyNotes, setFamilyNotes] = useState("");
  const [settlingKey, setSettlingKey] = useState<string | null>(null);

  /**
   * Groups rows by sibling group, mirroring how /invoices builds families: a
   * student with no group is their own family, keyed by student id.
   */
  const families = useMemo(() => {
    const map = new Map<string, FamilyBlock>();

    for (const row of rows) {
      const key = row.sibling_group_id ?? row.id;
      const block =
        map.get(key) ??
        ({
          key,
          name: row.sibling_group_id
            ? familyNames[row.sibling_group_id] ?? row.name
            : row.name,
          isFamily: Boolean(row.sibling_group_id),
          rows: [],
          grossFee: 0,
          discount: 0,
          due: 0,
          paid: 0,
          balance: 0,
          unsettledFeeIds: [],
          hasMissingRecords: false,
        } satisfies FamilyBlock);

      const due = Number(row.fee?.amount_due ?? row.final_fee);
      const paid = Number(row.fee?.amount_paid ?? 0);

      block.rows.push(row);
      // Gross derived from due + discount, matching the per-row cells, so the
      // family header reconciles as Fee − Discount = Due.
      block.grossFee += due + Number(row.sibling_discount_amount);
      block.discount += Number(row.sibling_discount_amount);
      block.due += due;
      block.paid += paid;
      block.balance += Math.max(due - paid, 0);

      if (!row.fee) block.hasMissingRecords = true;
      else if (paid < due) block.unsettledFeeIds.push(row.fee.id);

      map.set(key, block);
    }

    // Families with money outstanding float to the top — the ones the admin is
    // actually chasing — then alphabetically within each half.
    return Array.from(map.values()).sort((a, b) => {
      if (a.balance > 0 !== b.balance > 0) return a.balance > 0 ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [rows, familyNames]);

  function openDiscount(row: FeeRow) {
    setDiscountRow(row);
    const current = Number(row.fee?.monthly_discount ?? 0);
    setDiscountAmount(current > 0 ? String(current) : "");
    setDiscountReason(row.fee?.discount_reason ?? "");
  }

  async function saveDiscount() {
    if (!discountRow?.fee) return;

    const amount = Number(discountAmount || 0);
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid discount.");
      return;
    }

    setSavingDiscount(true);
    const result = await setMonthlyDiscount(
      discountRow.fee.id,
      amount,
      discountReason
    );
    setSavingDiscount(false);

    if (result.ok) {
      toast.success(
        amount > 0
          ? `${discountRow.name}: ${formatCurrency(amount)} discount applied for ${month}.`
          : `${discountRow.name}: discount removed.`
      );
      setDiscountRow(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  function openFamilyDialog(family: FamilyBlock) {
    setFamilyDialog(family);
    setFamilyNotes("");
  }

  async function settleFamily() {
    if (!familyDialog) return;

    setSettlingKey(familyDialog.key);
    const result = await markFamilyPaid(
      familyDialog.unsettledFeeIds,
      familyNotes
    );
    setSettlingKey(null);

    if (result.ok) {
      const { settled, skipped } = result.data;
      toast.success(
        `${familyDialog.name}: ${settled} fee${settled === 1 ? "" : "s"} settled` +
          (skipped > 0 ? ` · ${skipped} already paid` : "")
      );
      setFamilyDialog(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  function markPaid(row: FeeRow) {
    if (!row.fee) return;
    setPendingId(row.fee.id);

    startTransition(async () => {
      const result = await recordPayment(row.fee!.id, Number(row.fee!.amount_due));
      setPendingId(null);

      if (result.ok) {
        toast.success(`${row.name} marked as paid.`);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function openPartial(row: FeeRow) {
    setDialogRow(row);
    setPartialAmount(
      row.fee && Number(row.fee.amount_paid) > 0
        ? String(row.fee.amount_paid)
        : ""
    );
    setNotes(row.fee?.notes ?? "");
  }

  async function savePartial() {
    if (!dialogRow?.fee) return;

    const amount = Number(partialAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid amount.");
      return;
    }
    if (amount > Number(dialogRow.fee.amount_due)) {
      toast.error("Amount paid cannot exceed the amount due.");
      return;
    }

    setSaving(true);
    const result = await recordPayment(dialogRow.fee.id, amount, notes);
    setSaving(false);

    if (result.ok) {
      toast.success(`Payment recorded for ${dialogRow.name}.`);
      setDialogRow(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  /** The student cells, shared by the flat and grouped views. */
  function studentCells(row: FeeRow, indented: boolean) {
    // `due` is what the student actually owes — already net of the discount.
    // `paid` is cash received and never includes a discount: a discount is not
    // a payment, so it must not inflate what looks collected.
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);
    const balance = Math.max(due - paid, 0);
    const busy = pendingId === row.fee?.id;

    // Fee and Discount are shown alongside Due purely to explain how Due was
    // reached. They're derived from `due` rather than read independently, so
    // the row always reconciles as Fee − Discount = Due even when a record
    // predates the current discount.
    const siblingDiscount = Number(row.sibling_discount_amount);
    const monthlyDiscount = Number(row.fee?.monthly_discount ?? 0);
    const discount = siblingDiscount + monthlyDiscount;
    const grossFee = due + discount;

    // The fee record's amount is frozen at generation time, so it can lag the
    // student's current fee after a discount change. Flag it rather than
    // quietly showing a figure that no longer matches.
    const isStale = row.fee !== null && paid === 0 && due !== Number(row.final_fee);

    return (
      <>
        <TableCell className="font-mono text-xs text-slate-500">
          {row.unique_code}
        </TableCell>
        <TableCell className={indented ? "pl-8 font-medium" : "font-medium"}>
          <Link href={`/students/${row.id}`} className="hover:underline">
            {row.name}
          </Link>
          {/* In the grouped view the guardian is already on the family header. */}
          {!indented && (
            <div className="text-xs text-slate-500">{row.father_name}</div>
          )}
        </TableCell>
        <TableCell>{row.class_name}</TableCell>
        <TableCell className="text-right tabular-nums text-slate-600">
          {formatCurrency(grossFee)}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {discount > 0 ? (
            <span className="text-emerald-600">
              −{formatCurrency(discount)}
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          )}
          {/* The two discounts are broken out only when both apply, so the
              common single-discount case stays uncluttered. */}
          {monthlyDiscount > 0 && siblingDiscount > 0 && (
            <div className="text-[10px] text-slate-500">
              {formatCurrency(siblingDiscount)} sibling ·{" "}
              {formatCurrency(monthlyDiscount)} this month
            </div>
          )}
          {monthlyDiscount > 0 && siblingDiscount === 0 && (
            <div
              className="text-[10px] text-slate-500"
              title={row.fee?.discount_reason ?? undefined}
            >
              this month only
            </div>
          )}
        </TableCell>
        <TableCell className="border-l border-slate-200 text-right tabular-nums">
          <span className={isStale ? "text-amber-700" : undefined}>
            {formatCurrency(due)}
          </span>
          {/* When the record is stale, show what it should be so the gap is
              obvious at the point of collection. */}
          {isStale && (
            <div
              className="text-[10px] text-amber-700"
              title="This record was generated before the current discount."
            >
              now {formatCurrency(Number(row.final_fee))}
            </div>
          )}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {formatCurrency(paid)}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums">
          {formatCurrency(balance)}
        </TableCell>
        <TableCell>
          <StatusBadge status={row.fee?.status ?? null} />
        </TableCell>
        <TableCell className="max-w-[160px] truncate text-sm text-slate-600">
          {row.fee?.notes ?? "—"}
        </TableCell>
        <TableCell className="text-right">
          {row.fee ? (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || row.fee.status === "paid"}
                onClick={() => markPaid(row)}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span className="ml-1 hidden sm:inline">Paid</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => openPartial(row)}
              >
                <StickyNote className="h-4 w-4" />
                <span className="ml-1 hidden sm:inline">Partial</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => openDiscount(row)}
                title={
                  monthlyDiscount > 0
                    ? `One-time discount: ${formatCurrency(monthlyDiscount)}${
                        row.fee?.discount_reason
                          ? ` — ${row.fee.discount_reason}`
                          : ""
                      }`
                    : `Give a one-time discount for ${month} only`
                }
              >
                <Percent
                  className={
                    "h-4 w-4" + (monthlyDiscount > 0 ? " text-emerald-600" : "")
                  }
                />
                <span className="sr-only">Monthly discount</span>
              </Button>
            </div>
          ) : (
            <span className="text-xs text-slate-400">Generate fees first</span>
          )}
        </TableCell>
      </>
    );
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-slate-500">
          {groupByFamily
            ? `${families.length} famil${
                families.length === 1 ? "y" : "ies"
              } · settle siblings together`
            : `${rows.length} student${rows.length === 1 ? "" : "s"}`}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setGroupByFamily((previous) => !previous)}
        >
          <Users className="mr-2 h-4 w-4" />
          {groupByFamily ? "Show flat list" : "Group by family"}
        </Button>
      </div>

      <Card>
        <div className="table-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Class</TableHead>
                {/* Fee and Discount explain how Due was reached; the border
                    marks where the informational columns end and the money
                    actually owed and collected begins. */}
                <TableHead className="text-right">Fee</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead className="border-l border-slate-200 text-right">
                  Due
                </TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={11}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No active students found.
                  </TableCell>
                </TableRow>
              )}

              {!groupByFamily &&
                rows.map((row) => (
                  <TableRow key={row.id}>{studentCells(row, false)}</TableRow>
                ))}

              {groupByFamily &&
                families.map((family) => (
                  <Fragment key={family.key}>
                    {/* Family header — only for actual sibling groups. A lone
                        student needs no banner above their own row. */}
                    {family.isFamily && (
                      <TableRow className="border-t-2 border-slate-200 bg-slate-50 hover:bg-slate-50">
                        <TableCell colSpan={3}>
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <Users className="h-4 w-4 text-slate-400" />
                            {family.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {family.rows.length} students ·{" "}
                            {family.rows[0]?.father_name}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold text-slate-600">
                          {formatCurrency(family.grossFee)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {family.discount > 0 ? (
                            <span className="text-emerald-600">
                              −{formatCurrency(family.discount)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="border-l border-slate-200 text-right tabular-nums font-semibold">
                          {formatCurrency(family.due)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {formatCurrency(family.paid)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {formatCurrency(family.balance)}
                        </TableCell>
                        <TableCell colSpan={2}>
                          {family.balance <= 0 && (
                            <span className="text-xs font-medium text-emerald-600">
                              Fully settled
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            disabled={
                              family.unsettledFeeIds.length === 0 ||
                              settlingKey === family.key
                            }
                            onClick={() => openFamilyDialog(family)}
                            title={
                              family.hasMissingRecords
                                ? "Some siblings have no fee record yet — generate fees first."
                                : "Settle every sibling's fee at once"
                            }
                          >
                            {settlingKey === family.key ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Wallet className="h-4 w-4" />
                            )}
                            <span className="ml-1 hidden sm:inline">
                              Pay All
                            </span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    )}

                    {family.rows.map((row) => (
                      <TableRow key={row.id}>
                        {studentCells(row, family.isFamily)}
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* One-time discount for this month only. Deliberately separate from the
          student's standing fee, which the sibling discount governs. */}
      <Dialog
        open={discountRow !== null}
        onOpenChange={(open) => !open && setDiscountRow(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>One-Time Discount</DialogTitle>
            <DialogDescription>
              {discountRow?.name} · applies to {month} {year} only. Next month
              returns to the normal fee.
            </DialogDescription>
          </DialogHeader>

          {discountRow && (
            <div className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="discount-amount">Discount (Rs.)</Label>
                <Input
                  id="discount-amount"
                  type="number"
                  min={0}
                  max={Number(discountRow.fee?.gross_fee ?? 0)}
                  step="1"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  placeholder="0"
                />
                <p className="text-xs text-slate-500">
                  Fee for this month is{" "}
                  {formatCurrency(Number(discountRow.fee?.gross_fee ?? 0))}.
                  Leave blank or enter 0 to remove an existing discount.
                </p>
              </div>

              {/* The resulting figure, so the effect is visible before saving
                  rather than only after the page refreshes. */}
              <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-sm">
                <span className="text-slate-600">Payable after discount</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatCurrency(
                    Math.max(
                      Number(discountRow.fee?.gross_fee ?? 0) -
                        (Number(discountAmount) || 0),
                      0
                    )
                  )}
                </span>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="discount-reason">Reason</Label>
                <Input
                  id="discount-reason"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder="e.g. hardship, exam month, scholarship"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDiscountRow(null)}
              disabled={savingDiscount}
            >
              Cancel
            </Button>
            <Button onClick={saveDiscount} disabled={savingDiscount}>
              {savingDiscount && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Save Discount
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Family settle — shows exactly what will be charged before committing,
          since this writes several records at once. */}
      <Dialog
        open={familyDialog !== null}
        onOpenChange={(open) => !open && setFamilyDialog(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Settle {familyDialog?.name}</DialogTitle>
            <DialogDescription>
              {month} {year} · marks every unpaid sibling as fully paid.
            </DialogDescription>
          </DialogHeader>

          {familyDialog && (
            <div className="grid gap-4">
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {familyDialog.rows.map((row) => {
                  const due = Number(row.fee?.amount_due ?? row.final_fee);
                  const paid = Number(row.fee?.amount_paid ?? 0);
                  const owing = Math.max(due - paid, 0);

                  return (
                    <li
                      key={row.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 truncate text-slate-700">
                        {row.name}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {owing > 0 ? (
                          <span className="font-medium text-slate-900">
                            {formatCurrency(owing)}
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-600">
                            already paid
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <div className="flex items-center justify-between rounded-md bg-slate-900 px-3 py-2">
                <span className="text-sm font-semibold uppercase tracking-wide text-white">
                  Total to collect
                </span>
                <span className="text-lg font-bold tabular-nums text-white">
                  {formatCurrency(familyDialog.balance)}
                </span>
              </div>

              {familyDialog.hasMissingRecords && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Some siblings have no fee record for {month} {year} yet and
                  will be skipped. Use <strong>Generate Fees</strong> first to
                  include them.
                </p>
              )}

              <div className="grid gap-2">
                <Label htmlFor="family-notes">Notes</Label>
                <Textarea
                  id="family-notes"
                  rows={2}
                  value={familyNotes}
                  onChange={(e) => setFamilyNotes(e.target.value)}
                  placeholder="Optional — applied to each sibling's record"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setFamilyDialog(null)}
              disabled={settlingKey !== null}
            >
              Cancel
            </Button>
            <Button onClick={settleFamily} disabled={settlingKey !== null}>
              {settlingKey !== null && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Collect {formatCurrency(familyDialog?.balance ?? 0)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogRow !== null}
        onOpenChange={(open) => !open && setDialogRow(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
            <DialogDescription>
              {dialogRow?.name} · {month} {year} · Due{" "}
              {formatCurrency(dialogRow?.fee?.amount_due ?? 0)}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="amount">Amount Paid (Rs.)</Label>
              <Input
                id="amount"
                type="number"
                min={0}
                max={Number(dialogRow?.fee?.amount_due ?? 0)}
                step="1"
                value={partialAmount}
                onChange={(e) => setPartialAmount(e.target.value)}
                placeholder="0"
              />
              <p className="text-xs text-slate-500">
                Enter the full due amount to mark as paid, or less for a partial
                payment.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional — e.g. paid via Easypaisa"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogRow(null)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button onClick={savePartial} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
