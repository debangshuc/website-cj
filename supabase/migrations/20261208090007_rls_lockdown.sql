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
