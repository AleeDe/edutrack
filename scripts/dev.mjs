#!/usr/bin/env node
/**
 * Starts `next dev` bound to every interface, then prints the real LAN address
 * instead of Next's "0.0.0.0".
 *
 *   npm run dev
 *
 * Next prints the bind address, and 0.0.0.0 means "all interfaces" — it is not
 * an address you can open. This wrapper resolves the actual IPv4 address of
 * the machine and prints that, so the URL can be typed into a phone directly.
 *
 * Note that a plain-HTTP LAN origin cannot use the camera: browsers only grant
 * getUserMedia on a secure origin, and localhost is the sole exemption. For the
 * attendance scanner use `npm run dev:https`.
 */

import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

const PORT = process.env.PORT ?? "3000";

/** Real IPv4 addresses, virtual adapters last — a phone can't reach those. */
function lanAddresses() {
  const found = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) {
        const virtual = /vEthernet|WSL|Default Switch|VirtualBox|VMware/i.test(
          name
        );
        found.push({ name, address: addr.address, virtual });
      }
    }
  }
  return found.sort((a, b) => Number(a.virtual) - Number(b.virtual));
}

const child = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["next", "dev", "-H", "0.0.0.0", "-p", PORT],
  { stdio: ["inherit", "pipe", "inherit"], shell: process.platform === "win32" }
);

let banner = false;

child.stdout.on("data", (chunk) => {
  const text = chunk.toString();

  // Swap Next's unhelpful bind address for the one that can actually be typed.
  const real = lanAddresses().filter((a) => !a.virtual);
  const primary = real[0]?.address;
  process.stdout.write(
    primary ? text.replace(/http:\/\/0\.0\.0\.0:(\d+)/g, `http://${primary}:$1`) : text
  );

  // Once Next reports ready, add the full list — including which adapter each
  // address belongs to, since a machine on Wi-Fi and Ethernet has several.
  if (!banner && /Ready in/.test(text)) {
    banner = true;
    const all = lanAddresses();
    console.log("\n  Reachable at:");
    console.log(`    This machine  http://localhost:${PORT}`);
    for (const a of all) {
      const tag = a.virtual ? "   (virtual — not reachable from a phone)" : "";
      console.log(
        `    ${a.virtual ? "              " : "On phone      "}http://${a.address}:${PORT}${tag}`
      );
    }
    console.log(
      "\n  The QR scanner needs HTTPS on a phone — use `npm run dev:https`.\n"
    );
  }
});

child.on("exit", (code) => process.exit(code ?? 0));
