-- One-time (per-month) discount on a single fee record.
-- Idempotent: safe to re-run.
--
-- Distinct from the sibling discount, which lives on students.discount and
-- recurs every month. This one applies to exactly one month's fee — a waiver,
-- a hardship adjustment, an exam-month concession — and leaves the student's
-- standing fee untouched.
--
-- amount_due becomes a generated column so it can never drift away from
-- (gross_fee - monthly_discount), mirroring how students.final_fee works.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

-- The pre-discount figure. Backfilled from the existing amount_due, so
-- records created before this migration keep the amount they already had.
alter table public.fee_records
  add column if not exists gross_fee numeric(10,2);

update public.fee_records
   set gross_fee = amount_due
 where gross_fee is null;

alter table public.fee_records
  alter column gross_fee set default 0,
  alter column gross_fee set not null;

alter table public.fee_records drop constraint if exists fee_records_gross_fee_check;
alter table public.fee_records
  add constraint fee_records_gross_fee_check check (gross_fee >= 0);

alter table public.fee_records
  add column if not exists monthly_discount numeric(10,2) not null default 0;

alter table public.fee_records drop constraint if exists fee_records_monthly_discount_check;
alter table public.fee_records
  add constraint fee_records_monthly_discount_check
  check (monthly_discount >= 0 and monthly_discount <= gross_fee);

alter table public.fee_records
  add column if not exists discount_reason text;

-- ---------------------------------------------------------------------------
-- amount_due becomes derived
-- ---------------------------------------------------------------------------
-- family_invoices selects amount_due, so it must be dropped before the column
-- can be replaced. It is recreated verbatim at the end of this migration.
drop view if exists public.family_invoices;

-- The status trigger names amount_due in its `update of` list, which counts as
-- a dependency. It is recreated below against the new input columns.
drop trigger if exists fee_records_sync_status on public.fee_records;

-- A plain column cannot be converted in place, so it is dropped and re-added
-- as generated. gross_fee was backfilled above, so no amount is lost.
do $$
begin
  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name   = 'fee_records'
       and column_name  = 'amount_due'
       and is_generated = 'NEVER'
  ) then
    alter table public.fee_records drop column amount_due;

    alter table public.fee_records
      add column amount_due numeric(10,2)
        generated always as (greatest(gross_fee - monthly_discount, 0)) stored;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Status trigger
-- ---------------------------------------------------------------------------
-- amount_due is generated now, so the trigger can no longer be fired by an
-- update *of* it, nor assign to it.
--
-- Critically, in a BEFORE trigger `new.amount_due` still holds the *old*
-- value: generated columns are computed after the trigger returns. Reading it
-- here would mis-stamp the status on the very update that changes the fee — a
-- full waiver would stay 'pending', and a payment matching the new amount
-- would read 'partial'. The amount owed is therefore recomputed from the
-- inputs, mirroring the generation expression.
create or replace function public.sync_fee_record_status()
returns trigger
language plpgsql
as $$
declare
  due numeric;
begin
  due := greatest(new.gross_fee - new.monthly_discount, 0);

  -- A fully-discounted student owes nothing, so the month is already settled.
  -- Without this, they'd sit on the reminders list permanently.
  if due <= 0 then
    new.status := 'paid';
  elsif new.amount_paid <= 0 then
    new.status := 'pending';
    new.paid_date := null;
  elsif new.amount_paid >= due then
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
  before insert or update of amount_paid, gross_fee, monthly_discount
  on public.fee_records
  for each row execute function public.sync_fee_record_status();

-- ---------------------------------------------------------------------------
-- family_invoices, recreated
-- ---------------------------------------------------------------------------
-- Unchanged from 20260804000001 except that total_discount now also carries
-- the per-month discount, so a family's saving reflects both kinds.
create or replace view public.family_invoices as
with periods as (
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
    coalesce(f.monthly_discount, 0)             as monthly_discount,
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
  sum(sp.sibling_discount_amount + sp.monthly_discount) as total_discount,
  sum(sp.monthly_discount)                              as total_monthly_discount,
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
