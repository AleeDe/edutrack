"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { parseQrPayload } from "@/lib/attendance-qr";

/** DOM id the html5-qrcode instance mounts into. */
const REGION_ID = "attendance-qr-region";

/**
 * Ignore repeat decodes of the same payload inside this window. The camera
 * decodes many frames per second, and without this one card held up to the
 * lens would fire dozens of look-ups.
 */
const DEBOUNCE_MS = 3000;

/**
 * Full-screen camera scanner.
 *
 * It is presented as its own overlay rather than a panel inside the page for
 * two reasons: on a phone a viewfinder squeezed into a card column is too small
 * to aim, and a scanning operator should have exactly one thing on screen. The
 * viewfinder is centred with a cut-out frame so the aiming point is unambiguous.
 *
 * `paused` freezes decoding while the confirmation sheet is open, so the camera
 * cannot queue a second student behind the one being reviewed.
 */
export function QrScanner({
  onScan,
  onClose,
  paused = false,
}: {
  /** Called with a student id once the payload signature verifies. */
  onScan: (studentId: string) => void;
  onClose: () => void;
  paused?: boolean;
}) {
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Refs, not state: these are read inside the decode callback, which is
  // registered once and must not close over stale values.
  const lastScan = useRef<{ text: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    // The library touches `navigator`/`document` on import, so it can only be
    // loaded in the browser — hence the dynamic import inside the effect.
    let scanner: import("html5-qrcode").Html5Qrcode | null = null;
    let cancelled = false;

    async function start() {
      // Check the origin first. getUserMedia is only granted on a secure
      // context — https, or localhost as the single exemption. Over plain
      // http on a LAN address the camera silently never starts, and the
      // resulting error blames permissions rather than the URL.
      if (!window.isSecureContext) {
        setStarting(false);
        setError(
          `This page is served over plain HTTP (${window.location.origin}), ` +
            "so the browser blocks camera access. Either open the https:// " +
            "address (npm run dev:https), or add this origin to " +
            "chrome://flags/#unsafely-treat-insecure-origin-as-secure and " +
            "relaunch Chrome."
        );
        return;
      }

      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;

        scanner = new Html5Qrcode(REGION_ID, { verbose: false });

        await scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            // Sized from the viewport so the box tracks the phone's camera
            // feed instead of a fixed 240px that overflows narrow screens.
            qrbox: (viewWidth, viewHeight) => {
              const edge = Math.floor(Math.min(viewWidth, viewHeight) * 0.7);
              return { width: edge, height: edge };
            },
            aspectRatio: 1,
          },
          (decoded) => {
            // While the confirmation sheet is up, decoded frames are dropped.
            if (pausedRef.current) return;

            const now = Date.now();
            const previous = lastScan.current;
            if (
              previous &&
              previous.text === decoded &&
              now - previous.at < DEBOUNCE_MS
            ) {
              return;
            }
            lastScan.current = { text: decoded, at: now };

            void parseQrPayload(decoded).then((parsed) => {
              if (parsed.ok) onScanRef.current(parsed.studentId);
              else toast.error(parsed.error);
            });
          },
          // Per-frame decode failures are normal while aiming; stay quiet.
          () => undefined
        );

        if (!cancelled) setStarting(false);
      } catch (cause) {
        if (cancelled) return;
        setStarting(false);
        setError(
          cause instanceof Error
            ? `Could not start the camera: ${cause.message}`
            : "Could not start the camera."
        );
      }
    }

    void start();

    return () => {
      cancelled = true;
      // stop() rejects if the scanner never started; the catch covers unmount
      // during startup and a camera that was denied.
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner?.clear())
          .catch(() => undefined);
      }
    };
  }, []);

  // The page behind must not scroll while the camera owns the screen.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-slate-950">
      {/* Header — Close is top-left-adjacent and large, so exiting never
          requires precision. */}
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="text-sm font-medium">Scan Student QR</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close camera"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Viewfinder — centred, square, with a framing reticle. */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <div className="relative aspect-square w-full max-w-sm">
          <div
            id={REGION_ID}
            className="h-full w-full overflow-hidden rounded-2xl [&_video]:h-full [&_video]:w-full [&_video]:rounded-2xl [&_video]:object-cover"
          />

          {/* Corner marks read as "aim here" without hiding the feed. */}
          {!error && (
            <div className="pointer-events-none absolute inset-0">
              <Corner className="left-3 top-3 border-l-4 border-t-4 rounded-tl-xl" />
              <Corner className="right-3 top-3 border-r-4 border-t-4 rounded-tr-xl" />
              <Corner className="bottom-3 left-3 border-b-4 border-l-4 rounded-bl-xl" />
              <Corner className="bottom-3 right-3 border-b-4 border-r-4 rounded-br-xl" />
            </div>
          )}

          {starting && !error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl bg-slate-900 text-sm text-slate-300">
              <Loader2 className="h-6 w-6 animate-spin" />
              Starting camera…
            </div>
          )}
        </div>
      </div>

      <div className="safe-bottom space-y-3 px-4 pt-2">
        {error ? (
          <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-200">
            {error}
          </p>
        ) : (
          <p className="text-center text-sm text-slate-400">
            {paused
              ? "Paused — confirm the student to continue."
              : "Hold the student's QR card inside the frame."}
          </p>
        )}

        <Button
          variant="outline"
          onClick={onClose}
          className="h-12 w-full border-white/20 bg-white/10 text-base text-white hover:bg-white/20 hover:text-white"
        >
          Close Camera
        </Button>
      </div>
    </div>
  );
}

function Corner({ className }: { className: string }) {
  return <div className={`absolute h-7 w-7 border-white/80 ${className}`} />;
}
