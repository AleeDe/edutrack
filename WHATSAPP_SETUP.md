# WhatsApp Setup — Evolution API on Render

EduTrack sends fee reminders through [Evolution API](https://doc.evolution-api.com),
a self-hosted WhatsApp gateway. This guide deploys it to Render and connects it
to the app.

WhatsApp is **optional** — EduTrack runs fine without it, and the Reminders page
will simply say sending is disabled.

**Time required:** ~15 minutes, most of it waiting for the first deploy.

---

## Read this first

Three things about the config differ from a naive setup, and skipping them
causes a deploy that fails or silently logs you out.

### 1. Evolution API v2 requires PostgreSQL

v2 has no "no database" mode — it will not boot without a Postgres connection.
`render.yaml` therefore provisions `edutrack-evolution-db` alongside the web
service and wires the connection string in automatically.

> **Free Postgres on Render expires 30 days after creation**, with a 14-day
> grace period to upgrade. Put a reminder in your calendar now. When it expires,
> your WhatsApp session goes with it.

### 2. The free plan will log you out

Free web services **spin down after 15 minutes without traffic** and have an
**ephemeral filesystem** — the disk is wiped on every restart.

For WhatsApp this means:

- The first request after idling takes ~1 minute to wake (reminders appear to hang).
- Session credentials stored on disk are lost, so **you must rescan the QR code**.

Storing session data in Postgres (`DATABASE_SAVE_DATA_INSTANCE=true`, already
set) makes this survivable most of the time, but it is not reliable.

**If you send reminders regularly, use the `starter` plan (~$7/month).** Change
`plan: free` to `plan: starter` on the `edutrack-evolution-api` service in
`render.yaml`. The free plan is fine for testing the setup.

### 3. Version is pinned, not `latest`

`render.yaml` pins `atendai/evolution-api:v2.1.1`. Using `:latest` means an
upstream release can silently break your production WhatsApp sending on the next
restart. Bump the tag deliberately when you want to upgrade.

---

## Step 1 — Deploy to Render

You need the repo containing `render.yaml` pushed to GitHub or GitLab.

### Option A — Blueprint (recommended)

Creates the web service *and* the database together, already wired up.

1. Go to [dashboard.render.com](https://dashboard.render.com) and sign in.
2. **New** → **Blueprint**.
3. Connect your Git provider and select the EduTrack repository.
4. Render reads `render.yaml` and shows a plan: one web service, one database.
5. Give the blueprint a name and click **Apply**.
6. Wait ~3–5 minutes for the first deploy.

### Option B — Manual (no Git repo)

Use this only if you can't push the repo. You must create the database yourself.

1. **New** → **PostgreSQL**. Name it `edutrack-evolution-db`, plan **Free**,
   region **Singapore**. Create it and copy the **Internal Database URL**.
2. **New** → **Web Service** → **Existing image**.
3. Image URL: `docker.io/atendai/evolution-api:v2.1.1`
4. Name `edutrack-evolution-api`, region **Singapore**, plan **Free**.
5. Add every variable from the table below under **Environment**.
6. **Create Web Service**.

<details>
<summary><strong>Environment variables for manual setup</strong></summary>

| Key | Value |
| --- | --- |
| `SERVER_URL` | `https://edutrack-evolution-api.onrender.com` |
| `PORT` | `8080` |
| `AUTHENTICATION_API_KEY` | *generate a long random string and save it* |
| `AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES` | `true` |
| `DATABASE_ENABLED` | `true` |
| `DATABASE_PROVIDER` | `postgresql` |
| `DATABASE_CONNECTION_URI` | *Internal Database URL from step 1* |
| `DATABASE_CONNECTION_CLIENT_NAME` | `edutrack` |
| `DATABASE_SAVE_DATA_INSTANCE` | `true` |
| `DATABASE_SAVE_DATA_NEW_MESSAGE` | `false` |
| `DATABASE_SAVE_MESSAGE_UPDATE` | `false` |
| `DATABASE_SAVE_DATA_CONTACTS` | `false` |
| `DATABASE_SAVE_DATA_CHATS` | `false` |
| `CONFIG_SESSION_PHONE_CLIENT` | `EduTrack` |
| `CONFIG_SESSION_PHONE_NAME` | `Chrome` |
| `QRCODE_LIMIT` | `30` |
| `DEL_INSTANCE` | `false` |
| `CACHE_REDIS_ENABLED` | `false` |
| `CACHE_LOCAL_ENABLED` | `false` |
| `RABBITMQ_ENABLED` | `false` |
| `SQS_ENABLED` | `false` |
| `WEBSOCKET_ENABLED` | `false` |
| `LOG_LEVEL` | `ERROR` |
| `LOG_BAILEYS` | `error` |

</details>

---

## Step 2 — Confirm it started

Your service URL appears at the top of its Render page. If the name was taken,
Render appends a suffix — **use the URL Render shows you**, not the one assumed
in this guide.

Check it responds:

```bash
curl https://edutrack-evolution-api.onrender.com/
```

A JSON response with version info means it's up. If you get an error, open
**Logs** in Render — a database connection failure is the usual cause.

> If your URL differs from `https://edutrack-evolution-api.onrender.com`, update
> **both** `SERVER_URL` in Render **and** `EVOLUTION_API_URL` in `.env.local`.
> A mismatched `SERVER_URL` breaks media and webhook links.

---

## Step 3 — Get your API key

1. Open the `edutrack-evolution-api` service in Render.
2. Go to the **Environment** tab.
3. Find `AUTHENTICATION_API_KEY` and reveal it.
4. Copy the value.

This key grants full control of your WhatsApp connection — treat it like a
password. Never commit it or put it in client-side code.

---

## Step 4 — Create the instance and link WhatsApp

An *instance* is one connected WhatsApp account. EduTrack expects one named
`edutrack` (matching `EVOLUTION_INSTANCE_NAME`).

Open the manager UI:

```
https://edutrack-evolution-api.onrender.com/manager
```

1. Log in with the API key from step 3.
2. **Instance** → **+ New Instance**.
3. Name it exactly `edutrack`. Leave other options default.
4. Create it — a **QR code** appears.
5. On the phone that will send reminders: **WhatsApp** → **Settings** →
   **Linked Devices** → **Link a Device** → scan the QR.
6. Status turns **connected** / **open**.

<details>
<summary><strong>Prefer the command line?</strong></summary>

```bash
# Create the instance
curl -X POST https://edutrack-evolution-api.onrender.com/instance/create \
  -H "apikey: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"instanceName":"edutrack","integration":"WHATSAPP-BAILEYS","qrcode":true}'

# Fetch a fresh QR if it expired
curl https://edutrack-evolution-api.onrender.com/instance/connect/edutrack \
  -H "apikey: YOUR_API_KEY"

# Check connection state
curl https://edutrack-evolution-api.onrender.com/instance/connectionState/edutrack \
  -H "apikey: YOUR_API_KEY"
```

</details>

> **Use a dedicated number if you can.** Linking through an unofficial gateway
> carries a real risk of WhatsApp blocking the number, especially with bulk
> sending. Don't use your personal or only business line.

---

## Step 5 — Connect EduTrack

Fill in `.env.local`:

```ini
EVOLUTION_API_URL=https://edutrack-evolution-api.onrender.com
EVOLUTION_API_KEY=paste-the-key-from-step-3
EVOLUTION_INSTANCE_NAME=edutrack
```

Then **restart the dev server** — Next.js reads env vars at startup, and a
stale `.next` cache will keep serving the old values:

```bash
# Stop the running server (Ctrl+C), then:
rm -rf .next
npm run dev
```

Verify the app can reach it:

```bash
curl -X POST http://localhost:3001/api/send-whatsapp \
  -H "Content-Type: application/json" \
  -d '{"number":"923001234567","message":"EduTrack test"}'
```

- `{"success":true}` — working.
- `"WhatsApp is not configured"` — env vars didn't load; restart properly.
- `502` with an Evolution error — the API is reachable but the instance isn't
  connected. Recheck step 4.

Send a real reminder from **Reminders** → select one student → **Send Selected**.
Every attempt is logged to `whatsapp_logs` and shown on the student's detail page.

---

## Step 6 — Deploying EduTrack itself

If you host the Next.js app (Vercel, Render, etc.), add the same three variables
to that host's environment settings and redeploy. Values in `.env.local` are
local-only and are never uploaded.

Add **all** of these to production:

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
EVOLUTION_API_URL
EVOLUTION_API_KEY
EVOLUTION_INSTANCE_NAME
```

> EduTrack still has **no login page**. Anything you deploy publicly is open to
> whoever finds the URL, and Server Actions run with the service-role key. Add
> Supabase Auth before putting this on the internet.

---

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| First reminder hangs ~60s, then works | Free plan cold start. Expected; upgrade to `starter` to stop it. |
| Was connected, now "disconnected" | Free service restarted and lost the session. Rescan the QR (step 4). |
| Deploy fails, logs mention Prisma or database | `DATABASE_CONNECTION_URI` is wrong or the DB isn't ready. Confirm the Blueprint created both, and use the **Internal** URL. |
| `401 Unauthorized` | `EVOLUTION_API_KEY` doesn't match `AUTHENTICATION_API_KEY` in Render. |
| `404` on send | Instance name mismatch — it must be exactly `edutrack` in both places. |
| "WhatsApp is not configured" after editing `.env.local` | Server not restarted, or stale `.next`. Run `rm -rf .next && npm run dev`. |
| Messages send but never arrive | Number format. EduTrack normalises `03001234567` and `+92 300 1234567` to `923001234567`, but the recipient must have WhatsApp. |
| Everything breaks ~30 days after setup | Free Postgres expired. Upgrade the database or recreate it and rescan. |

**Evolution version note:** this config targets **v2** (`{number, text}` payload).
EduTrack's `src/lib/whatsapp.ts` sends that shape. If you pin a v1 image, the
body must be `{number, textMessage:{text}}` instead — see the README.

---

## Cost summary

| Setup | Cost | Suitable for |
| --- | --- | --- |
| Free web + free Postgres | $0 | Testing. Sleeps, loses sessions, DB expires in 30 days. |
| Starter web + free Postgres | ~$7/mo | Light real use. Still replace the DB before day 30. |
| Starter web + Basic Postgres | ~$14/mo | Recommended for a live coaching centre. |
