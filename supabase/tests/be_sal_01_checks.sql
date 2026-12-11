-- BE-SAL-01 - TEST-ONLY sales shape, snapshot and FK smoke check.
-- Run after setup + all migrations + seed on the disposable local PostgreSQL 18 cluster:
--   psql -p 55432 -U postgres -d retro_chibi -v ON_ERROR_STOP=1 \
--        -f supabase/tests/be_sal_01_checks.sql
-- or paste the file into the new Supabase project's SQL Editor.
--
-- The whole check runs in a transaction and rolls back, so it leaves no rows behind.
-- Local PostgreSQL is a smoke check only; the hosted Supabase project is the source of
-- truth.

begin;

select '== Sales tables, constraints and ledger FK ==' as section;

do $$
declare
  v_category uuid;
  v_payment uuid;
  v_product uuid;
  v_product2 uuid;
  v_sale uuid;
  v_code text;
begin
  select id into v_category from public.categories where name = 'Uncategorized';
  select id into v_payment from public.payment_methods where name = 'UPI';

  if v_payment is null then
    raise exception 'UPI payment method is missing';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.inventory_movements'::regclass
      and conname = 'inventory_movements_sale_id_fkey'
      and contype = 'f'
  ) then
    raise exception 'inventory_movements_sale_id_fkey is missing';
  end if;

  if to_regclass('public.sales_client_reference_key') is null then
    raise exception 'sales_client_reference_key is missing';
  end if;

  if to_regclass('public.sale_items_sale_idx') is null then
    raise exception 'sale_items_sale_idx is missing';
  end if;

  insert into public.products (
    name, sku, category_id, purchase_price_paise, selling_price_paise,
    stock_quantity, low_stock_threshold
  )
  values ('BE-SAL-01 Smoke', 'SALSMOKE-0001', v_category, 18000, 39900, 5, 5)
  returning id into v_product;

  insert into public.products (
    name, sku, category_id, purchase_price_paise, selling_price_paise,
    stock_quantity, low_stock_threshold
  )
  values ('BE-SAL-01 Smoke Two', 'SALSMOKE-0002', v_category, 1000, 2000, 1, 5)
  returning id into v_product2;

  select 'RC-' || lpad(nextval('public.sale_code_seq')::text, 6, '0') into v_code;
  if v_code !~ '^RC-[0-9]{6,}$' then
    raise exception 'sale code format is wrong: %', v_code;
  end if;

  insert into public.sales (
    sale_code, client_reference, sold_at, payment_method_id, payment_method_name,
    customer_name, customer_phone, note,
    subtotal_paise, total_paise, total_cost_paise, gross_profit_paise,
    created_by_name
  )
  values (
    v_code, gen_random_uuid(), now() - interval '1 minute', v_payment, 'UPI',
    'A. Sharma', '98765 43210', 'Gift wrap',
    79800, 79800, 36000, 43800,
    'Smoke Test'
  )
  returning id into v_sale;

  insert into public.sale_items (
    sale_id, product_id, product_name, sku, quantity,
    unit_price_paise, unit_cost_paise,
    line_total_paise, line_cost_paise, line_profit_paise
  )
  values (
    v_sale, v_product, 'BE-SAL-01 Smoke', 'SALSMOKE-0001', 2,
    39900, 18000,
    79800, 36000, 43800
  );

  insert into public.inventory_movements (
    product_id, movement_type, quantity_delta, balance_after, sale_id, created_by_name
  )
  values (v_product, 'sale', -2, 3, v_sale, 'Smoke Test');

  update public.products set stock_quantity = 3 where id = v_product;

  if not exists (
    select 1
    from public.sale_items i
    where i.sale_id = v_sale
      and i.product_id = v_product
      and i.product_name = 'BE-SAL-01 Smoke'
      and i.sku::text = 'SALSMOKE-0001'
      and i.line_total_paise = 79800
      and i.line_cost_paise = 36000
      and i.line_profit_paise = 43800
  ) then
    raise exception 'sale item snapshot is wrong';
  end if;

  if not exists (
    select 1
    from public.inventory_movements m
    where m.sale_id = v_sale
      and m.movement_type = 'sale'
      and m.quantity_delta = -2
      and m.balance_after = 3
      and m.unit_cost_paise is null
      and m.reason is null
  ) then
    raise exception 'sale movement shape is wrong';
  end if;

  -- A line whose total does not equal price * quantity is rejected.
  begin
    insert into public.sale_items (
      sale_id, product_id, product_name, sku, quantity,
      unit_price_paise, unit_cost_paise,
      line_total_paise, line_cost_paise, line_profit_paise
    )
    values (
      v_sale, v_product2, 'BE-SAL-01 Smoke Two', 'SALSMOKE-0002', 1,
      2000, 1000,
      2001, 1000, 1001
    );
    raise exception 'line total mismatch was accepted';
  exception
    when check_violation then null;
  end;

  -- The same product cannot appear twice in one sale.
  begin
    insert into public.sale_items (
      sale_id, product_id, product_name, sku, quantity,
      unit_price_paise, unit_cost_paise,
      line_total_paise, line_cost_paise, line_profit_paise
    )
    values (
      v_sale, v_product, 'BE-SAL-01 Smoke', 'SALSMOKE-0001', 1,
      39900, 18000,
      39900, 18000, 21900
    );
    raise exception 'duplicate product line was accepted';
  exception
    when unique_violation then null;
  end;

  -- Gross profit must equal total - cost.
  begin
    insert into public.sales (
      sale_code, client_reference, sold_at, payment_method_id, payment_method_name,
      subtotal_paise, total_paise, total_cost_paise, gross_profit_paise, created_by_name
    )
    values (
      'RC-999998', gen_random_uuid(), now(), v_payment, 'UPI',
      100, 100, 40, 61, 'Smoke Test'
    );
    raise exception 'gross profit mismatch was accepted';
  exception
    when check_violation then null;
  end;

  -- Sale codes keep the RC-000000 shape.
  begin
    insert into public.sales (
      sale_code, client_reference, sold_at, payment_method_id, payment_method_name,
      subtotal_paise, total_paise, total_cost_paise, gross_profit_paise, created_by_name
    )
    values (
      'BAD-1', gen_random_uuid(), now(), v_payment, 'UPI',
      100, 100, 40, 60, 'Smoke Test'
    );
    raise exception 'malformed sale code was accepted';
  exception
    when check_violation then null;
  end;

  -- A void sale must carry a void timestamp and reason.
  begin
    insert into public.sales (
      sale_code, client_reference, sold_at, status, payment_method_id,
      payment_method_name, subtotal_paise, total_paise, total_cost_paise,
      gross_profit_paise, created_by_name
    )
    values (
      'RC-999997', gen_random_uuid(), now(), 'void', v_payment,
      'UPI', 100, 100, 40, 60, 'Smoke Test'
    );
    raise exception 'void sale without timestamp/reason was accepted';
  exception
    when check_violation then null;
  end;

  -- Movements cannot point at a sale that does not exist.
  begin
    insert into public.inventory_movements (
      product_id, movement_type, quantity_delta, balance_after, sale_id, created_by_name
    )
    values (v_product, 'sale', -1, 2, gen_random_uuid(), 'Smoke Test');
    raise exception 'movement with an unknown sale id was accepted';
  exception
    when foreign_key_violation then null;
  end;

  -- The ledger keeps a sale from being hard-deleted.
  begin
    delete from public.sales where id = v_sale;
    raise exception 'sale with movements was deleted';
  exception
    when foreign_key_violation or restrict_violation then null;
  end;

  -- Reconciliation stays green for the affected product.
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
end
$$;

select 'BE-SAL-01 checks passed' as result;
rollback;
