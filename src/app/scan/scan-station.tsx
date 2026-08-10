"use client";

import { Camera, Keyboard, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  markByCode,
  markByQr,
  previewByCode,
  previewByQr,
  type MarkResult,
  type ScanPreview,
} from "@/app/attendance/actions";
import { QrScanner } from "@/app/attendance/qr-scanner";
import { ScanConfirmDialog } from "@/app/attendance/scan-confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatClock } from "@/lib/attendance-shared";

/** How long the success toast-card stays before the camera is clear again. */
const RESULT_MS = 2500;

/**
 * The whole of the login-free scanner.
 *
 * Unlike the in-app Mark Attendance tab, this opens the camera on arrival:
 * tap the home-screen icon and you are already scanning, with no dashboard
 * and no tab to navigate through first. Everything else is deliberately
 * shared with the in-app flow — the same preview action, the same
 * confirmation sheet, the same server-side guard — so the two cannot diverge
 * in what they record or what they check.
 *
 * Mode is fixed to "auto" here: first scan of the day checks in, the second
 * checks out. The explicit in/out overrides stay on the full Attendance page,
 * where there is room to see what they are doing.
 */
export function ScanStation() {
  const [cameraOn, setCameraOn] = useState(true);
  const [manualOpen, setManualOpen] = useState(false);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<ScanPreview | null>(null);
  const [result, setResult] = useState<MarkResult | null>(null);
  const [pending, startTransition] = useTransition();

  const resultTimer = useRef<ReturnType<typeof setTimeout>>();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => clearTimeout(resultTimer.current), []);

  const beep = useCallback((ok: boolean) => {
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = ok ? 880 : 220;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
      osc.onended = () => void ctx.close();
    } catch {
      // Audio is a nicety; never let it break marking.
    }
  }, []);

  const vibrate = useCallback((pattern: number | number[]) => {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* Unsupported on iOS Safari. */
    }
  }, []);

  const failed = useCallback(
    (message: string) => {
      beep(false);
      vibrate([60, 40, 60]);
      toast.error(message);
    },
    [beep, vibrate]
  );

  /* ---------------- Step 1 — identify, write nothing ---------------- */

  const handleScan = useCallback(
    (studentId: string) => {
      if (preview || pending) return;
      startTransition(async () => {
        const response = await previewByQr(studentId, "auto");
        if (response.ok) {
          setPreview(response.data);
          beep(true);
          vibrate(40);
        } else {
          failed(response.error);
        }
      });
    },
    [preview, pending, beep, vibrate, failed]
  );

  const lookUpCode = useCallback(() => {
    const value = code.trim();
    if (!value || pending) return;
    startTransition(async () => {
      const response = await previewByCode(value, "auto");
      if (response.ok) {
        setPreview(response.data);
        beep(true);
        vibrate(40);
      } else {
        failed(response.error);
      }
    });
  }, [code, pending, beep, vibrate, failed]);

  /* ---------------- Step 2 — commit on confirmation ---------------- */

  const confirmMark = useCallback(() => {
    if (!preview) return;
    const viaCamera = cameraOn;

    startTransition(async () => {
      const response = viaCamera
        ? await markByQr(preview.student.id, "auto")
        : await markByCode(preview.student.unique_code, "auto");

      if (response.ok) {
        clearTimeout(resultTimer.current);
        setResult(response.data);
        setPreview(null);
        setCode("");
        setManualOpen(false);
        beep(true);
        vibrate(80);
        resultTimer.current = setTimeout(() => setResult(null), RESULT_MS);
      } else {
        failed(response.error);
      }
    });
  }, [preview, cameraOn, beep, vibrate, failed]);

  return (
    <main className="flex min-h-[100dvh] flex-col bg-slate-950">
      {cameraOn ? (
        <QrScanner
          onScan={handleScan}
          onClose={() => setCameraOn(false)}
          paused={preview !== null || pending}
        />
      ) : (
        // Camera off is the exception, not the default — one large control
        // brings it straight back.
        <div className="safe-bottom flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <Button
            onClick={() => setCameraOn(true)}
            className="h-16 w-full max-w-sm text-base"
          >
            <Camera className="mr-2 h-6 w-6" />
            Start Camera
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setManualOpen(true);
              setTimeout(() => inputRef.current?.focus(), 50);
            }}
            className="h-12 w-full max-w-sm text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <Keyboard className="mr-2 h-5 w-5" />
            Enter code instead
          </Button>
          {/* Closing the camera would otherwise be a dead end — this screen
              has no app navigation of its own. */}
          <Link
            href="/attendance"
            className="mt-2 text-sm text-slate-400 underline underline-offset-4 hover:text-slate-200"
          >
            Open full Attendance page
          </Link>
        </div>
      )}

      {/* Manual entry — the fallback when a card is damaged or the camera
          can't be used. Overlays the camera so it never competes for space. */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="Close"
            onClick={() => setManualOpen(false)}
            className="absolute inset-0 bg-slate-950/70"
          />
          <div className="safe-bottom relative w-full rounded-t-2xl bg-white p-4 sm:max-w-sm sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Enter Code</h2>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                lookUpCode();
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
                enterKeyHint="search"
                disabled={pending}
                aria-label="Student code"
                className="h-14 text-center text-xl font-semibold tracking-wide"
              />
              <Button
                type="submit"
                disabled={pending || !code.trim()}
                className="h-12 w-full text-base"
              >
                {pending ? (
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                ) : null}
                Look Up Student
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Floating manual-entry affordance while the camera is running. */}
      {cameraOn && !manualOpen && !preview && (
        <button
          type="button"
          onClick={() => {
            setManualOpen(true);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
          className="fixed bottom-24 right-4 z-30 flex h-12 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-medium text-white backdrop-blur hover:bg-white/25"
        >
          <Keyboard className="h-4 w-4" />
          Enter code
        </button>
      )}

      {/* Post-save confirmation, floated over the live camera so scanning
          continues uninterrupted. */}
      {result && (
        <div className="pointer-events-none fixed inset-x-3 top-3 z-40">
          <div
            className={`rounded-xl border-2 p-3 shadow-lg ${
              result.record.status === "late"
                ? "border-amber-300 bg-amber-50"
                : "border-emerald-300 bg-emerald-50"
            }`}
          >
            <p className="font-semibold text-slate-900">
              {result.student.name}
            </p>
            <p className="text-sm text-slate-600">
              {result.action === "check-out" ? "Checked out" : "Checked in"} ·{" "}
              {formatClock(
                result.action === "check-out"
                  ? result.record.check_out
                  : result.record.check_in
              )}
              {result.record.status === "late" ? " · Late" : ""}
            </p>
          </div>
        </div>
      )}

      {preview && (
        <ScanConfirmDialog
          preview={preview}
          pending={pending}
          onConfirm={confirmMark}
          onCancel={() => {
            setPreview(null);
            setCode("");
          }}
        />
      )}
    </main>
  );
}
