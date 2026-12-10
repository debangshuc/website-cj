-- FND-03 - Database foundation
-- Shared enums. Sales, stock movement and adjustment tickets add behaviour that uses
-- these types; the types themselves are created once here.

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'user_role' and n.nspname = 'public'
  ) then
    create type public.user_role as enum ('owner', 'staff');
  end if;

  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'sale_status' and n.nspname = 'public'
  ) then
    create type public.sale_status as enum ('completed', 'void');
  end if;

  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'movement_type' and n.nspname = 'public'
  ) then
    create type public.movement_type as enum ('stock_in', 'sale', 'void', 'adjustment');
  end if;

  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'adjustment_reason' and n.nspname = 'public'
  ) then
    create type public.adjustment_reason as enum (
      'damage',
      'count_correction',
      'customer_return',
      'sample',
      'other'
    );
  end if;
end
$$;
