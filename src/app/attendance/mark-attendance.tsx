"use client";

import { Camera, CheckCircle2, Loader2, LogIn, LogOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatClock, formatDayDate } from "@/lib/attendance-shared";

import {
  markByCode,
  markByQr,
  type MarkMode,
  type MarkResult,
} from "./actions";
import { QrScanner } from "./qr-scanner";

/** How long the confirmation card stays up before clearing. */
const CARD_VISIBLE_MS = 3000;
/** The input clears sooner, so the next student can be typed immediately. */
const INPUT_CLEAR_MS = 2000;

/**
 * The day is not passed in: markByCode/markByQr re-resolve the schedule
 * server-side on every mark, so lateness is judged against the live timetable
 * even if this page has been open since before an override was added.
 */
export function MarkAttendance() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<MarkResult | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  /**
   * Which half of the visit to record. "auto" suits one door handling both
   * directions; the explicit modes are for a desk that only does arrivals or
   * only departures, and for fixing a missed check-out.
   */
  const [mode, setMode] = useState<MarkMode>("auto");
  // Null until mounted — isSecureContext is a browser-only value, and reading
  // it during render would differ between the server and client passes.
  const [secureContext, setSecureContext] = useState<boolean | null>(null);
  /** This page's origin, so the Chrome-flag instructions can quote it exactly. */
  const [origin, setOrigin] = useState("");
  const [pending, startTransition] = useTransition();

  const inputRef = useRef<HTMLInputElement>(null);
  // Timers are cleared on unmount and before each new scan so a fast
  // succession of students can't leave a stale card on screen.
  const cardTimer = useRef<ReturnType<typeof setTimeout>>();
  const inputTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setSecureContext(window.isSecureContext);
    setOrigin(window.location.origin);
    return () => {
      clearTimeout(cardTimer.current);
      clearTimeout(inputTimer.current);
    };
  }, []);

  /**
   * A short sine blip via Web Audio — no asset to load, and it works offline.
   * Browsers block audio until the page has been interacted with; by the time
   * a code has been submitted that has always happened.
   */
  const beep = useCallback((ok: boolean) => {
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return;

      const ctx = new AudioCtor();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.connect(gain);
      gain.connect(ctx.destination);
      // A higher tone reads as success, a lower one as a problem.
      oscillator.frequency.value = ok ? 880 : 220;
      oscillator.type = "sine";

      // Short fade-out — a hard stop clicks.
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);

      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.25);
      oscillator.onended = () => void ctx.close();
    } catch {
      // Audio is a nicety; never let it break marking.
    }
  }, []);

  const showResult = useCallback(
    (data: MarkResult) => {
      clearTimeout(cardTimer.current);
      clearTimeout(inputTimer.current);

      setResult(data);
      beep(data.action !== "already-complete");

      if (data.action === "already-complete") {
        toast.info(data.message);
      } else {
        toast.success(data.message);
      }

      inputTimer.current = setTimeout(() => {
        setCode("");
        inputRef.current?.focus();
      }, INPUT_CLEAR_MS);

      cardTimer.current = setTimeout(() => setResult(null), CARD_VISIBLE_MS);
    },
    [beep]
  );

  const submitCode = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value || pending) return;

      startTransition(async () => {
        const response = await markByCode(value, mode);
        if (response.ok) {
          showResult(response.data);
        } else {
          beep(false);
          toast.error(response.error);
          setCode("");
          inputRef.current?.focus();
        }
      });
    },
    [pending, showResult, beep, mode]
  );

  /** Called by the scanner once a payload's signature has been verified. */
  const handleScan = useCallback(
    (studentId: string) => {
      startTransition(async () => {
        const response = await markByQr(studentId, mode);
        if (response.ok) {
          showResult(response.data);
        } else {
          beep(false);
          toast.error(response.error);
        }
      });
    },
    [showResult, beep, mode]
  );

  return (
    <div className="space-y-4">
      {result && <StudentCard result={result} />}

      {/* Applies to both methods below, so one choice covers the whole desk. */}
      <Card>
        <CardContent className="p-3">
          <div className="grid grid-cols-3 gap-2">
            <Button
              variant={mode === "auto" ? "default" : "outline"}
              onClick={() => setMode("auto")}
              className="h-11"
            >
              Auto
            </Button>
            <Button
              variant={mode === "in" ? "default" : "outline"}
              onClick={() => setMode("in")}
              className="h-11"
            >
              <LogIn className="mr-2 h-4 w-4" />
              Check In
            </Button>
            <Button
              variant={mode === "out" ? "default" : "outline"}
              onClick={() => setMode("out")}
              className="h-11"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Check Out
            </Button>
          </div>
          <p className="mt-2 text-center text-xs text-slate-500">
            {mode === "auto"
              ? "First scan checks in, second checks out."
              : mode === "in"
                ? "Every scan records an arrival."
                : "Every scan records a departure."}
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ---------------- Method A — code entry ---------------- */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Enter Code</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitCode(code);
              }}
              className="space-y-3"
            >
              <Input
                ref={inputRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Enter student code e.g. STU-003"
                // autoFocus is right here: the page exists to be typed into.
                autoFocus
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
                className="h-16 text-center text-2xl font-semibold tracking-wide"
                aria-label="Student code"
              />
              <Button
                type="submit"
                className="h-12 w-full text-base"
                disabled={pending || !code.trim()}
              >
                {pending ? (
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-5 w-5" />
                )}
                {mode === "in"
                  ? "Check In"
                  : mode === "out"
                    ? "Check Out"
                    : "Mark Attendance"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* ---------------- Method B — QR scanner ---------------- */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Scan QR</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {scannerOpen ? (
              <QrScanner
                onScan={handleScan}
                onClose={() => setScannerOpen(false)}
              />
            ) : (
              <div className="flex flex-col items-center gap-3 py-6">
                <Button
                  onClick={() => setScannerOpen(true)}
                  className="h-12 w-full text-base"
                  variant="outline"
                  disabled={secureContext === false}
                >
                  <Camera className="mr-2 h-5 w-5" />
                  📷 Start QR Scanner
                </Button>
                {secureContext === false ? (
                  // Browsers block getUserMedia on insecure origins outright,
                  // so this is unfixable in code. Both escapes are offered:
                  // switch to HTTPS, or tell Chrome to trust this origin.
                  <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-medium">
                      Browsers block the camera on <code>http://</code>{" "}
                      addresses. Two ways to fix it:
                    </p>
                    <p>
                      <strong>1. Use HTTPS</strong> — run{" "}
                      <code className="font-mono">npm run dev:https</code> and
                      open the <strong>https://</strong> URL it prints.
                    </p>
                    <p>
                      <strong>2. Or trust this origin in Chrome</strong> — open{" "}
                      <code className="break-all font-mono">
                        chrome://flags/#unsafely-treat-insecure-origin-as-secure
                      </code>
                      , add{" "}
                      <code className="break-all font-mono">
                        {origin || "this address"}
                      </code>
                      , set it to <strong>Enabled</strong>, and relaunch the
                      browser.
                    </p>
                    <p className="text-amber-700">
                      Code entry above works either way.
                    </p>
                  </div>
                ) : (
                  <p className="text-center text-xs text-slate-500">
                    Uses the device camera. Print student cards from the
                    Students page.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Confirmation card                                                   */
/* ------------------------------------------------------------------ */

function StudentCard({ result }: { result: MarkResult }) {
  const { student, record, action, recent } = result;

  const tone =
    action === "already-complete"
      ? "border-slate-300 bg-slate-50"
      : record.status === "late"
        ? "border-amber-300 bg-amber-50"
        : "border-emerald-300 bg-emerald-50";

  return (
    <Card className={`border-2 ${tone}`}>
      <CardContent className="p-5">
        <div className="flex items-start gap-4">
          {/* Photo placeholder — students have no photo field yet, so the
              initial stands in for one. */}
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white text-2xl font-semibold text-slate-500 ring-2 ring-white">
            {student.name.charAt(0).toUpperCase()}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-xl font-semibold text-slate-900">
                {student.name}
              </h3>
              <StatusBadge status={record.status} />
            </div>
            <p className="text-sm text-slate-600">
              {student.class_name} · {student.unique_code}
            </p>

            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <span className="flex items-center gap-1.5 text-slate-700">
                <LogIn className="h-4 w-4 text-emerald-600" />
                In: <strong>{formatClock(record.check_in)}</strong>
              </span>
              <span className="flex items-center gap-1.5 text-slate-700">
                <LogOut className="h-4 w-4 text-blue-600" />
                Out: <strong>{formatClock(record.check_out)}</strong>
              </span>
            </div>
          </div>
        </div>

        {recent.length > 0 && (
          <div className="mt-4 border-t border-white/60 pt-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Last {recent.length} days
            </p>
            <ul className="space-y-1">
              {recent.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"
                >
                  <span>{formatDayDate(row.date)}</span>
                  <span className="tabular-nums">
                    {formatClock(row.check_in)} → {formatClock(row.check_out)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "late") {
    return (
      <Badge
        variant="secondary"
        className="bg-amber-100 text-amber-700 hover:bg-amber-100"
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
      className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
    >
      ✅ Present
    </Badge>
  );
}
