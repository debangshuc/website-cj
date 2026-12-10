-- FND-03 - TEST-ONLY verification on a disposable local PostgreSQL cluster.
-- Run after: setup script, all migrations in timestamp order, and seed.sql twice.
--   psql -p 55432 -U postgres -d retro_chibi_test -v ON_ERROR_STOP=1 \
--        -f supabase/tests/fnd03_checks.sql

\echo '== Extensions =='
do $$
begin
  if not exists (
    select 1
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto' and n.nspname = 'extensions'
  ) then
    raise exception 'pgcrypto is not installed in the extensions schema';
  end if;

  if not exists (
    select 1
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'citext' and n.nspname = 'extensions'
  ) then
    raise exception 'citext is not installed in the extensions schema';
  end if;

  if not exists (
    select 1
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pg_trgm' and n.nspname = 'extensions'
  ) then
    raise exception 'pg_trgm is not installed in the extensions schema';
  end if;
end
$$;

\echo '== Enums =='
do $$
begin
  if (
    select array_agg(e.enumlabel order by e.enumsortorder)
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'user_role'
  )::text[] is distinct from array['owner', 'staff']::text[] then
    raise exception 'user_role values are wrong';
  end if;

  if (
    select array_agg(e.enumlabel order by e.enumsortorder)
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'sale_status'
  )::text[] is distinct from array['completed', 'void']::text[] then
    raise exception 'sale_status values are wrong';
  end if;

  if (
    select array_agg(e.enumlabel order by e.enumsortorder)
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'movement_type'
  )::text[] is distinct from array['stock_in', 'sale', 'void', 'adjustment']::text[] then
    raise exception 'movement_type values are wrong';
  end if;

  if (
    select array_agg(e.enumlabel order by e.enumsortorder)
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'adjustment_reason'
  )::text[] is distinct from array['damage', 'count_correction', 'customer_return', 'sample', 'other']::text[] then
    raise exception 'adjustment_reason values are wrong';
  end if;
end
$$;

\echo '== Reference data (seed applied twice must not duplicate) =='
do $$
declare
  r record;
begin
  if (select count(*) from public.business_settings) <> 1 then
    raise exception 'business_settings must contain exactly one row';
  end if;

  if not exists (
    select 1
    from public.business_settings
    where id = 1
      and business_name = 'Retro Chibi'
      and currency = 'INR'
      and timezone = 'Asia/Kolkata'
      and default_low_stock_threshold = 5
      and receipt_footer = 'Thank you for shopping with Retro Chibi.'
      and alerts_enabled
      and address is null
      and phone is null
      and email is null
      and logo_path is null
  ) then
    raise exception 'business_settings row does not match the reference defaults';
  end if;

  if (select count(*) from public.payment_methods) <> 5 then
    raise exception 'payment_methods must contain exactly 5 rows, found %',
      (select count(*) from public.payment_methods);
  end if;

  for r in
    select * from (values
      ('Cash', 10),
      ('UPI', 20),
      ('Card', 30),
      ('Bank Transfer', 40),
      ('Other', 50)
    ) as expected(name, sort_order)
  loop
    if not exists (
      select 1
      from public.payment_methods p
      where p.name = r.name and p.sort_order = r.sort_order and p.is_active
    ) then
      raise exception 'payment method % (%) is missing or wrong', r.name, r.sort_order;
    end if;
  end loop;

  if (select count(*) from public.categories) <> 6 then
    raise exception 'categories must contain exactly 6 rows, found %',
      (select count(*) from public.categories);
  end if;

  for r in
    select * from (values
      ('Apparel', 'Tees, hoodies and wearables'),
      ('Accessories', 'Bags, pins and small goods'),
      ('Stationery', 'Notebooks, pens and paper'),
      ('Home', 'Mugs, decor and homeware'),
      ('Electronics', 'Small devices and cables'),
      ('Uncategorized', 'Explicit fallback for products that do not fit yet')
    ) as expected(name, description)
  loop
    if not exists (
      select 1
      from public.categories c
      where c.name = r.name and c.description = r.description and c.is_active
    ) then
      raise exception 'category % is missing or wrong', r.name;
    end if;
  end loop;

  if (select count(*) from public.activity_log) <> 0 then
    raise exception 'activity_log must be empty after reference seeding';
  end if;
end
$$;

\echo '== RLS enabled and no permissive policies =='
do $$
declare
  r record;
begin
  for r in
    select c.relname
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind = 'r'
  loop
    if not (
      select c.relrowsecurity
      from pg_class c
      where c.oid = format('public.%I', r.relname)::regclass
    ) then
      raise exception 'RLS is not enabled on public.%', r.relname;
    end if;
  end loop;

  if exists (select 1 from pg_policies where schemaname = 'public') then
    raise exception 'public has RLS policies; FND-03 expects none in v1';
  end if;
end
$$;

\echo '== Grants: anon/authenticated denied, service_role allowed =='
do $$
declare
  t text;
  priv text;
begin
  foreach t in array array[
    'profiles',
    'business_settings',
    'payment_methods',
    'categories',
    'activity_log'
  ]
  loop
    foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE']
    loop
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

  if has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE') then
    raise exception 'anon must not execute handle_new_user()';
  end if;

  if has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') then
    raise exception 'authenticated must not execute handle_new_user()';
  end if;

  if not has_function_privilege('service_role', 'public.handle_new_user()', 'EXECUTE') then
    raise exception 'service_role must be able to execute handle_new_user()';
  end if;
end
$$;

\echo '== Behaviour: auth trigger, owner guard, singleton, citext, updated_at =='
begin;

do $$
declare
  v_owner constant uuid := '11111111-1111-4111-8111-111111111111';
  v_second constant uuid := '22222222-2222-4222-8222-222222222222';
  v_third constant uuid := '33333333-3333-4333-8333-333333333333';
  v_name text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_owner, 'Owner@Example.test', '{"full_name":"Test Owner"}'::jsonb);

  select full_name into v_name from public.profiles where id = v_owner;

  if v_name is distinct from 'Test Owner' then
    raise exception 'handle_new_user() did not copy full_name, got %', v_name;
  end if;

  if not exists (
    select 1 from public.profiles
    where id = v_owner and email = 'owner@example.test' and role = 'staff'
      and is_active and invited_at is not null and activated_at is null
  ) then
    raise exception 'handle_new_user() did not create the expected staff profile';
  end if;

  -- Bootstrap promotion: the first user starts as staff and is promoted once.
  update public.profiles
     set role = 'owner', activated_at = now()
   where id = v_owner;

  insert into auth.users (id, email, raw_user_meta_data)
  values (v_second, 'second@example.test', '{"full_name":"Second Owner"}'::jsonb);

  -- No metadata: the email local part is the fallback name.
  insert into auth.users (id, email)
  values (v_third, 'xy@example.test');

  if not exists (
    select 1 from public.profiles where id = v_third and full_name = 'xy' and role = 'staff'
  ) then
    raise exception 'handle_new_user() fallback name is wrong';
  end if;

  -- The last active owner cannot be demoted.
  begin
    update public.profiles set role = 'staff' where id = v_owner;
    raise exception 'owner guard did not block demoting the last active owner';
  exception
    when check_violation then null;
  end;

  -- The last active owner cannot be deactivated.
  begin
    update public.profiles set is_active = false where id = v_owner;
    raise exception 'owner guard did not block deactivating the last active owner';
  exception
    when check_violation then null;
  end;

  -- The last active owner cannot be deleted (cascade from auth.users).
  begin
    delete from auth.users where id = v_owner;
    raise exception 'owner guard did not block deleting the last active owner';
  exception
    when check_violation then null;
  end;

  -- Promote a second owner, then the first can be demoted.
  update public.profiles
     set role = 'owner', activated_at = now()
   where id = v_second;

  update public.profiles set role = 'staff' where id = v_owner;

  -- The remaining active owner is now protected.
  begin
    update public.profiles set is_active = false where id = v_second;
    raise exception 'owner guard did not block deactivating the last active owner';
  exception
    when check_violation then null;
  end;

  -- created_at/updated_at trigger: updated_at is refreshed even if both are forced old.
  update public.profiles
     set created_at = '2000-01-01T00:00:00Z',
         updated_at = '2000-01-01T00:00:00Z'
   where id = v_owner;

  if not exists (
    select 1 from public.profiles where id = v_owner and updated_at > created_at
  ) then
    raise exception 'profiles updated_at trigger did not fire';
  end if;

  -- business_settings is a singleton.
  begin
    insert into public.business_settings (id) values (2);
    raise exception 'business_settings singleton check did not block id = 2';
  exception
    when check_violation then null;
  end;

  -- citext makes names case-insensitively unique.
  begin
    insert into public.payment_methods (name) values ('cash');
    raise exception 'citext uniqueness did not block a lower-case duplicate';
  exception
    when unique_violation then null;
  end;

  -- activity_log accepts a normal append-only entry.
  insert into public.activity_log (
    actor_id, actor_name, action, entity_type, entity_id, summary
  )
  values (
    v_second,
    'Second Owner',
    'sale.created',
    'sale',
    '44444444-4444-4444-8444-444444444444',
    'Created a test sale entry'
  );

  if not exists (
    select 1 from public.activity_log
    where action = 'sale.created' and metadata = '{}'::jsonb and actor_name = 'Second Owner'
  ) then
    raise exception 'activity_log insert/default metadata failed';
  end if;
end
$$;

rollback;

\echo 'All FND-03 local PostgreSQL checks passed.'
