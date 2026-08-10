"use client";

import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { formatClock, formatDayDate, formatTime } from "@/lib/attendance-shared";

import type { ScanPreview } from "./actions";

/**
 * The review step between scanning and writing.
 *
 * The old flow marked attendance the moment a QR decoded, so a mis-aimed camera
 * silently wrote the wrong student's row and the operator only found out from
 * the register later. This sheet makes the write deliberate: it shows who was
 * matched, what is about to be recorded, and the last two days for context, and
 * only then offers the button that commits it.
 *
 * Rendered as a bottom sheet on phones and a centred dialog from `sm` up. The
 * bottom placement is not decoration — it is the only part of a one-handed
 * screen the thumb reaches comfortably, and the destructive-adjacent Cancel is
 * kept away from the primary action so the two are not confused under time
 * pressure.
 */
export function ScanConfirmDialog({
  preview,
  pending,
  onConfirm,
  onCancel,
}: {
  preview: ScanPreview;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const blocked = preview.offReason !== null;
  const complete = preview.nextAction === "already-complete";
  const canConfirm = !blocked && !complete;

  // Focus the primary action so a keyboard/scanner-gun operator can confirm
  // with Enter without reaching for the mouse, and Escape always cancels.
  useEffect(() => {
    confirmRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const actionLabel =
    preview.nextAction === "check-in"
      ? "Confirm Check In"
      : preview.nextAction === "check-out"
        ? "Confirm Check Out"
        : "Already Complete";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-confirm-title"
    >
      {/* Tapping outside cancels — the forgiving default, since nothing has
          been written yet. */}
      <button
        type="button"
        aria-label="Cancel"
        onClick={onCancel}
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
      />

      <div className="relative flex max-h-[92vh] w-full flex-col overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-md sm:rounded-2xl">
        {/* Grab handle — the affordance that says "this sheet dismisses". */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-4 py-3 sm:px-5">
          <h2
            id="scan-confirm-title"
            className="text-base font-semibold text-slate-900"
          >
            Confirm Attendance
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="-mr-1 flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 sm:px-5">
          {/* ---- Who ---- */}
          <div className="flex items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xl font-semibold text-slate-600">
              {preview.student.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-semibold leading-tight text-slate-900">
                {preview.student.name}
              </p>
              <p className="truncate text-sm text-slate-500">
                {preview.student.class_name} · {preview.student.unique_code}
              </p>
            </div>
          </div>

          {/* ---- Blocking / warning states, before the action ---- */}
          {blocked && (
            <Notice tone="amber" icon={CalendarOff}>
              Today is off — {preview.offReason} Attendance can&apos;t be marked.
            </Notice>
          )}

          {!blocked && complete && (
            <Notice tone="slate" icon={CheckCircle2}>
              {preview.student.name} has already checked in and out today.
              Nothing left to record.
            </Notice>
          )}

          {!blocked && preview.wouldBeLate && (
            <Notice tone="amber" icon={AlertTriangle}>
              Class started at {formatTime(preview.startTime)} — this check-in
              will be recorded as <strong>late</strong>.
            </Notice>
          )}

          {/* ---- Today's state ---- */}
          <div className="rounded-xl border bg-slate-50 p-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Today
            </p>
            <div className="grid grid-cols-2 gap-2">
              <TimeTile
                icon={LogIn}
                label="Check In"
                value={formatClock(preview.today?.check_in)}
                highlight={preview.nextAction === "check-in"}
              />
              <TimeTile
                icon={LogOut}
                label="Check Out"
                value={formatClock(preview.today?.check_out)}
                highlight={preview.nextAction === "check-out"}
              />
            </div>
          </div>

          {/* ---- Last 2 days ---- */}
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Last 2 days
            </p>
            {preview.recent.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-400">
                No earlier records.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {preview.recent.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm"
                  >
                    <span className="truncate text-slate-600">
                      {formatDayDate(row.date)}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums text-xs text-slate-500">
                        {formatClock(row.check_in)} → {formatClock(row.check_out)}
                      </span>
                      <HistoryDot status={row.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ---- Actions, pinned within thumb reach ---- */}
        <div className="safe-bottom sticky bottom-0 grid gap-2 border-t bg-white px-4 pt-3 sm:px-5">
          <Button
            ref={confirmRef}
            onClick={onConfirm}
            disabled={!canConfirm || pending}
            className="h-12 w-full text-base"
          >
            {pending ? (
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            ) : preview.nextAction === "check-out" ? (
              <LogOut className="mr-2 h-5 w-5" />
            ) : (
              <LogIn className="mr-2 h-5 w-5" />
            )}
            {pending ? "Saving…" : actionLabel}
          </Button>
          <Button
            variant="ghost"
            onClick={onCancel}
            disabled={pending}
            className="h-11 w-full"
          >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

function TimeTile({
  icon: Icon,
  label,
  value,
  highlight,
}: {
  icon: typeof LogIn;
  label: string;
  value: string;
  /** The half about to be written, so the change is anticipated not discovered. */
  highlight: boolean;
}) {
  return (
    <div
      className={
        highlight
          ? "rounded-lg border-2 border-blue-300 bg-blue-50 p-2.5"
          : "rounded-lg border bg-white p-2.5"
      }
    >
      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
        {value}
      </p>
      {highlight && (
        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-blue-700">
          <Clock className="h-3 w-3" />
          Will be set now
        </p>
      )}
    </div>
  );
}

function HistoryDot({ status }: { status: string }) {
  const map: Record<string, string> = {
    present: "bg-emerald-500",
    late: "bg-amber-500",
    absent: "bg-red-500",
  };
  return (
    <span
      title={status}
      aria-label={status}
      className={`h-2 w-2 shrink-0 rounded-full ${map[status] ?? "bg-slate-300"}`}
    />
  );
}

function Notice({
  tone,
  icon: Icon,
  children,
}: {
  tone: "amber" | "slate";
  icon: typeof AlertTriangle;
  children: React.ReactNode;
}) {
  const tones = {
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    slate: "border-slate-200 bg-slate-50 text-slate-700",
  } as const;
  return (
    <div
      className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${tones[tone]}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}
