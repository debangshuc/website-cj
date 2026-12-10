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
