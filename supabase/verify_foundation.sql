-- FND-03 - Read-only verification for the NEW hosted Supabase project.
-- Paste into the project's SQL Editor AFTER running supabase/foundation_bundle.sql.
-- Every statement is read-only. Expect "ALL FND-03 CHECKS PASSED" at the end.
-- Do not run against the legacy project.

-- == 1. Extensions ==
select e.extname, n.nspname as installed_schema
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname in ('pgcrypto', 'citext', 'pg_trgm')
order by e.extname;

-- == 2. Business settings singleton ==
select id,
       business_name,
       currency,
       timezone,
       default_low_stock_threshold,
       receipt_footer,
       alerts_enabled
from public.business_settings
where id = 1;

-- == 3. Reference payment methods ==
select name, sort_order, is_active
from public.payment_methods
order by sort_order, name;

-- == 4. Reference categories ==
select name, description, is_active
from public.categories
order by name;

-- == 5. Auth profile trigger and guard functions ==
select c.relnamespace::regnamespace as table_schema,
       c.relname as table_name,
       t.tgname as trigger_name,
       p.proname as function_name,
       t.tgenabled as enabled
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_proc p on p.oid = t.tgfoid
where not t.tgisinternal
  and (
    (c.relnamespace = 'auth'::regnamespace and c.relname = 'users')
    or (c.relnamespace = 'public'::regnamespace and c.relname = 'profiles')
  )
order by table_schema, trigger_name;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('handle_new_user', 'assert_owner_exists', 'set_updated_at')
order by p.proname;

-- == 6. RLS on application tables ==
select c.relname,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced,
       (select count(*)
          from pg_policies p
         where p.schemaname = 'public'
           and p.tablename = c.relname) as policy_count
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relkind = 'r'
order by c.relname;

-- == 7. anon/authenticated/service_role table privileges ==
select c.relname,
       r.role_name,
       has_table_privilege(r.role_name, format('public.%I', c.relname), 'SELECT') as can_select,
       has_table_privilege(r.role_name, format('public.%I', c.relname), 'INSERT') as can_insert,
       has_table_privilege(r.role_name, format('public.%I', c.relname), 'UPDATE') as can_update,
       has_table_privilege(r.role_name, format('public.%I', c.relname), 'DELETE') as can_delete
from pg_class c
cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role_name)
where c.relnamespace = 'public'::regnamespace
  and c.relkind = 'r'
order by c.relname, r.role_name;

-- == 8. Assertions ==
do $$
declare
  r record;
  t text;
  priv text;
begin
  if not exists (
    select 1 from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto' and n.nspname = 'extensions'
  ) then
    raise exception 'pgcrypto is not installed in the extensions schema';
  end if;

  if not exists (
    select 1 from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'citext' and n.nspname = 'extensions'
  ) then
    raise exception 'citext is not installed in the extensions schema';
  end if;

  if not exists (
    select 1 from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pg_trgm' and n.nspname = 'extensions'
  ) then
    raise exception 'pg_trgm is not installed in the extensions schema';
  end if;

  if (select count(*) from public.business_settings) <> 1 then
    raise exception 'business_settings must contain exactly one row';
  end if;

  if not exists (
    select 1 from public.business_settings
    where id = 1
      and business_name = 'Retro Chibi'
      and currency = 'INR'
      and timezone = 'Asia/Kolkata'
      and default_low_stock_threshold = 5
      and alerts_enabled
  ) then
    raise exception 'business_settings row does not match the reference defaults';
  end if;

  if (select count(*) from public.payment_methods) <> 5 then
    raise exception 'expected 5 payment methods, found %',
      (select count(*) from public.payment_methods);
  end if;

  for t in select unnest(array['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other']) loop
    if not exists (
      select 1 from public.payment_methods p where p.name = t and p.is_active
    ) then
      raise exception 'payment method % is missing or inactive', t;
    end if;
  end loop;

  if (select count(*) from public.categories) <> 6 then
    raise exception 'expected 6 categories, found %', (select count(*) from public.categories);
  end if;

  for t in select unnest(array[
    'Apparel', 'Accessories', 'Stationery', 'Home', 'Electronics', 'Uncategorized'
  ]) loop
    if not exists (
      select 1 from public.categories c where c.name = t and c.is_active
    ) then
      raise exception 'category % is missing or inactive', t;
    end if;
  end loop;

  if not exists (
    select 1
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_proc p on p.oid = tg.tgfoid
    where c.relnamespace = 'auth'::regnamespace
      and c.relname = 'users'
      and tg.tgname = 'on_auth_user_created'
      and p.proname = 'handle_new_user'
      and tg.tgenabled = 'O'
  ) then
    raise exception 'handle_new_user trigger on auth.users is missing or disabled';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'assert_owner_exists'
  ) then
    raise exception 'assert_owner_exists() is missing';
  end if;

  if (
    select count(*) from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    where c.relnamespace = 'public'::regnamespace
      and c.relname = 'profiles'
      and tg.tgname in ('profiles_assert_owner_exists_update', 'profiles_assert_owner_exists_delete')
  ) <> 2 then
    raise exception 'owner guard triggers on profiles are missing';
  end if;

  for r in
    select c.relname
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind = 'r'
  loop
    if not (
      select c.relrowsecurity from pg_class c
      where c.oid = format('public.%I', r.relname)::regclass
    ) then
      raise exception 'RLS is not enabled on public.%', r.relname;
    end if;
  end loop;

  if exists (select 1 from pg_policies where schemaname = 'public') then
    raise exception 'public has RLS policies; FND-03 expects none in v1';
  end if;

  foreach t in array array[
    'profiles', 'business_settings', 'payment_methods', 'categories', 'activity_log'
  ] loop
    foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('anon', format('public.%I', t), priv) then
        raise exception 'anon must not have % on public.%', priv, t;
      end if;
      if has_table_privilege('authenticated', format('public.%I', t), priv) then
        raise exception 'authenticated must not have % on public.%', priv, t;
      end if;
      if not has_table_privilege('service_role', format('public.%I', t), priv) then
        raise exception 'service_role must have % on public.%', priv, t;
      end if;
    end loop;
  end loop;
end
$$;

select 'ALL FND-03 CHECKS PASSED' as result;
