#!/usr/bin/env node
/**
 * Prints student ID cards directly to a 58mm thermal printer using ESC/POS.
 *
 *   node scripts/print-id-cards.mjs                 # all active students
 *   node scripts/print-id-cards.mjs STU-001 STU-004 # specific students
 *   node scripts/print-id-cards.mjs --compact       # fit a 40mm die-cut label
 *   node scripts/print-id-cards.mjs --raster        # if native QR won't print
 *   node scripts/print-id-cards.mjs --port COM7     # override the port
 *   node scripts/print-id-cards.mjs --cut           # if the unit has a cutter
 *   node scripts/print-id-cards.mjs --list          # show ports, print nothing
 *   node scripts/print-id-cards.mjs --test          # one self-test card
 *
 * Why this exists: the "Generic / Text Only" Windows driver cannot render
 * graphics and ignores custom paper sizes, so no amount of browser CSS will
 * produce a QR card through it. ESC/POS bypasses the driver entirely and talks
 * to the printer in its own language over the serial port.
 *
 * Two QR strategies are attempted, best first:
 *   1. Native GS ( k — the printer renders the QR itself. Sharp and fast,
 *      supported by most ESC/POS firmware from the last decade.
 *   2. Raster bitmap GS v 0 — we rasterise the QR ourselves and send pixels.
 *      Works on any printer that can print images at all.
 */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { SerialPort } from "serialport";

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

/** Printable dots across a 58mm head at 203dpi. Standard for this class. */
const PRINTER_DOTS = 384;
/** QR module size in dots — 6 keeps a v4 code inside the 58mm width. */
const QR_DOT_SIZE = 6;

function loadEnvLocal() {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    /* falls through to the missing-variable check */
  }
}

/* ------------------------------------------------------------------ */
/* ESC/POS command builders                                            */
/* ------------------------------------------------------------------ */

const ESC = 0x1b;
const GS = 0x1d;

const cmd = {
  init: () => Buffer.from([ESC, 0x40]),
  /** 0 = left, 1 = centre, 2 = right */
  align: (n) => Buffer.from([ESC, 0x61, n]),
  /** Bit flags: 0x08 bold, 0x10 double-height, 0x20 double-width. */
  font: (flags) => Buffer.from([ESC, 0x21, flags]),
  bold: (on) => Buffer.from([ESC, 0x45, on ? 1 : 0]),
  feed: (lines) => Buffer.from([ESC, 0x64, lines]),
  text: (s) => Buffer.from(`${s}\n`, "ascii"),
  /** Full cut; harmless on printers without a cutter. */
  cut: () => Buffer.from([GS, 0x56, 0x00]),
};

/**
 * Native QR via GS ( k. Each sub-command is
 * GS ( k pL pH cn fn [params], with pL/pH the little-endian body length.
 */
function nativeQr(payload, moduleSize = QR_DOT_SIZE) {
  const data = Buffer.from(payload, "utf8");
  const len = data.length + 3;
  const pL = len & 0xff;
  const pH = (len >> 8) & 0xff;

  return Buffer.concat([
    // Model 2
    Buffer.from([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    // Module size
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize]),
    // Error correction level H (0x33 = level H)
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x33]),
    // Store the payload
    Buffer.from([GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]),
    data,
    // Print what was stored
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
  ]);
}

/**
 * Raster bitmap via GS v 0 — the universal fallback.
 *
 * The QR is rendered to a 1-bit-per-pixel buffer, 8 horizontal pixels per
 * byte, MSB first. Width must be a whole number of bytes.
 */
async function rasterQr(payload, targetWidth = 240) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "H" });
  const modules = qr.modules;
  const size = modules.size;

  // Integer scale keeps module edges crisp; fractional scaling blurs them.
  const scale = Math.max(1, Math.floor(targetWidth / (size + 2)));
  const quiet = 2; // modules of quiet zone, required for reliable decoding
  const pxWidth = (size + quiet * 2) * scale;
  const widthBytes = Math.ceil(pxWidth / 8);
  const pxHeight = pxWidth;

  const bitmap = Buffer.alloc(widthBytes * pxHeight, 0);

  for (let y = 0; y < pxHeight; y += 1) {
    const my = Math.floor(y / scale) - quiet;
    for (let x = 0; x < pxWidth; x += 1) {
      const mx = Math.floor(x / scale) - quiet;
      let dark = false;
      if (mx >= 0 && my >= 0 && mx < size && my < size) {
        dark = modules.get(mx, my);
      }
      if (dark) {
        bitmap[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  const header = Buffer.from([
    GS,
    0x76,
    0x30,
    0x00,
    widthBytes & 0xff,
    (widthBytes >> 8) & 0xff,
    pxHeight & 0xff,
    (pxHeight >> 8) & 0xff,
  ]);

  return Buffer.concat([header, bitmap]);
}


/** Wraps text to a column count, breaking on spaces rather than truncating. */
function wrapToWidth(text, cols) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (word.length > cols) {
      if (line) { lines.push(line); line = ""; }
      for (let i = 0; i < word.length; i += cols) lines.push(word.slice(i, i + cols));
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > cols) { lines.push(line); line = word; }
    else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

/** Graduation-cap logo as a 1-bit raster, ~12x6mm at 203dpi. */
function logoBitmap() {
  const W = 96, H = 48, wb = W / 8;
  const bmp = Buffer.alloc(wb * H, 0);
  const set = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    bmp[y * wb + (x >> 3)] |= 0x80 >> (x & 7);
  };
  const cx = W / 2, boardY = 14, halfW = 34, halfH = 9;
  for (let dy = -halfH; dy <= halfH; dy += 1) {
    const span = Math.round(halfW * (1 - Math.abs(dy) / halfH));
    for (let dx = -span; dx <= span; dx += 1) set(cx + dx, boardY + dy);
  }
  for (let dy = 0; dy < 12; dy += 1) {
    const span = Math.round(17 - dy * 0.55);
    for (let dx = -span; dx <= span; dx += 1) set(cx + dx, boardY + halfH + dy);
  }
  const tx = cx + halfW - 4;
  for (let dy = 0; dy < 16; dy += 1) set(tx, boardY + dy);
  for (let dy = 16; dy < 22; dy += 1)
    for (let dx = -2; dx <= 2; dx += 1) set(tx + dx, boardY + dy);
  return Buffer.concat([
    Buffer.from([GS, 0x76, 0x30, 0x00, wb & 0xff, (wb >> 8) & 0xff, H & 0xff, (H >> 8) & 0xff]),
    bmp,
  ]);
}

/* ------------------------------------------------------------------ */
/* Card composition                                                    */
/* ------------------------------------------------------------------ */

/** ASCII only — thermal firmware renders no Unicode box characters. */
function rule(char = "-") {
  return char.repeat(32);
}

/**
 * Composes one card.
 *
 * At 203dpi a 40mm label is ~320 dots tall, and a v4 QR at module size 5 is
 * ~225 dots of that. So the surrounding text has roughly 95 dots — about four
 * short lines — to work with. Anything more overflows onto the next label.
 * `compact` trims to exactly what fits a 40mm die-cut; the default layout
 * suits a continuous roll where height is free.
 */
async function buildCard(student, opts) {
  const payload = qrPayload(student.id, student.unique_code);
  // dot=4 puts a 45-module EC-H code at 26.5mm, leaving room for two text
  // lines inside a 40mm label (measured: 39mm total). dot=5 overflows to 45mm.
  const qrDots = opts.compact ? 4 : QR_DOT_SIZE;

  const parts = [cmd.init(), cmd.align(1)];

  if (opts.compact) {
    // Name only — the institute header is dropped to buy vertical space.
    parts.push(
      cmd.font(0x10),
      cmd.bold(true),
      cmd.text(student.name.slice(0, 24)),
      cmd.bold(false),
      cmd.font(0x00)
    );
  } else {
    parts.push(
      // Logo, then the institute name wrapped rather than truncated — a
      // 16-char slice used to cut "EduTrack Coaching Center" mid-word.
      logoBitmap(),
      Buffer.from("\n", "ascii"),
      ...wrapToWidth(opts.institute.toUpperCase(), 16).flatMap((l) => [
        cmd.font(0x30), cmd.text(l), cmd.font(0x00),
      ]),
      cmd.text(rule()),
      ...wrapToWidth(student.name, 32).flatMap((l) => [
        cmd.font(0x10), cmd.bold(true), cmd.text(l),
      ]),
      cmd.bold(false),
      cmd.font(0x00),
      cmd.text(`Class ${student.class_name}`),
      cmd.text("")
    );
  }

  // The QR itself.
  parts.push(
    opts.raster
      ? // 212 dots ≈ 26.5mm, matching the native path's compact size.
        await rasterQr(payload, opts.compact ? 212 : 240)
      : nativeQr(payload, qrDots),
    Buffer.from("\n", "ascii")
  );

  if (opts.compact) {
    // Code and class on one line, so the card ends inside 40mm.
    parts.push(
      cmd.bold(true),
      cmd.text(`${student.unique_code}  Class ${student.class_name}`),
      cmd.bold(false)
    );
  } else {
    parts.push(
      // The code doubles as a manual fallback if the QR fails to scan.
      cmd.font(0x10),
      cmd.bold(true),
      cmd.text(student.unique_code),
      cmd.bold(false),
      cmd.font(0x00),
      cmd.text("SCAN FOR ATTENDANCE"),
      cmd.text(rule())
    );
  }

  // A die-cut label advances itself, so an extra feed would waste one.
  parts.push(cmd.feed(opts.compact ? 1 : 3));
  if (opts.cut) parts.push(cmd.cut());

  return Buffer.concat(parts);
}

/** Mirrors src/lib/attendance-qr.ts so both produce identical payloads. */
function qrPayload(studentId, uniqueCode) {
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

/* ------------------------------------------------------------------ */
/* Serial transport                                                    */
/* ------------------------------------------------------------------ */

async function listPorts() {
  const ports = await SerialPort.list();
  if (ports.length === 0) {
    console.log("  No serial ports found — is the printer plugged in and on?");
    return [];
  }
  console.log("  Available ports:");
  for (const p of ports) {
    console.log(
      `    ${p.path.padEnd(8)} ${p.manufacturer ?? "unknown"} ` +
        `${p.vendorId ? `VID:${p.vendorId} PID:${p.productId}` : ""}`
    );
  }
  return ports;
}

/** Writes a buffer and waits for it to drain, so nothing is truncated. */
function writeAndDrain(port, buffer) {
  return new Promise((resolve, reject) => {
    port.write(buffer, (err) => {
      if (err) return reject(err);
      port.drain((drainErr) => (drainErr ? reject(drainErr) : resolve()));
    });
  });
}

async function openPrinter(path, baudRate) {
  return new Promise((resolve, reject) => {
    const port = new SerialPort(
      { path, baudRate, dataBits: 8, parity: "none", stopBits: 1, autoOpen: false },
      (err) => err && reject(err)
    );
    port.open((err) => (err ? reject(err) : resolve(port)));
  });
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  loadEnvLocal();

  const argv = process.argv.slice(2);
  const flag = (name) => argv.includes(name);
  const value = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };

  const codes = argv.filter((a) => /^STU-/i.test(a));
  const portPath = value("--port", null);
  const baud = Number(value("--baud", "9600"));
  const raster = flag("--raster");
  const compact = flag("--compact");
  // Most 58mm units have no cutter; feeding instead avoids a stall.
  const cut = flag("--cut");
  const institute = value("--institute", "EduTrack");

  const ports = await listPorts();
  if (flag("--list")) return;

  const target =
    portPath ?? ports.find((p) => /usb|serial|ch340|cp210|ftdi/i.test(
      `${p.manufacturer ?? ""}${p.friendlyName ?? ""}`
    ))?.path ?? ports[0]?.path;

  if (!target) {
    console.error(
      "\n  No printer port available. Plug the printer in, switch it on,\n" +
        "  then re-run. Use --port COM7 to force a specific port."
    );
    process.exit(1);
  }

  // A self-test needs no database, which makes it the right first step.
  let students;
  if (flag("--test")) {
    students = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "TEST CARD",
        class_name: "0",
        unique_code: "STU-TEST",
      },
    ];
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      console.error("  Missing Supabase credentials in .env.local.");
      process.exit(1);
    }
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });
    let q = supabase
      .from("students")
      .select("id, name, class_name, unique_code")
      .eq("active", true)
      .order("unique_code");
    if (codes.length > 0) q = q.in("unique_code", codes.map((c) => c.toUpperCase()));

    const { data, error } = await q;
    if (error) {
      console.error(`  Could not load students: ${error.message}`);
      process.exit(1);
    }
    students = data ?? [];
  }

  if (students.length === 0) {
    console.error("  No students matched.");
    process.exit(1);
  }

  console.log(
    `\n  Printing ${students.length} card(s) to ${target} at ${baud} baud` +
      `${raster ? " (raster QR)" : " (native QR)"}` +
      `${compact ? " (compact, 40mm)" : ""}\n`
  );

  const port = await openPrinter(target, baud);
  try {
    for (const student of students) {
      const card = await buildCard(student, { institute, raster, compact, cut });
      await writeAndDrain(port, card);
      console.log(`    ✓ ${student.unique_code.padEnd(10)} ${student.name}`);
      // Thermal heads need a moment between cards or the buffer overruns.
      await new Promise((r) => setTimeout(r, 400));
    }
    console.log("\n  Done. If the QR did not print, re-run with --raster.\n");
  } finally {
    await new Promise((r) => port.close(() => r()));
  }
}

main().catch((error) => {
  console.error(`\n  Failed: ${error.message}\n`);
  process.exit(1);
});
