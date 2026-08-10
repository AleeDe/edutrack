-- Sibling groups: allow a fixed-rupee discount as well as a percentage.
-- Idempotent: safe to re-run.

-- 'percentage' keeps the existing behaviour and stays the default, so every
-- group created before this migration continues to behave exactly as before.
alter table public.siblings
  add column if not exists discount_type text not null default 'percentage';

alter table public.siblings drop constraint if exists siblings_discount_type_check;
alter table public.siblings
  add constraint siblings_discount_type_check
    check (discount_type in ('percentage', 'fixed'));

-- The rupee amount taken off each discounted sibling when discount_type is
-- 'fixed'. Ignored for percentage groups, which keep using
-- discount_percentage.
alter table public.siblings
  add column if not exists discount_amount numeric(10,2) not null default 0
    check (discount_amount >= 0);

-- discount_percentage is only meaningful for percentage groups, so its 0-100
-- bound must not block a fixed-amount group from storing 0 there.
alter table public.siblings drop constraint if exists siblings_discount_percentage_check;
alter table public.siblings
  add constraint siblings_discount_percentage_check
    check (discount_percentage >= 0 and discount_percentage <= 100);
