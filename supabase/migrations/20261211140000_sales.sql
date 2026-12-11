-- BE-SAL-01 - Create sale backend
-- Sales are created only through the transactional sale service. Each row keeps
-- snapshots of the payment method, the actor and (in `sale_items`) the product name,
-- SKU, unit price and unit cost, so later renames or repricing never rewrite history.
--
-- `sale_code` numbers come from `sale_code_seq` in the format `RC-000123`. Sequence
-- values are non-transactional, so a rolled-back sale leaves a harmless gap.
--
-- `inventory_movements.sale_id` was created by BE-CAT-02 without a foreign key because
-- `sales` did not exist yet. This migration adds the FK; the earlier migration is not
-- edited.

create sequence if not exists public.sale_code_seq start 1 increment 1;

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_code text not null,
  client_reference uuid not null,
  sold_at timestamptz not null,
  status public.sale_status not null default 'completed',
  payment_method_id uuid not null references public.payment_methods (id) on delete restrict,
  payment_method_name extensions.citext not null,
  customer_name text,
  customer_phone text,
  note text,
  subtotal_paise bigint not null,
  total_paise bigint not null,
  total_cost_paise bigint not null,
  gross_profit_paise bigint not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles (id) on delete set null,
  voided_by_name text,
  void_reason text,
  constraint sales_sale_code_key unique (sale_code),
  constraint sales_client_reference_key unique (client_reference),
  constraint sales_sale_code_format_check
    check (sale_code ~ '^RC-[0-9]{6,}$'),
  constraint sales_payment_method_name_length_check
    check (char_length(payment_method_name) between 1 and 40),
  constraint sales_created_by_name_length_check
    check (char_length(created_by_name) between 1 and 120),
  constraint sales_customer_name_length_check
    check (customer_name is null or char_length(customer_name) between 1 and 120),
  constraint sales_customer_phone_length_check
    check (customer_phone is null or char_length(customer_phone) between 1 and 20),
  constraint sales_note_length_check
    check (note is null or char_length(note) <= 500),
  constraint sales_subtotal_check
    check (subtotal_paise >= 0),
  -- v1 has no tax, discount or shipping, so the total equals the subtotal.
  constraint sales_total_check
    check (total_paise >= 0 and total_paise = subtotal_paise),
  constraint sales_total_cost_check
    check (total_cost_paise >= 0),
  constraint sales_gross_profit_check
    check (gross_profit_paise = total_paise - total_cost_paise),
  -- `voided_by` may become null when a profile is deleted (`on delete set null`), so
  -- the check only pairs the status with the timestamp and reason.
  constraint sales_void_shape_check
    check (
      (status = 'completed' and voided_at is null and void_reason is null)
      or
      (status = 'void' and voided_at is not null and void_reason is not null)
    ),
  constraint sales_void_reason_length_check
    check (void_reason is null or char_length(void_reason) between 3 and 300)
);

create index if not exists sales_sold_at_idx on public.sales (sold_at desc);
create index if not exists sales_status_sold_at_idx on public.sales (status, sold_at desc);
create index if not exists sales_payment_idx on public.sales (payment_method_id);
create index if not exists sales_created_by_idx on public.sales (created_by);
create index if not exists sales_customer_phone_idx on public.sales (customer_phone);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  product_name text not null,
  sku extensions.citext not null,
  quantity integer not null,
  unit_price_paise bigint not null,
  unit_cost_paise bigint not null,
  line_total_paise bigint not null,
  line_cost_paise bigint not null,
  line_profit_paise bigint not null,
  constraint sale_items_sale_product_key unique (sale_id, product_id),
  constraint sale_items_product_name_length_check
    check (char_length(product_name) between 1 and 120),
  constraint sale_items_sku_length_check
    check (char_length(sku) between 2 and 40),
  constraint sale_items_quantity_check
    check (quantity between 1 and 100000),
  constraint sale_items_unit_price_check
    check (unit_price_paise between 0 and 100000000),
  constraint sale_items_unit_cost_check
    check (unit_cost_paise between 0 and 100000000),
  constraint sale_items_line_total_check
    check (line_total_paise = unit_price_paise * quantity),
  constraint sale_items_line_cost_check
    check (line_cost_paise = unit_cost_paise * quantity),
  constraint sale_items_line_profit_check
    check (line_profit_paise = line_total_paise - line_cost_paise)
);

create index if not exists sale_items_sale_idx on public.sale_items (sale_id);
create index if not exists sale_items_product_idx on public.sale_items (product_id);

-- The ledger can now point at the sale it belongs to. `restrict` keeps a sale from
-- being hard-deleted while movements reference it (sales are voided, never deleted).
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.inventory_movements'::regclass
      and conname = 'inventory_movements_sale_id_fkey'
  ) then
    alter table public.inventory_movements
      add constraint inventory_movements_sale_id_fkey
      foreign key (sale_id) references public.sales (id) on delete restrict;
  end if;
end
$$;

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

-- No Data API policies in v1. The Render API authorises every request itself and
-- connects with a server-only role; the browser never reads tables directly.
revoke all on table public.sales from anon, authenticated;
revoke all on table public.sale_items from anon, authenticated;
revoke all on sequence public.sale_code_seq from anon, authenticated;

grant all privileges on table public.sales to service_role;
grant all privileges on table public.sale_items to service_role;
grant usage, select on sequence public.sale_code_seq to service_role;
