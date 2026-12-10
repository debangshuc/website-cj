-- FND-03 - Database foundation bundle for the NEW hosted Supabase project.
-- Requires Supabase Auth (auth.users); this is not a bare-Postgres migration.
-- Paste this whole file into the SQL Editor of the new project and Run once.
-- Safe to run again: extensions, tables, indexes, functions and reference rows are idempotent.
-- Extension types are schema-qualified (extensions.citext) so the script does not depend on search_path.
-- Do not run this against the legacy project.

-- ============================================================
-- 20261208090000_extensions.sql
-- ============================================================
-- FND-03 - Database foundation
-- Required extensions for UUID generation, case-insensitive text and trigram search.
-- Extensions live in the dedicated `extensions` schema, which Supabase adds to the
-- database search_path for application roles.

create schema if not exists extensions;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ============================================================
-- 20261208090001_enums.sql
-- ============================================================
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

-- ============================================================
-- 20261208090002_profiles.sql
-- ============================================================
-- FND-03 - Database foundation
-- Profiles mirror auth.users and carry the application role. RLS is enabled later in
-- 20261208090007_rls_lockdown.sql; no browser policies are created in v1.
--
-- First owner bootstrap (local and production):
--   1. Create the first auth user through Supabase Studio or the admin API.
--   2. handle_new_user() creates the matching profile with role = 'staff'.
--   3. Promote it once, with a real email substituted:
--        update public.profiles
--           set role = 'owner', activated_at = now()
--         where email = '<owner-email>';
--   assert_owner_exists() then protects every later demotion/deactivation of the last
--   active owner.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext not null,
  full_name text not null,
  role public.user_role not null default 'staff',
  is_active boolean not null default true,
  invited_at timestamptz,
  activated_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_email_key unique (email),
  constraint profiles_full_name_length_check check (char_length(full_name) between 2 and 120)
);

create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_active_idx on public.profiles (is_active);

-- Generic updated-at helper, reused by settings, payment methods and categories.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- Create the profile when Supabase Auth creates a user. Role is always staff; an Owner
-- promotes the first user explicitly. Full name comes from user metadata, falling back
-- to the email local part and then a safe default so the length constraint cannot fail.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name text;
begin
  v_full_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');

  if v_full_name is null then
    v_full_name := split_part(coalesce(new.email, ''), '@', 1);
  end if;

  if char_length(v_full_name) < 2 then
    v_full_name := 'User';
  end if;

  insert into public.profiles (id, email, full_name, role, invited_at)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@no-email.invalid'),
    left(v_full_name, 120),
    'staff',
    now()
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Guard the "at least one active owner" invariant. It only fires when an UPDATE or
-- DELETE actually removes the last active owner, so the bootstrap period (no owner
-- yet) and ordinary profile updates remain possible.
create or replace function public.assert_owner_exists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'DELETE' and old.role = 'owner' and old.is_active)
     or (
       tg_op = 'UPDATE'
       and old.role = 'owner'
       and old.is_active
       and (new.role <> 'owner' or not new.is_active)
     ) then
    if not exists (
      select 1
      from public.profiles p
      where p.id <> old.id
        and p.role = 'owner'
        and p.is_active
    ) then
      raise exception 'At least one active owner must exist'
        using errcode = '23514',
              hint = 'Promote another active owner before demoting or deactivating the last owner.';
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists profiles_assert_owner_exists_update on public.profiles;
create trigger profiles_assert_owner_exists_update
  after update of role, is_active on public.profiles
  for each row
  execute function public.assert_owner_exists();

drop trigger if exists profiles_assert_owner_exists_delete on public.profiles;
create trigger profiles_assert_owner_exists_delete
  after delete on public.profiles
  for each row
  execute function public.assert_owner_exists();

-- ============================================================
-- 20261208090003_business_settings.sql
-- ============================================================
-- FND-03 - Database foundation
-- Singleton business settings row. The API updates it; it is never deleted.

create table if not exists public.business_settings (
  id smallint primary key default 1,
  business_name text not null default 'Retro Chibi',
  address text,
  phone text,
  email extensions.citext,
  logo_path text,
  currency char(3) not null default 'INR',
  timezone text not null default 'Asia/Kolkata',
  default_low_stock_threshold integer not null default 5,
  receipt_footer text,
  alerts_enabled boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint business_settings_singleton_check check (id = 1),
  constraint business_settings_address_length_check check (address is null or char_length(address) <= 300),
  constraint business_settings_phone_length_check check (phone is null or char_length(phone) <= 30),
  constraint business_settings_currency_check check (currency = 'INR'),
  constraint business_settings_timezone_check check (timezone = 'Asia/Kolkata'),
  constraint business_settings_low_stock_threshold_check
    check (default_low_stock_threshold between 0 and 100000),
  constraint business_settings_receipt_footer_length_check
    check (receipt_footer is null or char_length(receipt_footer) <= 300)
);

drop trigger if exists business_settings_set_updated_at on public.business_settings;
create trigger business_settings_set_updated_at
  before update on public.business_settings
  for each row
  execute function public.set_updated_at();

insert into public.business_settings (
  id,
  business_name,
  currency,
  timezone,
  default_low_stock_threshold,
  receipt_footer,
  alerts_enabled
)
values (
  1,
  'Retro Chibi',
  'INR',
  'Asia/Kolkata',
  5,
  'Thank you for shopping with Retro Chibi.',
  true
)
on conflict (id) do nothing;

-- ============================================================
-- 20261208090004_payment_methods.sql
-- ============================================================
-- FND-03 - Database foundation
-- Payment methods are never hard-deleted; deactivation is a soft delete.

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name extensions.citext not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_name_key unique (name),
  constraint payment_methods_name_length_check check (char_length(name) between 1 and 40)
);

create index if not exists payment_methods_active_sort_idx
  on public.payment_methods (is_active, sort_order, name);

drop trigger if exists payment_methods_set_updated_at on public.payment_methods;
create trigger payment_methods_set_updated_at
  before update on public.payment_methods
  for each row
  execute function public.set_updated_at();

insert into public.payment_methods (name, sort_order)
values
  ('Cash', 10),
  ('UPI', 20),
  ('Card', 30),
  ('Bank Transfer', 40),
  ('Other', 50)
on conflict (name) do nothing;

-- ============================================================
-- 20261208090005_categories.sql
-- ============================================================
-- FND-03 - Database foundation
-- Flat category hierarchy. Inactive categories stay attached to products.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name extensions.citext not null,
  description text,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_key unique (name),
  constraint categories_name_length_check check (char_length(name) between 1 and 60),
  constraint categories_description_length_check
    check (description is null or char_length(description) <= 300)
);

create index if not exists categories_active_name_idx
  on public.categories (is_active, name);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
  before update on public.categories
  for each row
  execute function public.set_updated_at();

insert into public.categories (name, description)
values
  ('Apparel', 'Tees, hoodies and wearables'),
  ('Accessories', 'Bags, pins and small goods'),
  ('Stationery', 'Notebooks, pens and paper'),
  ('Home', 'Mugs, decor and homeware'),
  ('Electronics', 'Small devices and cables'),
  ('Uncategorized', 'Explicit fallback for products that do not fit yet')
on conflict (name) do nothing;

-- ============================================================
-- 20261208090006_activity_log.sql
-- ============================================================
-- FND-03 - Database foundation
-- Append-only audit trail. `action` is text (not an enum) so new events do not need a
-- migration. Metadata must never contain passwords, tokens or full request bodies.

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint activity_log_summary_length_check check (char_length(summary) <= 300)
);

create index if not exists activity_log_created_idx
  on public.activity_log (created_at desc);
create index if not exists activity_log_actor_idx
  on public.activity_log (actor_id);
create index if not exists activity_log_entity_idx
  on public.activity_log (entity_type, entity_id);
create index if not exists activity_log_action_idx
  on public.activity_log (action);

-- ============================================================
-- 20261208090007_rls_lockdown.sql
-- ============================================================
-- FND-03 - Database foundation
-- RLS baseline: every application table is protected, and the browser-facing roles get
-- no table, sequence or function privileges. The Render API uses a server-only
-- privileged connection; the Supabase service role is limited to Auth/Storage admin use.

alter table public.profiles enable row level security;
alter table public.business_settings enable row level security;
alter table public.payment_methods enable row level security;
alter table public.categories enable row level security;
alter table public.activity_log enable row level security;

-- No permissive policies exist for anon/authenticated in v1 (defence in depth: even
-- with the public anon key, the Data API cannot read application tables).
revoke all on table public.profiles from anon, authenticated;
revoke all on table public.business_settings from anon, authenticated;
revoke all on table public.payment_methods from anon, authenticated;
revoke all on table public.categories from anon, authenticated;
revoke all on table public.activity_log from anon, authenticated;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Future objects created by migrations (run as postgres) must not be auto-exposed.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- ============================================================
-- 20261208090008_service_role_grants.sql
-- ============================================================
-- FND-03 - Database foundation
-- Server-side grants. service_role is used only by the backend for Auth admin and
-- Storage operations; it never reaches the browser. It bypasses RLS, so table grants
-- are explicit here for clarity and for future non-bypass server roles.

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ============================================================
-- Reference seed (from supabase/seed.sql) - inserts only
-- ============================================================
-- FND-03 - Reference seed (local resets and fresh projects).
-- Reference data only: business settings, payment methods and categories.
-- No demo users, products, sales, movements or images belong here.
-- The same rows are inserted idempotently by the reference migrations; this file is a
-- safety net for `supabase db reset` and can be re-run without duplicating rows.


insert into public.business_settings (
  id,
  business_name,
  currency,
  timezone,
  default_low_stock_threshold,
  receipt_footer,
  alerts_enabled
)
values (
  1,
  'Retro Chibi',
  'INR',
  'Asia/Kolkata',
  5,
  'Thank you for shopping with Retro Chibi.',
  true
)
on conflict (id) do nothing;

insert into public.payment_methods (name, sort_order)
values
  ('Cash', 10),
  ('UPI', 20),
  ('Card', 30),
  ('Bank Transfer', 40),
  ('Other', 50)
on conflict (name) do nothing;

insert into public.categories (name, description)
values
  ('Apparel', 'Tees, hoodies and wearables'),
  ('Accessories', 'Bags, pins and small goods'),
  ('Stationery', 'Notebooks, pens and paper'),
  ('Home', 'Mugs, decor and homeware'),
  ('Electronics', 'Small devices and cables'),
  ('Uncategorized', 'Explicit fallback for products that do not fit yet')
on conflict (name) do nothing;
