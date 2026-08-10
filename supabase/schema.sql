-- EduTrack — Coaching Center Management
-- Run in Supabase SQL Editor (or `supabase db push`).
-- Idempotent: safe to re-run.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- students
-- ---------------------------------------------------------------------------
create table if not exists public.students (
  id              uuid primary key default gen_random_uuid(),
  name            text        not null,
  father_name     text        not null,
  school_name     text,
  date_of_birth   date,
  class_name      text        not null,
  whatsapp_number text,
  monthly_fee     numeric(10,2) not null default 0 check (monthly_fee >= 0),
  discount        numeric(10,2) not null default 0 check (discount >= 0),
  discount_reason text,
  -- final_fee is derived; generated column keeps it always consistent.
  final_fee       numeric(10,2) generated always as (
                    greatest(monthly_fee - discount, 0)
                  ) stored,
  sibling_id      uuid references public.students(id) on delete set null,
  unique_code     text        not null unique,
  active          boolean     not null default true,
  created_at      timestamptz not null default now()
);

-- A student cannot be their own sibling.
alter table public.students drop constraint if exists students_sibling_not_self;
alter table public.students
  add constraint students_sibling_not_self check (sibling_id is null or sibling_id <> id);

create index if not exists students_class_name_idx on public.students (class_name);
create index if not exists students_active_idx     on public.students (active);
create index if not exists students_name_idx       on public.students (lower(name));

-- ---------------------------------------------------------------------------
-- unique_code auto-generation: STU-001, STU-002, ...
-- A dedicated sequence avoids the race/gap problems of max()+1.
-- ---------------------------------------------------------------------------
create sequence if not exists public.student_code_seq;

create or replace function public.set_student_unique_code()
returns trigger
language plpgsql
as $$
begin
  if new.unique_code is null or new.unique_code = '' then
    new.unique_code := 'STU-' || lpad(nextval('public.student_code_seq')::text, 3, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists students_set_unique_code on public.students;
create trigger students_set_unique_code
  before insert on public.students
  for each row execute function public.set_student_unique_code();

-- If re-running against existing rows, advance the sequence past the current
-- max. `is_called = false` means the next nextval() returns this value itself,
-- so a fresh install correctly issues STU-001.
select setval(
  'public.student_code_seq',
  coalesce(
    (select max(nullif(regexp_replace(unique_code, '\D', '', 'g'), '')::bigint) + 1
     from public.students),
    1
  ),
  false
);

-- ---------------------------------------------------------------------------
-- fee_records
-- ---------------------------------------------------------------------------
create table if not exists public.fee_records (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  month       text not null,           -- "January" ... "December"
  year        int  not null check (year between 2000 and 2100),
  amount_due  numeric(10,2) not null default 0 check (amount_due >= 0),
  amount_paid numeric(10,2) not null default 0 check (amount_paid >= 0),
  status      text not null default 'pending'
                check (status in ('paid', 'pending', 'partial')),
  paid_date   date,
  notes       text,
  created_at  timestamptz not null default now(),
  -- One record per student per month/year. Required for the upsert-based
  -- "generate fees" flow to be safely repeatable.
  unique (student_id, month, year)
);

create index if not exists fee_records_period_idx  on public.fee_records (year, month);
create index if not exists fee_records_student_idx on public.fee_records (student_id);
create index if not exists fee_records_status_idx  on public.fee_records (status);

-- Keep status/paid_date consistent with the amounts, whatever the caller sends.
create or replace function public.sync_fee_record_status()
returns trigger
language plpgsql
as $$
begin
  -- A fully-discounted student owes nothing, so the month is already settled.
  -- Without this, they'd sit on the reminders list permanently.
  if new.amount_due <= 0 then
    new.status := 'paid';
  elsif new.amount_paid <= 0 then
    new.status := 'pending';
    new.paid_date := null;
  elsif new.amount_paid >= new.amount_due then
    new.status := 'paid';
    new.paid_date := coalesce(new.paid_date, current_date);
  else
    new.status := 'partial';
    new.paid_date := coalesce(new.paid_date, current_date);
  end if;
  return new;
end;
$$;

drop trigger if exists fee_records_sync_status on public.fee_records;
create trigger fee_records_sync_status
  before insert or update of amount_paid, amount_due on public.fee_records
  for each row execute function public.sync_fee_record_status();

-- ---------------------------------------------------------------------------
-- whatsapp_logs
-- ---------------------------------------------------------------------------
create table if not exists public.whatsapp_logs (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id) on delete cascade,
  message    text not null,
  sent_at    timestamptz not null default now(),
  status     text not null default 'sent' check (status in ('sent', 'failed'))
);

create index if not exists whatsapp_logs_student_idx on public.whatsapp_logs (student_id, sent_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
--
-- This app is single-tenant staff-facing: every signed-in user is an
-- administrator of the centre. RLS is ON with authenticated-only policies, so
-- the anon key alone can read nothing. Server Actions use the service-role key
-- and bypass RLS by design.
--
-- If you add parent/student logins later, tighten these policies first.
-- ---------------------------------------------------------------------------
alter table public.students      enable row level security;
alter table public.fee_records   enable row level security;
alter table public.whatsapp_logs enable row level security;

drop policy if exists "authenticated full access" on public.students;
create policy "authenticated full access" on public.students
  for all to authenticated using (true) with check (true);

drop policy if exists "authenticated full access" on public.fee_records;
create policy "authenticated full access" on public.fee_records
  for all to authenticated using (true) with check (true);

drop policy if exists "authenticated full access" on public.whatsapp_logs;
create policy "authenticated full access" on public.whatsapp_logs
  for all to authenticated using (true) with check (true);
