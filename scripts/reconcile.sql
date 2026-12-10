-- BE-INV-01 - Stock ledger reconciliation (AC-19).
--
-- Read-only. Run in the Supabase SQL Editor (source of truth) or against the
-- disposable local PostgreSQL 18 cluster. It must return zero rows:
-- every product's stored `stock_quantity` equals the `balance_after` of its
-- latest inventory movement (products with no movements must have stock 0).
--
--   psql --host 127.0.0.1 --port 55432 --username postgres --dbname retro_chibi \
--        --set ON_ERROR_STOP=1 --file scripts/reconcile.sql
--
-- Any returned row is a ledger defect. Do not repair by editing movements;
-- investigate the transaction that produced the mismatch.

with latest_movement as (
  select distinct on (product_id)
    product_id,
    balance_after,
    created_at
  from public.inventory_movements
  order by product_id, created_at desc, id desc
)
select
  p.id as product_id,
  p.sku::text as sku,
  p.name as product_name,
  p.stock_quantity,
  coalesce(m.balance_after, 0) as latest_balance_after,
  p.stock_quantity - coalesce(m.balance_after, 0) as difference
from public.products p
left join latest_movement m on m.product_id = p.id
where p.stock_quantity <> coalesce(m.balance_after, 0)
order by p.sku;
