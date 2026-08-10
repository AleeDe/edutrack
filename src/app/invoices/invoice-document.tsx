"use client";

import { GraduationCap } from "lucide-react";
import { useEffect, useState } from "react";

import {
  formatCurrency,
  formatDate,
  formatTimestamp,
  invoiceNumber,
  todayFormatted,
} from "@/lib/format";
import { INSTITUTE } from "@/lib/institute";
import type { FeeStatus } from "@/lib/types";

import {
  DigitalSignature,
  StatusStamp,
  type StampKind,
} from "./invoice-marks";

export interface InvoiceLine {
  id: string;
  name: string;
  code: string;
  className: string;
  status: FeeStatus;
  paidAmount: number;
  /** Fee before the sibling discount. */
  grossFee: number;
  siblingDiscount: number;
  /** Fee after the sibling discount — what's actually due. */
  fee: number;
}

export interface FamilyInvoiceCard {
  key: string;
  familyName: string;
  /** False for a single student invoiced on their own. */
  isFamily: boolean;
  /** Pre-formatted discount rule, e.g. "10%" or "Rs. 300". Empty when none. */
  discountLabel: string;
  fatherName: string;
  whatsappNumber: string | null;
  students: InvoiceLine[];
  subtotal: number;
  discount: number;
  netPayable: number;
  paid: number;
  /**
   * When this family's fee records were created, as an ISO string. Null until
   * fees have been generated for the period. Taken from the earliest record in
   * the family, since they're generated together in one batch.
   */
  generatedAt: string | null;
  /** Most recent payment date across the family, ISO. Null if nothing paid. */
  lastPaymentAt: string | null;
}

export function invoiceStatus(invoice: FamilyInvoiceCard) {
  const outstanding = Math.max(invoice.netPayable - invoice.paid, 0);
  const isPaid = outstanding <= 0 && invoice.netPayable > 0;
  const isPartial = invoice.paid > 0 && outstanding > 0;

  return {
    outstanding,
    isPaid,
    isPartial,
    /** Drives the stamp: every invoice gets one, including unpaid. */
    stamp: (isPaid ? "paid" : isPartial ? "partial" : "unpaid") as StampKind,
  };
}

/**
 * The printable invoice itself — no buttons, no interactivity. Rendered inside
 * the detail dialog on screen, and cloned into the print sheet.
 */
export function InvoiceDocument({
  invoice,
  month,
  year,
}: {
  invoice: FamilyInvoiceCard;
  month: string;
  year: number;
}) {
  const { outstanding, isPaid, stamp } = invoiceStatus(invoice);

  // Filled in after mount. Rendering `new Date()` directly would differ
  // between the server and client passes and trip a hydration mismatch; an
  // empty first paint avoids that and the stamp lands before any print.
  const [printedAt, setPrintedAt] = useState("");
  useEffect(() => setPrintedAt(formatTimestamp(new Date())), []);

  return (
    <div
      data-invoice={invoice.key}
      className="relative overflow-hidden break-inside-avoid bg-white print:break-after-page"
    >
      {/* Navy accent bar — the strip of colour that reads as letterhead. */}
      <div className="h-2 bg-gradient-to-r from-slate-900 via-slate-700 to-slate-900" />

      {/* Large ghosted wordmark behind the content. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <span className="translate-y-6 -rotate-[18deg] whitespace-nowrap text-[5.5rem] font-black uppercase tracking-tighter text-slate-900/[0.035]">
          {INSTITUTE.name.split(" ")[0]}
        </span>
      </div>

      {/* Letterhead */}
      <header className="relative border-b-2 border-slate-900 px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-900 shadow-sm ring-1 ring-slate-900/10">
              <GraduationCap className="h-8 w-8 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold uppercase leading-tight tracking-tight text-slate-900">
                {INSTITUTE.name}
              </h2>
              {INSTITUTE.tagline && (
                <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-slate-400">
                  {INSTITUTE.tagline}
                </p>
              )}
              {/* Blank config values are skipped rather than printed empty. */}
              {INSTITUTE.address && (
                <p className="mt-1 text-xs text-slate-600">
                  {INSTITUTE.address}
                </p>
              )}
              {(INSTITUTE.phone || INSTITUTE.email) && (
                <p className="text-xs text-slate-600">
                  {[INSTITUTE.phone, INSTITUTE.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="inline-block rounded bg-slate-900 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-white">
              Fee Invoice
            </div>
            <div className="mt-1.5 font-mono text-sm font-bold text-slate-900">
              {invoiceNumber(invoice.key, month, year)}
            </div>
          </div>
        </div>
      </header>

      {/* Bill-to + dates */}
      {/* items-start stops the two columns stretching to a shared height —
          without it the bill-to block inherits the date column's height and
          its last lines are clipped by the truncate overflow when rendered to
          a canvas. */}
      <section className="relative grid grid-cols-2 items-start gap-4 border-b border-slate-200 bg-slate-50/80 px-6 py-4">
        <div className="min-w-0 border-l-[3px] border-slate-900 pl-3">
          <div className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">
            Bill To
          </div>
          {/* leading-tight rather than truncate: a long family name should
              wrap onto a second line, not be cut in half. */}
          <div className="mt-1 break-words text-base font-bold leading-tight text-slate-900">
            {invoice.familyName}
          </div>
          <div className="mt-0.5 break-words text-xs leading-tight text-slate-600">
            S/O · D/O {invoice.fatherName}
          </div>
          {invoice.whatsappNumber && (
            <div className="mt-0.5 break-words font-mono text-xs leading-tight text-slate-600">
              {invoice.whatsappNumber}
            </div>
          )}
        </div>

        <dl className="space-y-0.5 text-right text-xs">
          <div className="flex justify-end gap-2">
            <dt className="text-slate-500">Fee Month:</dt>
            <dd className="font-semibold text-slate-900">
              {month} {year}
            </dd>
          </div>
          {/* The date the fees were actually raised, not the date this copy
              happens to be viewed — a reprint must not claim a new issue date. */}
          <div className="flex justify-end gap-2">
            <dt className="text-slate-500">Issue Date:</dt>
            <dd className="text-slate-700">
              {invoice.generatedAt
                ? formatTimestamp(invoice.generatedAt)
                : todayFormatted()}
            </dd>
          </div>
          {invoice.lastPaymentAt && (
            <div className="flex justify-end gap-2">
              <dt className="text-slate-500">Payment Date:</dt>
              <dd className="text-slate-700">
                {formatDate(invoice.lastPaymentAt)}
              </dd>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <dt className="text-slate-500">Students:</dt>
            <dd className="text-slate-700">{invoice.students.length}</dd>
          </div>
        </dl>
      </section>

      {/* Line items */}
      <div className="relative px-6 py-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-900 text-[10px] uppercase tracking-[0.15em] text-white">
              <th className="rounded-l px-3 py-2 text-left font-bold">
                Student
              </th>
              <th className="px-3 py-2 text-left font-bold">Class</th>
              <th className="px-3 py-2 text-right font-bold">Fee</th>
              <th className="px-3 py-2 text-right font-bold">Discount</th>
              {/* Divider marks where the explanatory columns end and the
                  amount actually owed begins. */}
              <th className="rounded-r border-l border-white/25 px-3 py-2 text-right font-bold">
                Payable
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.students.map((student) => (
              <tr
                key={student.id}
                className="border-b border-dashed border-slate-200 last:border-0"
              >
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-slate-900">
                    {student.name}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {student.code}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-slate-600">
                  {student.className}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                  {formatCurrency(student.grossFee)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {student.siblingDiscount > 0 ? (
                    <span className="text-emerald-600">
                      −{formatCurrency(student.siblingDiscount)}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="border-l border-slate-200 px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                  {formatCurrency(student.fee)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <section className="relative border-t border-slate-200 px-6 py-4">
        {/* Status stamp sits to the left of the totals, like a pressed mark. */}
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-5 left-6 h-[72px] w-40 -rotate-[9deg] select-none"
        >
          <StatusStamp kind={stamp} />
        </div>

        <dl className="ml-auto max-w-xs text-sm">
          {/* How the payable figure was reached — gross fees, less any
              discount. Kept as one visual block, greyed back, so it reads as
              explanation rather than as money changing hands. */}
          <div className="space-y-1 text-slate-600">
            <div className="flex justify-between">
              <dt>Total Fees</dt>
              <dd className="tabular-nums">
                {formatCurrency(invoice.subtotal)}
              </dd>
            </div>

            {invoice.discount > 0 && (
              <div className="flex justify-between">
                <dt>
                  Sibling Discount
                  {invoice.discountLabel && (
                    <span className="text-slate-400">
                      {" "}
                      ({invoice.discountLabel})
                    </span>
                  )}
                </dt>
                <dd className="tabular-nums text-emerald-600">
                  −{formatCurrency(invoice.discount)}
                </dd>
              </div>
            )}
          </div>

          {/* Everything below the rule is actual money: what is owed, and what
              has been received against it. */}
          <div className="mt-1.5 flex justify-between border-t-2 border-slate-300 pt-1.5">
            <dt className="font-semibold text-slate-900">Net Payable</dt>
            <dd className="tabular-nums font-semibold text-slate-900">
              {formatCurrency(invoice.netPayable)}
            </dd>
          </div>

          {/* A discount reduces what is owed; a payment settles it. Keeping
              them either side of the rule stops the two reading as one
              deduction. */}
          {invoice.paid > 0 && (
            <div className="mt-1 flex justify-between">
              <dt className="text-slate-600">Received</dt>
              <dd className="tabular-nums text-slate-800">
                −{formatCurrency(invoice.paid)}
              </dd>
            </div>
          )}

          <div
            className={
              "mt-1.5 flex items-baseline justify-between rounded px-3 py-2 " +
              (isPaid
                ? "bg-emerald-50 ring-1 ring-emerald-200"
                : "bg-slate-900")
            }
          >
            <dt
              className={
                "text-sm font-bold uppercase tracking-wide " +
                (isPaid ? "text-emerald-800" : "text-white")
              }
            >
              {isPaid ? "Balance" : "Amount Due"}
            </dt>
            <dd
              className={
                "text-lg font-black tabular-nums " +
                (isPaid ? "text-emerald-800" : "text-white")
              }
            >
              {formatCurrency(outstanding)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Footer — the seal overlaps the signature rule, as on a stamped
          document, so the two read as one authorising mark. */}
      <footer className="relative border-t border-slate-200 bg-slate-50/60 px-6 py-3">
        <div className="flex items-end justify-between gap-4">
          <div className="max-w-[55%]">
            <p className="text-[10px] leading-snug text-slate-400">
              {INSTITUTE.footerNote}
            </p>
            {/* Printed-at is deliberately separate from the issue date above:
                one records when the fees were raised, the other when this
                particular copy came off the printer. */}
            <p className="mt-1 text-[9px] leading-snug text-slate-400">
              Printed {printedAt}
            </p>
          </div>

          <div className="shrink-0 text-center">
            {/* The signature sits centred in the box directly above the rule,
                so the ink lands on the line rather than beside it. */}
            <div className="flex h-10 w-40 items-end justify-center">
              <div
                aria-hidden
                className="pointer-events-none -mb-1 h-[42px] w-[124px] select-none"
              >
                <DigitalSignature name={INSTITUTE.signatoryName} />
              </div>
            </div>
            <div className="w-40 border-b border-slate-500" />
            <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.15em] text-slate-500">
              Authorised Signature
            </div>
          </div>
        </div>
      </footer>

      {/* Closing rule mirrors the accent bar at the top. */}
      <div className="h-1.5 bg-gradient-to-r from-slate-900 via-slate-700 to-slate-900" />
    </div>
  );
}
