-- BE-INV-01 - TEST-ONLY stock movement shape and reconciliation smoke check.
-- Run after setup + all migrations + seed on the disposable local PostgreSQL 18 cluster:
--   psql -p 55432 -U postgres -d retro_chibi -v ON_ERROR_STOP=1 \
--        -f supabase/tests/be_inv_01_checks.sql
--
-- The whole check runs in a transaction and rolls back, so it leaves no rows behind.
-- Local PostgreSQL is a smoke check only; the hosted Supabase project is the source of
-- truth. BE-INV-01 adds no migration; the ledger table comes from BE-CAT-02.

begin;

select '== Stock movement shapes ==' as section;

do $$
declare
  v_category uuid;
  v_product uuid;
  v_movement uuid;
begin
  select id into v_category from public.categories where name = 'Uncategorized';

  insert into public.products (
    name, sku, category_id, purchase_price_paise, selling_price_paise,
    stock_quantity, low_stock_threshold
  )
  values ('BE-INV-01 Smoke', 'INVSMOKE-0001', v_category, 1000, 2000, 10, 5)
  returning id into v_product;

  -- Stock-in carries a unit cost and updates the captured balance.
  insert into public.inventory_movements (
    product_id, movement_type, quantity_delta, balance_after, unit_cost_paise,
    note, created_by_name, created_at
  )
  values (v_product, 'stock_in', 5, 15, 1200, 'Invoice', 'Smoke Test', now() - interval '1 second')
  returning id into v_movement;

  update public.products set stock_quantity = 15 where id = v_product;

  -- Adjustment carries a reason, never a cost or sale id.
  insert into public.inventory_movements (
    product_id, movement_type, quantity_delta, balance_after, reason, note,
    created_by_name, created_at
  )
  values (v_product, 'adjustment', -2, 13, 'damage', 'Torn handle', 'Smoke Test', now());

  update public.products set stock_quantity = 13 where id = v_product;

  if to_regclass('public.movements_product_created_idx') is null then
    raise exception 'movements_product_created_idx is missing';
  end if;

  if not exists (
    select 1
    from public.inventory_movements m
    where m.id = v_movement
      and m.movement_type = 'stock_in'
      and m.unit_cost_paise = 1200
      and m.reason is null
      and m.sale_id is null
  ) then
    raise exception 'stock-in movement shape is wrong';
  end if;

  if not exists (
    select 1
    from public.inventory_movements m
    where m.product_id = v_product
      and m.movement_type = 'adjustment'
      and m.quantity_delta = -2
      and m.balance_after = 13
      and m.reason = 'damage'
      and m.unit_cost_paise is null
  ) then
    raise exception 'adjustment movement shape is wrong';
  end if;

  -- A stock-in without a cost is rejected by the shape check.
  begin
    insert into public.inventory_movements (
      product_id, movement_type, quantity_delta, balance_after, created_by_name
    )
    values (v_product, 'stock_in', 1, 14, 'Smoke Test');
    raise exception 'stock-in without a unit cost was accepted';
  exception
    when check_violation then null;
  end;

  -- An adjustment without a reason is rejected.
  begin
    insert into public.inventory_movements (
      product_id, movement_type, quantity_delta, balance_after, created_by_name
    )
    values (v_product, 'adjustment', -1, 12, 'Smoke Test');
    raise exception 'adjustment without a reason was accepted';
  exception
    when check_violation then null;
  end;

  -- Zero-delta movements are rejected.
  begin
    insert into public.inventory_movements (
      product_id, movement_type, quantity_delta, balance_after, reason,
      created_by_name
    )
    values (v_product, 'adjustment', 0, 13, 'other', 'Smoke Test');
    raise exception 'zero-delta movement was accepted';
  exception
    when check_violation then null;
  end;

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
    raise exception 'reconciliation failed';
  end if;

  delete from public.inventory_movements where product_id = v_product;
  delete from public.products where id = v_product;
end
$$;

select 'BE-INV-01 checks passed' as result;
rollback;
