-- BE-CAT-02 - TEST-ONLY schema and opening-stock smoke check.
-- Run after setup + all migrations + seed on the disposable local PostgreSQL 18 cluster:
--   psql -p 55432 -U postgres -d retro_chibi -v ON_ERROR_STOP=1 \
--        -f supabase/tests/be_cat_02_checks.sql
--
-- The whole check runs in a transaction and rolls back, so it leaves no rows behind.
-- Local PostgreSQL is a smoke check only; the hosted Supabase project is the source of
-- truth.

begin;

select '== Products and movements schema ==' as section;

do $$
begin
  if to_regclass('public.products') is null then
    raise exception 'public.products is missing';
  end if;
  if to_regclass('public.inventory_movements') is null then
    raise exception 'public.inventory_movements is missing';
  end if;
  if to_regclass('public.sku_seq') is null then
    raise exception 'public.sku_seq is missing';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.products'::regclass) then
    raise exception 'RLS is not enabled on public.products';
  end if;
  if not (
    select relrowsecurity from pg_class where oid = 'public.inventory_movements'::regclass
  ) then
    raise exception 'RLS is not enabled on public.inventory_movements';
  end if;

  if to_regclass('public.products_sku_key') is null then
    raise exception 'products_sku_key is missing';
  end if;
  if not (
    select indisunique from pg_index where indexrelid = 'public.products_sku_key'::regclass
  ) then
    raise exception 'products_sku_key is not unique';
  end if;
  if to_regclass('public.products_name_trgm_idx') is null then
    raise exception 'products_name_trgm_idx is missing';
  end if;
  if to_regclass('public.products_sku_trgm_idx') is null then
    raise exception 'products_sku_trgm_idx is missing';
  end if;
  if to_regclass('public.movements_product_created_idx') is null then
    raise exception 'movements_product_created_idx is missing';
  end if;

  if has_table_privilege('anon', 'public.products', 'SELECT') then
    raise exception 'anon can read products';
  end if;
  if has_table_privilege('authenticated', 'public.products', 'SELECT') then
    raise exception 'authenticated can read products';
  end if;
  if not has_table_privilege('service_role', 'public.products', 'SELECT') then
    raise exception 'service_role cannot read products';
  end if;
  if not has_table_privilege('service_role', 'public.inventory_movements', 'INSERT') then
    raise exception 'service_role cannot insert inventory movements';
  end if;
  if has_sequence_privilege('anon', 'public.sku_seq', 'USAGE') then
    raise exception 'anon can use sku_seq';
  end if;
  if not has_sequence_privilege('service_role', 'public.sku_seq', 'USAGE') then
    raise exception 'service_role cannot use sku_seq';
  end if;
end
$$;

select '== Opening stock movement, reconciliation and unique SKU ==' as section;

do $$
declare
  v_category uuid;
  v_product uuid;
  v_updated timestamptz;
begin
  select id into v_category from public.categories where name = 'Uncategorized';

  insert into public.products (
    name, sku, category_id, purchase_price_paise, selling_price_paise,
    stock_quantity, low_stock_threshold
  )
  values ('BE-CAT-02 Smoke', 'SMOKE-0001', v_category, 1000, 2000, 5, 5)
  returning id, updated_at into v_product, v_updated;

  insert into public.inventory_movements (
    product_id, movement_type, quantity_delta, balance_after, unit_cost_paise,
    note, created_by_name
  )
  values (v_product, 'stock_in', 5, 5, 1000, 'Opening count', 'Smoke Test');

  if exists (
    select 1
    from public.products p
    left join lateral (
      select balance_after
      from public.inventory_movements
      where product_id = p.id
      order by created_at desc, id desc
      limit 1
    ) m on true
    where p.id = v_product
      and p.stock_quantity <> coalesce(m.balance_after, 0)
  ) then
    raise exception 'opening-stock reconciliation failed';
  end if;

  -- Case-insensitive SKU uniqueness (citext + unique index).
  begin
    insert into public.products (
      name, sku, category_id, purchase_price_paise, selling_price_paise
    )
    values ('Duplicate SKU', 'smoke-0001', v_category, 1000, 2000);
    raise exception 'case-insensitive duplicate SKU was accepted';
  exception
    when unique_violation then null;
  end;

  -- Stock can never go negative.
  begin
    update public.products set stock_quantity = -1 where id = v_product;
    raise exception 'negative stock was accepted';
  exception
    when check_violation then null;
  end;

  -- A stock_in movement must carry a unit cost and no sale/reason.
  begin
    insert into public.inventory_movements (
      product_id, movement_type, quantity_delta, balance_after, created_by_name
    )
    values (v_product, 'stock_in', 1, 6, 'Smoke Test');
    raise exception 'malformed stock_in movement was accepted';
  exception
    when check_violation then null;
  end;

  delete from public.inventory_movements where product_id = v_product;
  delete from public.products where id = v_product;
end
$$;

select 'BE-CAT-02 checks passed' as result;
rollback;
