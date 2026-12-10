-- FND-03 - Database foundation
-- Flat category hierarchy. Inactive categories stay attached to products.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name extensions.citext not null,
  description text,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_key unique (name),
  constraint categories_name_length_check check (char_length(name) between 1 and 60),
  constraint categories_description_length_check
    check (description is null or char_length(description) <= 300)
);

create index if not exists categories_active_name_idx
  on public.categories (is_active, name);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
  before update on public.categories
  for each row
  execute function public.set_updated_at();

insert into public.categories (name, description)
values
  ('Apparel', 'Tees, hoodies and wearables'),
  ('Accessories', 'Bags, pins and small goods'),
  ('Stationery', 'Notebooks, pens and paper'),
  ('Home', 'Mugs, decor and homeware'),
  ('Electronics', 'Small devices and cables'),
  ('Uncategorized', 'Explicit fallback for products that do not fit yet')
on conflict (name) do nothing;
