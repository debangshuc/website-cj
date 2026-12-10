-- FND-03 - Database foundation
-- Payment methods are never hard-deleted; deactivation is a soft delete.

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name extensions.citext not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_name_key unique (name),
  constraint payment_methods_name_length_check check (char_length(name) between 1 and 40)
);

create index if not exists payment_methods_active_sort_idx
  on public.payment_methods (is_active, sort_order, name);

drop trigger if exists payment_methods_set_updated_at on public.payment_methods;
create trigger payment_methods_set_updated_at
  before update on public.payment_methods
  for each row
  execute function public.set_updated_at();

insert into public.payment_methods (name, sort_order)
values
  ('Cash', 10),
  ('UPI', 20),
  ('Card', 30),
  ('Bank Transfer', 40),
  ('Other', 50)
on conflict (name) do nothing;
