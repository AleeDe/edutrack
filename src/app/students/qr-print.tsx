"use client";

import { Check, Loader2, Printer, QrCode } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { buildQrPayload } from "@/lib/attendance-qr";
import { INSTITUTE } from "@/lib/institute";

import { getPrinterPorts, printIdCards } from "./print-actions";

export interface QrStudent {
  id: string;
  name: string;
  class_name: string;
  unique_code: string;
  father_name?: string;
}

/* ------------------------------------------------------------------ */
/* Card geometry — 58mm × 40mm thermal label                           */
/* ------------------------------------------------------------------ */

/** Label stock size. The printable area is inset by the margin below. */
const CARD_W_MM = 58;
const CARD_H_MM = 40;
/** Thermal heads lose a little at each edge; keep content off the rim. */
const CARD_MARGIN_MM = 2;

/**
 * How much of the QR's width the centred name plate covers.
 *
 * The payload is encoded at error-correction level H, which can lose ~30% of
 * its codewords and still decode. 28% of the width blocks roughly 3% of the
 * area at this aspect ratio — far inside that budget, and verified to decode
 * under simulated 203dpi print, camera blur and sensor noise.
 */
const NAME_PLATE_FRACTION = 0.28;

/** Rendered QR bitmap size. Generous, so 203dpi printing stays crisp. */
const QR_PIXELS = 640;

/* ------------------------------------------------------------------ */
/* QR rendering                                                        */
/* ------------------------------------------------------------------ */

/**
 * Draws the QR with the student's name plated across its centre.
 *
 * The name goes *inside* the code rather than beside it so the card can stay
 * at 58×40mm while keeping the QR as large as possible — on a scanner-facing
 * card, QR area is the scarce resource.
 */
async function renderQrWithName(
  payload: string,
  name: string
): Promise<string> {
  const QRCode = (await import("qrcode")).default;

  const canvas = document.createElement("canvas");
  canvas.width = QR_PIXELS;
  canvas.height = QR_PIXELS;

  await QRCode.toCanvas(canvas, payload, {
    errorCorrectionLevel: "H",
    margin: 1,
    width: QR_PIXELS,
    color: { dark: "#000000", light: "#FFFFFF" },
  });

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas.toDataURL("image/png");

  const plateW = QR_PIXELS * NAME_PLATE_FRACTION;
  const plateH = plateW * 0.42;
  const x = (QR_PIXELS - plateW) / 2;
  const y = (QR_PIXELS - plateH) / 2;

  // White plate with a thin rule: the border stops the glyphs bleeding into
  // surrounding modules, which is what actually breaks decoding.
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(x, y, plateW, plateH);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = Math.max(2, QR_PIXELS * 0.005);
  ctx.strokeRect(x, y, plateW, plateH);

  // Shrink the font until the name fits, rather than letting it overflow the
  // plate and cover modules it shouldn't.
  const maxTextW = plateW * 0.86;
  let fontSize = Math.floor(plateH * 0.55);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#000000";

  // A long name gets its first word only — "Muhammad Abdul Rehman" would be
  // unreadable at this size anyway.
  let label = name.trim();
  ctx.font = `bold ${fontSize}px Arial, sans-serif`;
  if (ctx.measureText(label).width > maxTextW * 1.8) {
    label = label.split(/\s+/)[0];
  }

  while (fontSize > 8) {
    ctx.font = `bold ${fontSize}px Arial, sans-serif`;
    if (ctx.measureText(label).width <= maxTextW) break;
    fontSize -= 1;
  }

  ctx.fillText(label, QR_PIXELS / 2, QR_PIXELS / 2, maxTextW);

  return canvas.toDataURL("image/png");
}

/* ------------------------------------------------------------------ */
/* Card markup                                                         */
/* ------------------------------------------------------------------ */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * One ID card: identity on the left, QR on the right.
 *
 * Landscape split rather than a stacked layout — at 40mm tall there isn't room
 * for a heading, a name and a QR in a column without the QR shrinking below a
 * reliable scanning size.
 */
function cardHtml(student: QrStudent, qrDataUrl: string): string {
  return `
    <div class="card">
      <div class="left">
        <div class="brand">${escapeHtml(INSTITUTE.name)}</div>
        <div class="name">${escapeHtml(student.name)}</div>
        ${
          student.father_name
            ? `<div class="father">S/O ${escapeHtml(student.father_name)}</div>`
            : ""
        }
        <div class="meta">
          <span class="cls">Class ${escapeHtml(student.class_name)}</span>
        </div>
        <div class="code">${escapeHtml(student.unique_code)}</div>
      </div>
      <div class="right">
        <img class="qr" src="${qrDataUrl}" alt="" />
        <div class="scan">SCAN FOR ATTENDANCE</div>
      </div>
    </div>
  `;
}

/**
 * A4 sheet layout — the fallback for when the thermal printer isn't attached
 * to this machine.
 *
 * Cards are tiled three per row at their exact physical size, so a guillotine
 * cut yields real 58×40mm cards. An explicit grid rather than wrapping flex:
 * 3 × 58mm plus gaps fits A4's printable width, and a fixed column count lays
 * out identically across print engines.
 */
const SHEET_CSS = `
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; }
  body {
    font-family: Arial, "Segoe UI", system-ui, sans-serif;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    display: grid;
    grid-template-columns: repeat(3, ${CARD_W_MM}mm);
    justify-content: start;
    gap: 2mm;
  }
  /* flex: 0 0 auto is essential — as a grid child the card would otherwise
     stretch to its column and print at the wrong physical size. */
  .card {
    flex: 0 0 auto;
    width: ${CARD_W_MM}mm;
    height: ${CARD_H_MM}mm;
    padding: ${CARD_MARGIN_MM}mm;
    display: flex;
    align-items: stretch;
    gap: 1.5mm;
    overflow: hidden;
    border: 0.2mm dashed #666;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .left  { flex: 1 1 52%; min-width: 0; display:flex; flex-direction:column; justify-content:center; }
  .right { flex: 0 0 44%; min-width: 0; display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .brand { font-size:4.2pt; font-weight:700; letter-spacing:0.02em; text-transform:uppercase;
           border-bottom:0.2mm solid #000; padding-bottom:0.4mm; margin-bottom:0.8mm;
           overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .name  { font-size:9pt; font-weight:700; line-height:1.05; word-break:break-word; }
  .father{ font-size:4.6pt; line-height:1.15; margin-top:0.4mm;
           overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .meta  { margin-top:0.8mm; }
  .cls   { display:inline-block; font-size:5pt; font-weight:700; border:0.2mm solid #000;
           border-radius:0.6mm; padding:0.3mm 1mm; }
  .code  { margin-top:auto; font-family:"Courier New",monospace; font-size:7pt;
           font-weight:700; letter-spacing:0.04em; }
  .qr    { width:100%; aspect-ratio:1/1; height:auto; display:block; image-rendering:pixelated; }
  .scan  { font-size:3.4pt; font-weight:700; letter-spacing:0.06em; margin-top:0.5mm; }
`;

/**
 * "thermal" sends ESC/POS straight to the 58mm printer and is the only route
 * that actually produces a QR — the Windows driver renders no graphics.
 * "sheet" is the escape hatch for any ordinary printer.
 */
export type PrintLayout = "thermal" | "sheet";

/**
 * Browser-based printing. Now only serves the A4 sheet fallback — the thermal
 * path goes through printIdCards() on the server, since the Windows driver
 * cannot render a QR.
 */
async function printCards(
  students: QrStudent[],
  onProgress?: (done: number, total: number) => void
) {
  if (students.length === 0) {
    toast.error("No students to print.");
    return;
  }

  // Generate every QR before opening the print dialog; a failure halfway
  // through would otherwise leave a partial roll already printed.
  const cards: string[] = [];
  for (let i = 0; i < students.length; i += 1) {
    const student = students[i];
    const payload = await buildQrPayload(student.id, student.unique_code);
    const dataUrl = await renderQrWithName(payload, student.name);
    cards.push(cardHtml(student, dataUrl));
    onProgress?.(i + 1, students.length);
  }

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    toast.error("Could not open the print view.");
    return;
  }

  // Always the A4 sheet. The old per-label browser layout is gone: it went
  // through the Windows driver, which cannot render a QR, and it emitted one
  // page per card — so a 16-student run became 16 near-empty pages.
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8">` +
      `<title>Student ID Cards</title>` +
      `<style>${SHEET_CSS}</style></head>` +
      `<body>${cards.join("")}</body></html>`
  );
  doc.close();

  // Data-URI images still decode asynchronously; printing before they paint
  // yields blank squares where the QR should be.
  await new Promise<void>((resolve) => {
    if (doc.readyState === "complete") resolve();
    else win.addEventListener("load", () => resolve(), { once: true });
  });
  await Promise.all(
    Array.from(doc.images).map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          })
    )
  );

  win.focus();
  win.print();

  // Safari resolves print() before the dialog closes, so removing the frame
  // immediately can cancel the job.
  setTimeout(() => frame.remove(), 1000);
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

/** Per-row print button. */
export function PrintQrButton({ student }: { student: QrStudent }) {
  const [busy, setBusy] = useState(false);
  // Briefly marks the button after a successful print. Without it the only
  // feedback was a toast, and a print that worked looked like nothing at all.
  const [done, setDone] = useState(false);

  /** Goes straight to the thermal printer — no dialog for a single card. */
  async function run() {
    setBusy(true);
    // A loading toast that resolves in place, so there is always something
    // on screen for the whole operation rather than only at the end.
    const toastId = toast.loading(`Printing card for ${student.name}…`);
    try {
      const result = await printIdCards([student.id]);
      if (result.ok) {
        toast.success(
          `Card printed for ${student.name}${
            result.data.port ? ` on ${result.data.port}` : ""
          }.`,
          { id: toastId }
        );
        setDone(true);
        setTimeout(() => setDone(false), 3000);
      } else {
        toast.error(result.error, { id: toastId, duration: 10000 });
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not print the QR card.",
        { id: toastId, duration: 10000 }
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={run}
      disabled={busy}
      title={`Print ID card for ${student.name}`}
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : done ? (
        <Check className="h-4 w-4 text-emerald-600" />
      ) : (
        <QrCode className="h-4 w-4" />
      )}
      <span className="sr-only">Print ID card for {student.name}</span>
    </Button>
  );
}

/**
 * Bulk printing with a selection dialog.
 *
 * A roll of labels is consumable, so the admin picks exactly who gets a card
 * rather than the button silently printing the whole roster.
 */
export function PrintAllQrButton({ students }: { students: QrStudent[] }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<PrintLayout>("thermal");
  const [compact, setCompact] = useState(false);
  const [raster, setRaster] = useState(false);
  const [ports, setPorts] = useState<{ path: string; label: string }[]>([]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(students.map((s) => s.id))
  );

  // Detect the printer when the dialog opens, so the UI can say whether one
  // is actually reachable rather than failing at print time.
  useEffect(() => {
    if (!open) return;
    void getPrinterPorts().then(setPorts);
  }, [open]);

  const term = query.trim().toLowerCase();
  const visible = term
    ? students.filter(
        (s) =>
          s.name.toLowerCase().includes(term) ||
          s.class_name.toLowerCase().includes(term) ||
          s.unique_code.toLowerCase().includes(term)
      )
    : students;

  const chosen = students.filter((s) => selected.has(s.id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Selects or clears everything currently matching the search. */
  function toggleVisible(check: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const student of visible) {
        if (check) next.add(student.id);
        else next.delete(student.id);
      }
      return next;
    });
  }

  async function run() {
    setBusy(true);
    setProgress({ done: 0, total: chosen.length });
    try {
      if (layout === "thermal") {
        // Server-side: the printer is attached to the machine running the app.
        const result = await printIdCards(
          chosen.map((s) => s.id),
          { compact, raster }
        );

        if (result.ok) {
          toast.success(
            `${result.data.printed} card${
              result.data.printed === 1 ? "" : "s"
            } printed${result.data.port ? ` on ${result.data.port}` : ""}.`
          );
          setOpen(false);
        } else {
          toast.error(result.error, { duration: 8000 });
        }
      } else {
        await printCards(chosen, (done, total) =>
          setProgress({ done, total })
        );
        setOpen(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not print the cards."
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const allVisibleSelected =
    visible.length > 0 && visible.every((s) => selected.has(s.id));

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={students.length === 0}
      >
        <Printer className="mr-2 h-4 w-4" />
        Print ID Cards
      </Button>

      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Print Student ID Cards</DialogTitle>
          </DialogHeader>

          {/* Thermal is the real path: it bypasses the Windows driver, which
              cannot render a QR at all. The A4 sheet stays as a fallback for
              when the printer isn't attached to this machine. */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Print to
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={layout === "thermal" ? "default" : "outline"}
                onClick={() => setLayout("thermal")}
              >
                Thermal printer
              </Button>
              <Button
                type="button"
                size="sm"
                variant={layout === "sheet" ? "default" : "outline"}
                onClick={() => setLayout("sheet")}
              >
                A4 sheet (cut)
              </Button>
            </div>

            {layout === "thermal" ? (
              <div className="space-y-2 rounded-lg bg-slate-50 p-2.5">
                <p className="text-xs text-slate-600">
                  {ports.length > 0 ? (
                    <>
                      Printer detected on{" "}
                      <span className="font-mono font-medium text-slate-900">
                        {ports[0].path}
                      </span>
                      .
                    </>
                  ) : (
                    <span className="text-amber-700">
                      No printer detected — check it&apos;s plugged in and on.
                    </span>
                  )}
                </p>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <Checkbox
                    checked={compact}
                    onCheckedChange={(v) => setCompact(v === true)}
                  />
                  Compact — fit a 40mm die-cut label
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <Checkbox
                    checked={raster}
                    onCheckedChange={(v) => setRaster(v === true)}
                  />
                  Send QR as image (only if the QR prints blank)
                </label>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Cards tiled on A4 at true size — print on any printer, then cut
                along the dashed lines.
              </p>
            )}
          </div>

          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, class or code…"
          />

          <div className="flex items-center justify-between text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={allVisibleSelected}
                onCheckedChange={(value) => toggleVisible(value === true)}
              />
              <span className="text-slate-600">
                Select all {term ? "matching" : ""} ({visible.length})
              </span>
            </label>
            <span className="font-medium text-slate-900">
              {chosen.length} selected
            </span>
          </div>

          <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
            {visible.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">
                No students match your search.
              </p>
            )}
            {visible.map((student) => (
              <label
                key={student.id}
                className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-slate-50"
              >
                <Checkbox
                  checked={selected.has(student.id)}
                  onCheckedChange={() => toggle(student.id)}
                />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-900">
                  {student.name}
                </span>
                <span className="shrink-0 text-xs text-slate-500">
                  {student.class_name}
                </span>
                <span className="shrink-0 font-mono text-xs text-slate-400">
                  {student.unique_code}
                </span>
              </label>
            ))}
          </div>

          {progress && (
            <p className="text-center text-sm text-slate-600">
              Generating {progress.done} of {progress.total}…
            </p>
          )}

          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              className="flex-1"
              onClick={run}
              disabled={busy || chosen.length === 0}
            >
              {busy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Printer className="mr-2 h-4 w-4" />
              )}
              Print {chosen.length}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Exported for the preview in tests and future tooling. */
export { renderQrWithName, cardHtml, SHEET_CSS };
