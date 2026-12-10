-- BE-CAT-02 - Opening stock requires the movement ledger schema.
-- BE-INV-01 owns the stock-in/adjustment/movement-history endpoints and the ledger
-- behaviour. This migration creates the append-only table plus its checks and indexes
-- so the product-create transaction can write an opening `stock_in` movement.
--
-- `sale_id` intentionally has no foreign key yet: the `sales` table is created by
-- BE-SAL-01. The column is nullable and indexed now so sale/void movements can use it;
-- BE-SAL-01 adds the `references public.sales (id) on delete restrict` constraint in a
-- new migration once `sales` exists (applied migrations are never edited).

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete restrict,
  movement_type public.movement_type not null,
  quantity_delta integer not null,
  balance_after integer not null,
  unit_cost_paise bigint,
  reason public.adjustment_reason,
  note text,
  sale_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  constraint inventory_movements_quantity_delta_check
    check (quantity_delta <> 0),
  constraint inventory_movements_balance_after_check
    check (balance_after >= 0),
  constraint inventory_movements_unit_cost_check
    check (unit_cost_paise is null or unit_cost_paise >= 0),
  constraint inventory_movements_note_length_check
    check (note is null or char_length(note) <= 300),
  constraint inventory_movements_shape_check
    check (
      (movement_type = 'stock_in'
        and quantity_delta > 0
        and unit_cost_paise is not null
        and sale_id is null
        and reason is null)
      or
      (movement_type = 'sale'
        and quantity_delta < 0
        and unit_cost_paise is null
        and sale_id is not null
        and reason is null)
      or
      (movement_type = 'void'
        and quantity_delta > 0
        and unit_cost_paise is null
        and sale_id is not null
        and reason is null)
      or
      (movement_type = 'adjustment'
        and reason is not null
        and unit_cost_paise is null
        and sale_id is null)
    )
);

create index if not exists movements_product_created_idx
  on public.inventory_movements (product_id, created_at desc);
create index if not exists movements_created_idx
  on public.inventory_movements (created_at desc);
create index if not exists movements_sale_idx on public.inventory_movements (sale_id);
create index if not exists movements_type_idx on public.inventory_movements (movement_type);

alter table public.inventory_movements enable row level security;

revoke all on table public.inventory_movements from anon, authenticated;

grant all privileges on table public.inventory_movements to service_role;
