"use client";

import { Camera, CheckCircle2, Keyboard, Loader2, LogIn, LogOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatClock } from "@/lib/attendance-shared";

import {
  markByCode,
  markByQr,
  previewByCode,
  previewByQr,
  type MarkMode,
  type MarkResult,
  type ScanPreview,
} from "./actions";
import { QrScanner } from "./qr-scanner";
import { ScanConfirmDialog } from "./scan-confirm-dialog";

/** How long the success banner stays up before clearing. */
const CARD_VISIBLE_MS = 4000;

/**
 * The day is not passed in: the mark actions re-resolve the schedule
 * server-side on every write, so lateness is judged against the live timetable
 * even if this page has been open since before an override was added.
 *
 * Flow: a scan or a typed code first *previews* the student (a read-only
 * look-up), the operator reviews and confirms, and only then is the row
 * written. Nothing about a scan is destructive until the confirm button.
 */
export function MarkAttendance() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<MarkResult | null>(null);
  const [preview, setPreview] = useState<ScanPreview | null>(null);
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
  const cardTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setSecureContext(window.isSecureContext);
    setOrigin(window.location.origin);
    return () => clearTimeout(cardTimer.current);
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

  /** Buzzes the phone, where supported, as scan feedback the operator feels. */
  const vibrate = useCallback((pattern: number | number[]) => {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* Not supported on iOS Safari; ignore. */
    }
  }, []);

  /* ---------------- Step 1 — look the student up ---------------- */

  const openPreview = useCallback(
    (data: ScanPreview) => {
      setPreview(data);
      beep(true);
      vibrate(40);
    },
    [beep, vibrate]
  );

  const failed = useCallback(
    (message: string) => {
      beep(false);
      vibrate([60, 40, 60]);
      toast.error(message);
    },
    [beep, vibrate]
  );

  const lookUpCode = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value || pending) return;

      startTransition(async () => {
        const response = await previewByCode(value, mode);
        if (response.ok) openPreview(response.data);
        else {
          failed(response.error);
          setCode("");
          inputRef.current?.focus();
        }
      });
    },
    [pending, mode, openPreview, failed]
  );

  /** Called by the scanner once a payload's signature has been verified. */
  const handleScan = useCallback(
    (studentId: string) => {
      // Guard against a decode landing while a sheet is already open.
      if (preview) return;
      startTransition(async () => {
        const response = await previewByQr(studentId, mode);
        if (response.ok) openPreview(response.data);
        else failed(response.error);
      });
    },
    [preview, mode, openPreview, failed]
  );

  /* ---------------- Step 2 — commit after confirmation ---------------- */

  const confirmMark = useCallback(() => {
    if (!preview) return;
    const fromScanner = scannerOpen;

    startTransition(async () => {
      // Route through the same action the code path uses so the server applies
      // one set of rules regardless of how the student was identified.
      const response = fromScanner
        ? await markByQr(preview.student.id, mode)
        : await markByCode(preview.student.unique_code, mode);

      if (response.ok) {
        clearTimeout(cardTimer.current);
        setResult(response.data);
        setPreview(null);
        setCode("");
        beep(true);
        vibrate(80);
        toast.success(response.data.message);
        cardTimer.current = setTimeout(() => setResult(null), CARD_VISIBLE_MS);
        if (!fromScanner) inputRef.current?.focus();
      } else {
        failed(response.error);
      }
    });
  }, [preview, scannerOpen, mode, beep, vibrate, failed]);

  const cancelPreview = useCallback(() => {
    setPreview(null);
    if (!scannerOpen) {
      setCode("");
      inputRef.current?.focus();
    }
  }, [scannerOpen]);

  return (
    <div className="space-y-4">
      {result && <ResultBanner result={result} />}

      {/* Mode applies to both methods below, so one choice covers the desk. */}
      <Card>
        <CardContent className="p-3">
          <div className="grid grid-cols-3 gap-2">
            <ModeButton
              active={mode === "auto"}
              onClick={() => setMode("auto")}
              label="Auto"
            />
            <ModeButton
              active={mode === "in"}
              onClick={() => setMode("in")}
              label="Check In"
              icon={LogIn}
            />
            <ModeButton
              active={mode === "out"}
              onClick={() => setMode("out")}
              label="Check Out"
              icon={LogOut}
            />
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

      {/* ---------------- Primary action — scan ----------------
          Scanning is the common case, so it leads and gets the largest
          target; typing a code is the fallback beneath it. */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <Button
            onClick={() => setScannerOpen(true)}
            disabled={secureContext === false}
            className="h-16 w-full text-base"
          >
            <Camera className="mr-2 h-6 w-6" />
            Scan QR Code
          </Button>

          {secureContext === false ? (
            // Browsers block getUserMedia on insecure origins outright, so
            // this is unfixable in code. Both escapes are offered.
            <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-medium">
                Browsers block the camera on <code>http://</code> addresses. Two
                ways to fix it:
              </p>
              <p>
                <strong>1. Use HTTPS</strong> — run{" "}
                <code className="font-mono">npm run dev:https</code> and open the{" "}
                <strong>https://</strong> URL it prints.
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
                , set it to <strong>Enabled</strong>, and relaunch the browser.
              </p>
              <p className="text-amber-700">Code entry below works either way.</p>
            </div>
          ) : (
            <p className="text-center text-xs text-slate-500">
              You&apos;ll review the student before attendance is saved.
            </p>
          )}
        </CardContent>
      </Card>

      {/* ---------------- Fallback — code entry ---------------- */}
      <Card>
        <CardContent className="p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-700">
            <Keyboard className="h-4 w-4 text-slate-400" />
            Or enter code manually
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lookUpCode(code);
            }}
            className="space-y-3"
          >
            <Input
              ref={inputRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="STU-003"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              // A code is alphanumeric; the plain keyboard is correct, but the
              // enter key should read as the search it performs.
              enterKeyHint="search"
              disabled={pending}
              className="h-14 text-center text-xl font-semibold tracking-wide"
              aria-label="Student code"
            />
            <Button
              type="submit"
              variant="outline"
              className="h-12 w-full text-base"
              disabled={pending || !code.trim()}
            >
              {pending ? (
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-5 w-5" />
              )}
              Look Up Student
            </Button>
          </form>
        </CardContent>
      </Card>

      {scannerOpen && (
        <QrScanner
          onScan={handleScan}
          onClose={() => {
            setScannerOpen(false);
            setPreview(null);
          }}
          paused={preview !== null || pending}
        />
      )}

      {preview && (
        <ScanConfirmDialog
          preview={preview}
          pending={pending}
          onConfirm={confirmMark}
          onCancel={cancelPreview}
        />
      )}
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  label,
  icon: Icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: typeof LogIn;
}) {
  return (
    <Button
      variant={active ? "default" : "outline"}
      onClick={onClick}
      aria-pressed={active}
      // Stacked on narrow screens so the label never truncates mid-word.
      className="h-12 flex-col gap-0.5 px-1 text-xs sm:h-11 sm:flex-row sm:gap-2 sm:text-sm"
    >
      {Icon && <Icon className="h-4 w-4" />}
      {label}
    </Button>
  );
}

/* ------------------------------------------------------------------ */
/* Post-save confirmation                                              */
/* ------------------------------------------------------------------ */

function ResultBanner({ result }: { result: MarkResult }) {
  const { student, record, action } = result;

  const tone =
    action === "already-complete"
      ? "border-slate-300 bg-slate-50"
      : record.status === "late"
        ? "border-amber-300 bg-amber-50"
        : "border-emerald-300 bg-emerald-50";

  return (
    <Card className={`border-2 ${tone}`}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-xl font-semibold text-slate-500">
            {student.name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate font-semibold text-slate-900">
                {student.name}
              </h3>
              <StatusBadge status={record.status} />
            </div>
            <p className="truncate text-sm text-slate-600">
              {student.class_name} · {student.unique_code}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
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
