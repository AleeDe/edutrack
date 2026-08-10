#!/usr/bin/env node
/**
 * Generates the self-signed certificate used by scripts/dev-https.mjs.
 *
 *   node scripts/make-cert.mjs
 *
 * The certificate lists every current LAN address, so the phone can reach the
 * app by IP. Re-run it whenever the machine's IP changes — a DHCP lease
 * renewal is enough to invalidate the old one.
 *
 * Uses the openssl binary that ships with Git for Windows. If openssl is not
 * on PATH, the script says so rather than failing obscurely.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

const certDir = resolve(process.cwd(), "certs");

function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) {
        out.push({ name, address: addr.address });
      }
    }
  }
  return out;
}

function haveOpenssl() {
  try {
    execFileSync("openssl", ["version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

if (!haveOpenssl()) {
  console.error(
    "\n  openssl was not found on PATH.\n" +
      "  It ships with Git for Windows — try running this from Git Bash,\n" +
      "  or add C:\\Program Files\\Git\\mingw64\\bin to PATH.\n"
  );
  process.exit(1);
}

mkdirSync(certDir, { recursive: true });

const addresses = lanAddresses();
// IP.1 is always loopback; the rest are whatever this machine currently holds.
const altNames = [
  "DNS.1 = localhost",
  "IP.1 = 127.0.0.1",
  ...addresses.map((a, i) => `IP.${i + 2} = ${a.address}`),
].join("\n");

const config = `[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
CN = EduTrack Local

[v3_req]
subjectAltName = @alt
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt]
${altNames}
`;

const configPath = resolve(certDir, "san.cnf");
writeFileSync(configPath, config);

execFileSync(
  "openssl",
  [
    "req", "-x509", "-nodes",
    // 825 days is the maximum browsers accept for a leaf certificate.
    "-days", "825",
    "-newkey", "rsa:2048",
    "-keyout", resolve(certDir, "key.pem"),
    "-out", resolve(certDir, "cert.pem"),
    "-config", configPath,
  ],
  { stdio: ["ignore", "ignore", "pipe"] }
);

console.log("\n  Certificate written to certs/\n");
console.log("  Valid for:");
console.log("    localhost, 127.0.0.1");
for (const a of addresses) {
  console.log(`    ${a.address}  (${a.name})`);
}
console.log("\n  Start the server with:  npm run dev:https\n");

if (!existsSync(resolve(certDir, "cert.pem"))) {
  console.error("  Certificate generation reported success but no file exists.");
  process.exit(1);
}
