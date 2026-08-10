-- EduTrack — Invoice delivery tracking
--
-- Records, per family per period, whether a follow-up reminder should be sent
-- and whether the invoice should still go out once it is paid. Both are admin
-- decisions that must survive a page reload, so they live in the database
-- rather than in component state.
--
-- Idempotent: safe to re-run.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- invoice_delivery
--
-- family_key mirrors the key used by /invoices and the family_invoices view:
-- a sibling_group_id when the student belongs to a group, otherwise the
-- student's own id. It is deliberately NOT a foreign key — it points at one of
-- two tables depending on the case, and a deleted family should simply stop
-- appearing rather than block the delete.
-- ---------------------------------------------------------------------------
create table if not exists public.invoice_delivery (
  id           uuid primary key default gen_random_uuid(),
  family_key   uuid not null,
  month        text not null,
  year         integer not null,

  -- Send a follow-up reminder for this invoice. Defaults to true: an unpaid
  -- invoice normally warrants a reminder, and the admin opts out.
  followup     boolean not null default true,

  -- Send the invoice even though it is fully paid — some parents want the
  -- receipt, others find it noise. Defaults to true so nothing is silently
  -- withheld.
  send_if_paid boolean not null default true,

  -- When the last follow-up actually went out, so the UI can show it and the
  -- admin does not double-send.
  followup_sent_at timestamptz,
  -- How many follow-ups have been sent, to keep the tone escalating gently.
  followup_count   integer not null default 0 check (followup_count >= 0),

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  unique (family_key, month, year)
);

create index if not exists invoice_delivery_period_idx
  on public.invoice_delivery (month, year);

-- Keep updated_at honest without the app having to remember.
create or replace function public.touch_invoice_delivery()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists invoice_delivery_touch on public.invoice_delivery;
create trigger invoice_delivery_touch
  before update on public.invoice_delivery
  for each row execute function public.touch_invoice_delivery();

-- ---------------------------------------------------------------------------
-- Row Level Security — admin only, matching every other table.
-- ---------------------------------------------------------------------------
alter table public.invoice_delivery enable row level security;

drop policy if exists "admin full access" on public.invoice_delivery;
create policy "admin full access" on public.invoice_delivery
  for all to authenticated
  using (public.is_edutrack_admin())
  with check (public.is_edutrack_admin());
