import "server-only";

import { createHash } from "node:crypto";

import QRCode from "qrcode";

/**
 * ESC/POS card printing for the 58mm thermal printer.
 *
 * Why this exists rather than a browser print dialog: the printer runs on the
 * "Generic / Text Only" Windows driver, which renders no graphics and ignores
 * custom paper sizes. Anything sent through the print queue comes out as a
 * tiny card adrift on an A4 page, or not at all. ESC/POS talks to the printer
 * in its own language over the serial port and bypasses the driver entirely.
 *
 * This mirrors scripts/print-id-cards.mjs, which stays as the offline/manual
 * path. Keep the two in sync when changing the card layout.
 */

const ESC = 0x1b;
const GS = 0x1d;

/** QR module size in dots for the standard (continuous roll) card. */
const QR_DOT_SIZE = 6;
/** Smaller modules so a card fits a 40mm die-cut label — measured at 39mm. */
const QR_DOT_SIZE_COMPACT = 4;

const cmd = {
  init: () => Buffer.from([ESC, 0x40]),
  align: (n: number) => Buffer.from([ESC, 0x61, n]),
  /** Bit flags: 0x08 bold, 0x10 double-height, 0x20 double-width. */
  font: (flags: number) => Buffer.from([ESC, 0x21, flags]),
  bold: (on: boolean) => Buffer.from([ESC, 0x45, on ? 1 : 0]),
  feed: (lines: number) => Buffer.from([ESC, 0x64, lines]),
  text: (s: string) => Buffer.from(`${s}\n`, "ascii"),
  cut: () => Buffer.from([GS, 0x56, 0x00]),
};

/** Mirrors src/lib/attendance-qr.ts so scanned cards validate identically. */
function qrPayload(studentId: string, uniqueCode: string): string {
  const secret =
    process.env.NEXT_PUBLIC_ATTENDANCE_QR_SECRET ??
    process.env.ATTENDANCE_QR_SECRET ??
    "EDUTRACK_SECRET_2026";
  const hash = createHash("sha256")
    .update(`${studentId}${secret}`)
    .digest("hex")
    .slice(0, 8);
  return ["EDUTRACK", studentId, uniqueCode, hash].join("::");
}

/**
 * Native QR via GS ( k — the printer renders the code itself.
 * ~200 bytes on the wire versus ~7.6 KB for a raster bitmap, which matters
 * at 9600 baud when printing a whole roster.
 */
function nativeQr(payload: string, moduleSize: number): Buffer {
  const data = Buffer.from(payload, "utf8");
  const len = data.length + 3;

  return Buffer.concat([
    Buffer.from([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize]),
    // 0x33 = error correction level H, which tolerates ~30% damage.
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x33]),
    Buffer.from([GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30]),
    data,
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
  ]);
}

/**
 * Raster bitmap via GS v 0 — the fallback for firmware without native QR.
 * 1 bit per pixel, 8 pixels per byte, MSB first.
 */
async function rasterQr(payload: string, targetWidth: number): Promise<Buffer> {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "H" });
  const modules = qr.modules;
  const size = modules.size;

  // Integer scaling only — fractional scaling blurs the module edges.
  const scale = Math.max(1, Math.floor(targetWidth / (size + 2)));
  const quiet = 2;
  const pxWidth = (size + quiet * 2) * scale;
  const widthBytes = Math.ceil(pxWidth / 8);
  const pxHeight = pxWidth;

  const bitmap = Buffer.alloc(widthBytes * pxHeight, 0);
  for (let y = 0; y < pxHeight; y += 1) {
    const my = Math.floor(y / scale) - quiet;
    for (let x = 0; x < pxWidth; x += 1) {
      const mx = Math.floor(x / scale) - quiet;
      const dark =
        mx >= 0 && my >= 0 && mx < size && my < size && modules.get(mx, my);
      if (dark) bitmap[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }

  return Buffer.concat([
    Buffer.from([
      GS,
      0x76,
      0x30,
      0x00,
      widthBytes & 0xff,
      (widthBytes >> 8) & 0xff,
      pxHeight & 0xff,
      (pxHeight >> 8) & 0xff,
    ]),
    bitmap,
  ]);
}

export interface CardStudent {
  id: string;
  name: string;
  class_name: string;
  unique_code: string;
}

export interface CardOptions {
  institute: string;
  /** Trim the card to fit a 40mm die-cut label. */
  compact?: boolean;
  /** Send the QR as a bitmap instead of using the printer's own QR command. */
  raster?: boolean;
  /** Only for units with a cutter; a feed is used otherwise. */
  cut?: boolean;
  /** Print the graduation-cap logo above the name. Defaults to on. */
  logo?: boolean;
}

/** ASCII only — thermal firmware renders no Unicode box characters. */
const RULE = "-".repeat(32);

/** Columns available per line: 32 at normal width, 16 at double width. */
const COLS_NORMAL = 32;
const COLS_DOUBLE = 16;

/**
 * Wraps text to a column count, breaking on spaces.
 *
 * The institute name used to be truncated to 16 characters, which silently
 * turned "EduTrack Coaching Center" into "EDUTRACK COACHIN". Wrapping keeps
 * the whole name at the cost of a second line.
 */
function wrapToWidth(text: string, cols: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    // A single word longer than the line has to be hard-split.
    if (word.length > cols) {
      if (line) {
        lines.push(line);
        line = "";
      }
      for (let i = 0; i < word.length; i += cols) {
        lines.push(word.slice(i, i + cols));
      }
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > cols) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * A graduation-cap logo as a 1-bit raster, printed via GS v 0.
 *
 * Drawn as a pixel grid rather than ASCII art: the printer renders bitmaps
 * cleanly, and a real mark reads as a logo where slashes and underscores just
 * look like stray punctuation. 96×48 dots ≈ 12×6mm at 203dpi.
 */
function logoBitmap(): Buffer {
  const W = 96;
  const H = 48;
  const widthBytes = W / 8;
  const bmp = Buffer.alloc(widthBytes * H, 0);

  const set = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    bmp[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
  };

  const cx = W / 2;

  // Mortarboard: a filled diamond, wide and flat.
  const boardY = 14;
  const halfW = 34;
  const halfH = 9;
  for (let dy = -halfH; dy <= halfH; dy += 1) {
    const frac = 1 - Math.abs(dy) / halfH;
    const span = Math.round(halfW * frac);
    for (let dx = -span; dx <= span; dx += 1) set(cx + dx, boardY + dy);
  }

  // Cap body beneath the board — a trapezoid.
  for (let dy = 0; dy < 12; dy += 1) {
    const span = Math.round(17 - dy * 0.55);
    for (let dx = -span; dx <= span; dx += 1) {
      set(cx + dx, boardY + halfH + dy);
    }
  }

  // Tassel: a cord from the board's right edge, then a short bob.
  const tx = cx + halfW - 4;
  for (let dy = 0; dy < 16; dy += 1) set(tx, boardY + dy);
  for (let dy = 16; dy < 22; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) set(tx + dx, boardY + dy);
  }

  return Buffer.concat([
    Buffer.from([
      GS, 0x76, 0x30, 0x00,
      widthBytes & 0xff, (widthBytes >> 8) & 0xff,
      H & 0xff, (H >> 8) & 0xff,
    ]),
    bmp,
  ]);
}

export async function buildCard(
  student: CardStudent,
  opts: CardOptions
): Promise<Buffer> {
  const payload = qrPayload(student.id, student.unique_code);
  const dots = opts.compact ? QR_DOT_SIZE_COMPACT : QR_DOT_SIZE;

  const parts: Buffer[] = [cmd.init(), cmd.align(1)];

  if (opts.compact) {
    parts.push(
      cmd.font(0x10),
      cmd.bold(true),
      cmd.text(student.name.slice(0, 24)),
      cmd.bold(false),
      cmd.font(0x00)
    );
  } else {
    // Logo, then the full institute name wrapped rather than truncated —
    // "EduTrack Coaching Center" used to be cut to "EDUTRACK COACHIN".
    if (opts.logo !== false) {
      parts.push(logoBitmap(), Buffer.from("\n", "ascii"));
    }
    for (const line of wrapToWidth(opts.institute.toUpperCase(), COLS_DOUBLE)) {
      parts.push(cmd.font(0x30), cmd.text(line), cmd.font(0x00));
    }
    parts.push(cmd.text(RULE));

    for (const line of wrapToWidth(student.name, COLS_NORMAL)) {
      parts.push(cmd.font(0x10), cmd.bold(true), cmd.text(line));
    }
    parts.push(
      cmd.bold(false),
      cmd.font(0x00),
      cmd.text(`Class ${student.class_name}`),
      cmd.text("")
    );
  }

  parts.push(
    opts.raster
      ? await rasterQr(payload, opts.compact ? 212 : 240)
      : nativeQr(payload, dots),
    Buffer.from("\n", "ascii")
  );

  if (opts.compact) {
    parts.push(
      cmd.bold(true),
      cmd.text(`${student.unique_code}  Class ${student.class_name}`),
      cmd.bold(false)
    );
  } else {
    parts.push(
      // The code is a manual fallback if the QR ever fails to scan.
      cmd.font(0x10),
      cmd.bold(true),
      cmd.text(student.unique_code),
      cmd.bold(false),
      cmd.font(0x00),
      cmd.text("SCAN FOR ATTENDANCE"),
      cmd.text(RULE)
    );
  }

  parts.push(cmd.feed(opts.compact ? 1 : 3));
  if (opts.cut) parts.push(cmd.cut());

  return Buffer.concat(parts);
}

export interface PrintResult {
  ok: boolean;
  printed: number;
  error?: string;
  /** The port actually used, for the UI to report back. */
  port?: string;
}

/**
 * Opens the serial port and writes each card.
 *
 * serialport is imported dynamically so the module only loads when a print is
 * actually requested — it is a native addon, and a missing build must not
 * break the rest of the app at import time.
 */
export async function printCards(
  students: CardStudent[],
  opts: CardOptions & { port?: string; baudRate?: number }
): Promise<PrintResult> {
  if (students.length === 0) {
    return { ok: false, printed: 0, error: "No students selected." };
  }

  console.log(`[thermal-print] request for ${students.length} card(s)`);

  let SerialPort: typeof import("serialport").SerialPort;
  try {
    ({ SerialPort } = await import("serialport"));
  } catch (cause) {
    // Log the underlying error: a native-module load failure otherwise looks
    // identical to "no printer attached", which sends diagnosis the wrong way.
    console.error("[thermal-print] serialport failed to load:", cause);
    return {
      ok: false,
      printed: 0,
      error:
        "The serialport module is not available on this server. Thermal printing only works when the app runs on the machine the printer is attached to.",
    };
  }

  // Pick the port: an explicit choice, else the first USB serial device.
  let target = opts.port;
  if (!target) {
    const available = await SerialPort.list();
    if (available.length === 0) {
      return {
        ok: false,
        printed: 0,
        error:
          "No serial port found. Check the printer is plugged in and switched on.",
      };
    }
    target =
      available.find((p) =>
        /usb|serial|ch340|cp210|ftdi/i.test(
          `${p.manufacturer ?? ""}${p.path}`
        )
      )?.path ?? available[0].path;
  }

  const port = new SerialPort({
    path: target,
    baudRate: opts.baudRate ?? 9600,
    dataBits: 8,
    parity: "none",
    stopBits: 1,
    autoOpen: false,
  });

  const open = () =>
    new Promise<void>((resolve, reject) =>
      port.open((err) => (err ? reject(err) : resolve()))
    );

  /** Write then drain, so a card is never truncated by an early close. */
  const write = (buffer: Buffer) =>
    new Promise<void>((resolve, reject) =>
      port.write(buffer, (err) =>
        err ? reject(err) : port.drain((e) => (e ? reject(e) : resolve()))
      )
    );

  let printed = 0;
  try {
    await open();
    console.log(`[thermal-print] opened ${target}`);
    for (const student of students) {
      const card = await buildCard(student, opts);
      await write(card);
      printed += 1;
      console.log(
        `[thermal-print] sent ${card.length} bytes for ${student.unique_code}`
      );
      // Thermal heads need a beat between cards or the buffer overruns.
      await new Promise((r) => setTimeout(r, 400));
    }
    return { ok: true, printed, port: target };
  } catch (error) {
    return {
      ok: false,
      printed,
      port: target,
      error:
        error instanceof Error
          ? `${error.message} (port ${target})`
          : "Unknown printing error.",
    };
  } finally {
    if (port.isOpen) await new Promise((r) => port.close(() => r(null)));
  }
}

/** Serial ports the server can see, for the printer picker. */
export async function listPrinterPorts(): Promise<
  { path: string; label: string }[]
> {
  try {
    const { SerialPort } = await import("serialport");
    const ports = await SerialPort.list();
    return ports.map((p) => ({
      path: p.path,
      label: [p.path, p.manufacturer].filter(Boolean).join(" — "),
    }));
  } catch (error) {
    // Swallowing this silently made a bundling failure look like "no printer
    // attached", which sent the diagnosis in the wrong direction entirely.
    console.error("[thermal-print] could not enumerate serial ports:", error);
    return [];
  }
}
