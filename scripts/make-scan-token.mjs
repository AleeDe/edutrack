#!/usr/bin/env node
/**
 * Generates a token for the login-free attendance scanner and prints the
 * link to open on the phone.
 *
 *   node scripts/make-scan-token.mjs
 *   node scripts/make-scan-token.mjs https://edutrack.example.com
 *
 * The token is a bearer secret: whoever holds the link can mark attendance,
 * so send it over a private channel and don't commit it. Replacing
 * ATTENDANCE_SCAN_TOKEN in the environment revokes every link already issued.
 */

import { randomBytes } from "node:crypto";

// 32 bytes base64url — comfortably past the 24-character floor the app
// enforces, and short enough to survive being pasted into a chat message.
const token = randomBytes(32).toString("base64url");

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");

console.log(`
Add this line to .env.local (and to the host's environment when deploying):

  ATTENDANCE_SCAN_TOKEN=${token}

Then restart the server and open this once on the phone:

  ${base}/scan?k=${token}

The token is swapped for a cookie on first open, so the address bar goes
clean and the link keeps working after that. Use the browser's
"Add to Home Screen" to get a one-tap scanner icon.

Anyone with this link can mark attendance. To revoke it, put a new token in
ATTENDANCE_SCAN_TOKEN and restart.
`);
