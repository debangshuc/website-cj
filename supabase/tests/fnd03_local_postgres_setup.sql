-- FND-03 - TEST-ONLY scaffolding for a disposable local PostgreSQL cluster.
-- This file is NOT a production migration. It approximates the Supabase environment
-- (auth schema, browser roles and permissive default grants) so the real migrations can
-- be applied and rejected/verified without Docker.
--
-- Run against a fresh database:
--   psql -p 55432 -U postgres -d retro_chibi_test -v ON_ERROR_STOP=1 \
--        -f supabase/tests/fnd03_local_postgres_setup.sql

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;

  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;

  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

-- Supabase gives the Data API roles usage on public plus permissive default grants.
-- The RLS migration must remove these from anon/authenticated.
grant usage on schema public to anon, authenticated, service_role;

alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;

-- Minimal stand-in for Supabase Auth. Only the columns used by FND-03 are needed.
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
