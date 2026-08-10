-- EduTrack — Attendance System
-- Adds the weekly class schedule, per-date overrides, and daily attendance.
-- Idempotent: safe to re-run.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- class_schedule — the default weekly timetable, one row per weekday.
--
-- day_of_week is the natural key: exactly one default row per day, so an
-- upsert on it is enough to edit the timetable from /schedule.
-- ---------------------------------------------------------------------------
create table if not exists public.class_schedule (
  id          uuid primary key default gen_random_uuid(),
  day_of_week text not null unique check (day_of_week in (
                'Monday', 'Tuesday', 'Wednesday',
                'Thursday', 'Friday', 'Saturday', 'Sunday'
              )),
  start_time  time not null,
  end_time    time not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint class_schedule_times_ordered check (end_time > start_time)
);

-- ---------------------------------------------------------------------------
-- schedule_overrides — a single date that departs from the weekly default.
--
-- Either the whole day is off (is_off), or the timings differ for that date.
-- The check keeps those two states from contradicting each other.
-- ---------------------------------------------------------------------------
create table if not exists public.schedule_overrides (
  id            uuid primary key default gen_random_uuid(),
  override_date date not null unique,
  is_off        boolean not null default false,
  start_time    time,
  end_time      time,
  reason        text,
  created_at    timestamptz not null default now(),
  constraint schedule_overrides_shape check (
    case
      -- A full day off carries no timings.
      when is_off then start_time is null and end_time is null
      -- A timing change must supply both ends, in order.
      else start_time is not null and end_time is not null and end_time > start_time
    end
  )
);

create index if not exists schedule_overrides_date_idx
  on public.schedule_overrides (override_date);

-- ---------------------------------------------------------------------------
-- attendance — one row per student per day.
--
-- The UNIQUE(student_id, date) pair is what makes the scanner idempotent: a
-- second scan updates the existing row (check-out) instead of inserting a
-- duplicate.
-- ---------------------------------------------------------------------------
create table if not exists public.attendance (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  date       date not null default current_date,
  check_in   timestamptz,
  check_out  timestamptz,
  status     text not null default 'present'
               check (status in ('present', 'absent', 'late')),
  marked_by  text not null default 'manual'
               check (marked_by in ('qr', 'manual', 'code')),
  created_at timestamptz not null default now(),
  unique (student_id, date)
);

create index if not exists attendance_date_idx       on public.attendance (date);
create index if not exists attendance_student_idx    on public.attendance (student_id);
-- Serves the weekly report and the consecutive-absence alert scan.
create index if not exists attendance_student_date_idx
  on public.attendance (student_id, date desc);

-- ---------------------------------------------------------------------------
-- Seed the default timetable.
--
-- Mon/Tue/Wed  17:00–20:00
-- Fri/Sat      15:00–18:00
-- Thu/Sun      off (kept as inactive rows so /schedule can toggle them back on
--              without needing to invent times)
-- ---------------------------------------------------------------------------
insert into public.class_schedule (day_of_week, start_time, end_time, is_active)
values
  ('Monday',    '17:00', '20:00', true),
  ('Tuesday',   '17:00', '20:00', true),
  ('Wednesday', '17:00', '20:00', true),
  ('Thursday',  '17:00', '20:00', false),
  ('Friday',    '15:00', '18:00', true),
  ('Saturday',  '15:00', '18:00', true),
  ('Sunday',    '15:00', '18:00', false)
on conflict (day_of_week) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security — admin only, matching the existing tables.
-- Server Actions use the service-role key and bypass RLS by design.
-- ---------------------------------------------------------------------------
alter table public.class_schedule     enable row level security;
alter table public.schedule_overrides enable row level security;
alter table public.attendance         enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'class_schedule', 'schedule_overrides', 'attendance'
  ] loop
    execute format('drop policy if exists "admin full access" on public.%I', t);
    execute format(
      'create policy "admin full access" on public.%I
         for all to authenticated
         using (public.is_edutrack_admin())
         with check (public.is_edutrack_admin())',
      t
    );
  end loop;
end;
$$;
