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
 * lens would fire dozens of check-ins.
 */
const DEBOUNCE_MS = 3000;

export function QrScanner({
  onScan,
  onClose,
}: {
  /** Called with a student id once the payload signature verifies. */
  onScan: (studentId: string) => void;
  onClose: () => void;
}) {
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Refs, not state: these are read inside the decode callback, which is
  // registered once and must not close over stale values.
  const lastScan = useRef<{ text: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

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
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (decoded) => {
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

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg bg-slate-900">
        <div id={REGION_ID} className="w-full [&_video]:w-full" />

        {starting && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-300">
            <Loader2 className="h-6 w-6 animate-spin" />
            Starting camera…
          </div>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-600">
          {error} Check that the browser has camera permission, and that the
          site is served over HTTPS.
        </p>
      )}

      <Button variant="outline" onClick={onClose} className="w-full">
        <X className="mr-2 h-4 w-4" />
        Close Camera
      </Button>
    </div>
  );
}
