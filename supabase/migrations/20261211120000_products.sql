-- BE-CAT-02 - Products backend
-- Simple catalogue products with a manual or auto-generated SKU. `stock_quantity` is a
-- maintained balance: only stock-in, sale, void and adjustment change it, and each of
-- those also writes an `inventory_movements` row (see the next migration).
--
-- SKU uniqueness is enforced by a unique index over `extensions.citext`, so it is
-- case-insensitive and applies to archived products too.
--
-- The trigram operator classes are schema-qualified so the migration does not depend on
-- the caller's search_path (Supabase adds `extensions` to the application search_path,
-- but bare PostgreSQL and the disposable local cluster do not).

create sequence if not exists public.sku_seq start 1 increment 1;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku extensions.citext not null,
  description text,
  category_id uuid not null references public.categories (id) on delete restrict,
  purchase_price_paise bigint not null,
  selling_price_paise bigint not null,
  stock_quantity integer not null default 0,
  low_stock_threshold integer not null default 5,
  image_path text,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_name_length_check
    check (char_length(name) between 2 and 120),
  constraint products_sku_length_check
    check (char_length(sku) between 2 and 40),
  constraint products_sku_format_check
    check (sku::text ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'),
  constraint products_description_length_check
    check (description is null or char_length(description) <= 1000),
  constraint products_purchase_price_check
    check (purchase_price_paise between 0 and 100000000),
  constraint products_selling_price_check
    check (selling_price_paise between 0 and 100000000),
  constraint products_stock_quantity_check
    check (stock_quantity >= 0),
  constraint products_low_stock_threshold_check
    check (low_stock_threshold between 0 and 100000)
);

create unique index if not exists products_sku_key on public.products (sku);
create index if not exists products_category_idx on public.products (category_id);
create index if not exists products_active_name_idx on public.products (is_active, name);
create index if not exists products_active_stock_idx
  on public.products (is_active, stock_quantity);
create index if not exists products_name_trgm_idx
  on public.products using gin (name extensions.gin_trgm_ops);
create index if not exists products_sku_trgm_idx
  on public.products using gin (sku extensions.gin_trgm_ops);

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

alter table public.products enable row level security;

-- No Data API policies in v1. The Render API authorises every request itself and
-- connects with a server-only role; the browser never reads tables directly.
revoke all on table public.products from anon, authenticated;
revoke all on sequence public.sku_seq from anon, authenticated;

grant all privileges on table public.products to service_role;
grant usage, select on sequence public.sku_seq to service_role;
