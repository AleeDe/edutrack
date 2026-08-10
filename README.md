# EduTrack

A coaching center management app — students, monthly fees, and WhatsApp fee
reminders for parents.

Built with **Next.js 14** (App Router), **Supabase** (PostgreSQL), **Tailwind
CSS**, **shadcn/ui**, **recharts**, and **Evolution API** for WhatsApp.

---

## 1. Setup

### Prerequisites

- Node.js 18.17+
- A free [Supabase](https://supabase.com) project
- *(Optional)* A running [Evolution API](https://doc.evolution-api.com) instance
  for WhatsApp

### Install

```bash
npm install
```

> **Scaffolding note** — this project was created with:
> ```bash
> npx create-next-app@14 edutrack --typescript --tailwind --eslint \
>   --app --src-dir --import-alias "@/*"
> ```
> You don't need to run this again; it's recorded for reference.

---

## 2. Database

1. Open your Supabase project → **SQL Editor**.
2. Paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and run it.

The script is **idempotent** — safe to re-run. It creates:

| Table | Purpose |
| --- | --- |
| `students` | Roster, fees, discounts, sibling links |
| `fee_records` | One row per student per month/year |
| `whatsapp_logs` | Every reminder attempt, sent or failed |

Three pieces of logic live in the database so the app can't drift from it:

- **`unique_code`** (`STU-001`, `STU-002`, …) is assigned by a trigger backed by
  a sequence, so concurrent inserts never collide.
- **`final_fee`** is a generated column (`monthly_fee - discount`) — it can
  never disagree with its inputs.
- **`status` / `paid_date`** are derived from the amounts by a trigger. A
  fully-discounted student (fee `0`) counts as `paid`, not a defaulter.

`fee_records` has a unique constraint on `(student_id, month, year)`, which is
what makes "Generate fees" safely repeatable — it never overwrites a recorded
payment.

### Row Level Security

RLS is **enabled**, with policies granting full access to the `authenticated`
role. This app is staff-facing and single-tenant: everyone who signs in is an
administrator. The anon key alone reads nothing.

Server Actions use the **service-role key** and bypass RLS by design. If you
later add parent or student logins, tighten these policies first.

---

## 3. Environment

Copy the template and fill it in:

```bash
cp .env.example .env.local
```

```ini
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Optional — WhatsApp
EVOLUTION_API_URL=
EVOLUTION_API_KEY=
EVOLUTION_INSTANCE_NAME=
```

Supabase keys live in **Project Settings → API**.

> **Never commit `.env.local`.** It is already gitignored. The
> `SUPABASE_SERVICE_ROLE_KEY` bypasses all security rules — treat it like a
> database password, and rotate it immediately if it is ever exposed.

WhatsApp is **optional**. With those three variables blank the app runs
normally; the Reminders page explains that sending is disabled rather than
failing.

---

## 4. Run

```bash
npm run dev     # http://localhost:3000
npm run build   # production build
npm start       # serve the production build
```

`/` redirects to `/dashboard`.

---

## 5. Pages

| Route | What it does |
| --- | --- |
| `/dashboard` | Student count, this month's due/collected/pending, class-wise bar chart, recent payments |
| `/students` | Searchable, filterable roster; add and edit students |
| `/students/[id]` | Full profile, fee history, sibling link, WhatsApp log |
| `/fees` | Per-month fee table; mark paid/partial, add notes, bulk-generate |
| `/reminders` | Select pending students, edit the message template, send in bulk |
| `/reports` | 12-month collection line chart, class revenue pie, top pending, month-over-month |

### Typical month

1. **Fees** → pick the month → **Generate Fees for \<Month\>**. This creates a
   record for every active student using their `final_fee`. Students added
   later just need the button pressed again — existing records are untouched.
2. Collect payments → **Paid** for the full amount, or **Partial** to enter a
   smaller amount plus a note.
3. **Reminders** → **Select all** → **Send Selected**.
4. **Reports** → review, then **Print / Export**.

---

## 6. WhatsApp (Evolution API)

`POST /api/send-whatsapp`

```jsonc
// request
{ "number": "923001234567", "message": "…", "studentId": "uuid" }

// response
{ "success": true }
```

Every attempt is written to `whatsapp_logs` with `sent` or `failed`, visible on
the student's detail page. A logging failure never changes the reported outcome —
if the message went out, it went out.

**Numbers** are normalised before sending, so `0300 1234567`, `+92 300 1234567`,
and `923001234567` all work. Anything unrecoverable is rejected with a clear
error rather than sent to the wrong recipient.

**Bulk sends run sequentially**, not in parallel — WhatsApp rate-limits
aggressive senders, and one row at a time keeps per-student progress accurate.
Each request times out after 20s so one unreachable host can't stall a batch.

**API version** — this targets **Evolution API v2**, which accepts a flat body:

```json
{ "number": "…", "text": "…" }
```

If you run **v1**, it nests the payload under `textMessage`. Adjust the `body`
in [`src/lib/whatsapp.ts`](src/lib/whatsapp.ts):

```ts
body: JSON.stringify({ number, textMessage: { text: message } })
```

### Message template

Editable on the Reminders page. Placeholders:

`[Student Name]` · `[Father Name]` · `[Month]` · `[Amount]` · `[Class]`

Default:

> Assalam o Alaikum \[Father Name] sahab, \[Student Name] ki \[Month] fees
> Rs.\[Amount] pending hai. Please jald ada karein. Shukriya.

`[Amount]` resolves to the **outstanding balance**, not the full fee — a parent
who paid half is asked for the remainder.

---

## 7. Project structure

```
src/
├─ app/
│  ├─ api/send-whatsapp/route.ts   Evolution API endpoint
│  ├─ dashboard/                   Overview
│  ├─ students/                    Roster, [id] detail, actions.ts
│  ├─ fees/                        Fee table, generation, actions.ts
│  ├─ reminders/                   Bulk WhatsApp sending
│  ├─ reports/                     Charts and analysis
│  └─ layout.tsx                   Sidebar shell + Toaster
├─ components/
│  ├─ ui/                          shadcn/ui primitives
│  ├─ charts.tsx                   All recharts wrappers
│  └─ sidebar.tsx                  Dark responsive navigation
└─ lib/
   ├─ supabase/server.ts           Session + service-role clients
   ├─ queries.ts                   Shared period/summary logic
   ├─ whatsapp.ts                  sendWhatsApp()
   ├─ format.ts                    Currency, dates, template rendering
   ├─ env.ts                       Validated env access
   └─ types.ts                     Shared TypeScript types
```

Reads happen in Server Components; writes go through Server Actions that return
a typed `ActionResult` (`{ ok: true, data }` or `{ ok: false, error }`) so the
UI can always show a real message instead of a generic failure.

---

## 8. Notes and limits

- **No authentication UI yet.** The schema and RLS policies are ready for it,
  but there is no login page — anyone who can reach the app can use it. Add
  Supabase Auth before deploying anywhere public.
- **Currency is Rs.** throughout, formatted with `en-PK`.
- **Deleting a student** is a soft delete (`active = false`) so their fee
  history survives. Inactive students are excluded from fee generation and
  reminders, and visible via the Status filter.
- **Reports** read a rolling 12 months ending at the selected period.
