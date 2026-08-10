-- EduTrack — schools, sibling groups, family invoices, admin-only RLS.
-- Idempotent: safe to re-run.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- schools
-- ---------------------------------------------------------------------------
create table if not exists public.schools (
  id         uuid primary key default gen_random_uuid(),
  name       text        not null unique,
  created_at timestamptz not null default now()
);

alter table public.students
  add column if not exists school_id uuid references public.schools(id) on delete set null;

create index if not exists students_school_id_idx on public.students (school_id);

-- ---------------------------------------------------------------------------
-- siblings (family / sibling groups)
-- ---------------------------------------------------------------------------
create table if not exists public.siblings (
  id                  uuid primary key default gen_random_uuid(),
  family_name         text          not null,
  discount_percentage numeric(5,2)  not null default 10
                        check (discount_percentage >= 0 and discount_percentage <= 100),
  created_at          timestamptz   not null default now()
);

alter table public.students
  add column if not exists sibling_group_id uuid references public.siblings(id) on delete set null;

create index if not exists students_sibling_group_idx on public.students (sibling_group_id);

-- The rupee value of the sibling discount currently applied to this student.
-- Kept separate from `discount` (the manual/ad-hoc discount) so recalculating a
-- group never silently eats an admin-entered discount. `discount` is maintained
-- as (manual + sibling) by the app, and `final_fee` is generated from it.
alter table public.students
  add column if not exists sibling_discount_amount numeric(10,2) not null default 0
    check (sibling_discount_amount >= 0);

-- ---------------------------------------------------------------------------
-- family_invoices
--
-- One row per family. A student with no sibling_group_id is their own family,
-- keyed by the student id — so every active student appears exactly once.
-- Amounts come from fee_records, hence the month/year columns: callers filter
-- on them. Students with no fee record for a period contribute their final_fee
-- as due (matching how /fees and the dashboard treat un-generated months).
-- ---------------------------------------------------------------------------
create or replace view public.family_invoices as
with periods as (
  -- Every (student, period) pair that has a fee record, plus each student's
  -- own row for periods they were billed in. Driven off fee_records so the
  -- view stays bounded.
  select distinct month, year from public.fee_records
),
student_periods as (
  select
    s.id                                        as student_id,
    s.name                                      as student_name,
    s.class_name,
    s.sibling_group_id,
    s.final_fee,
    s.sibling_discount_amount,
    p.month,
    p.year,
    coalesce(f.amount_due,  s.final_fee)        as amount_due,
    coalesce(f.amount_paid, 0)                  as amount_paid
  from public.students s
  cross join periods p
  left join public.fee_records f
    on f.student_id = s.id and f.month = p.month and f.year = p.year
  where s.active
)
select
  coalesce(sp.sibling_group_id, sp.student_id)          as family_key,
  sp.sibling_group_id,
  coalesce(sib.family_name, sp.student_name)            as family_name,
  sp.month,
  sp.year,
  count(*)                                              as student_count,
  string_agg(sp.student_name, ', ' order by sp.student_name) as student_names,
  sum(sp.amount_due)                                    as total_due,
  sum(sp.amount_paid)                                   as total_paid,
  sum(sp.sibling_discount_amount)                       as total_discount,
  greatest(sum(sp.amount_due) - sum(sp.amount_paid), 0) as net_payable
from student_periods sp
left join public.siblings sib on sib.id = sp.sibling_group_id
group by
  coalesce(sp.sibling_group_id, sp.student_id),
  sp.sibling_group_id,
  coalesce(sib.family_name, sp.student_name),
  sp.month,
  sp.year;

-- The view must not bypass the caller's RLS.
alter view public.family_invoices set (security_invoker = on);

-- ---------------------------------------------------------------------------
-- Row Level Security — admin only
--
-- Access is restricted to the single administrator account. The email lives in
-- the JWT, so no extra table lookup is needed. Server Actions use the
-- service-role key and bypass RLS by design; the anon key can read nothing.
-- ---------------------------------------------------------------------------
create or replace function public.is_edutrack_admin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'admin@edutrack.com';
$$;

alter table public.schools  enable row level security;
alter table public.siblings enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'students', 'fee_records', 'whatsapp_logs', 'schools', 'siblings'
  ] loop
    execute format('drop policy if exists "authenticated full access" on public.%I', t);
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

grant select on public.family_invoices to authenticated;
