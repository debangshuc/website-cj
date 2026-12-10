-- FND-03 - Reference seed (local resets and fresh projects).
-- Reference data only: business settings, payment methods and categories.
-- No demo users, products, sales, movements or images belong here.
-- The same rows are inserted idempotently by the reference migrations; this file is a
-- safety net for `supabase db reset` and can be re-run without duplicating rows.

begin;

insert into public.business_settings (
  id,
  business_name,
  currency,
  timezone,
  default_low_stock_threshold,
  receipt_footer,
  alerts_enabled
)
values (
  1,
  'Retro Chibi',
  'INR',
  'Asia/Kolkata',
  5,
  'Thank you for shopping with Retro Chibi.',
  true
)
on conflict (id) do nothing;

insert into public.payment_methods (name, sort_order)
values
  ('Cash', 10),
  ('UPI', 20),
  ('Card', 30),
  ('Bank Transfer', 40),
  ('Other', 50)
on conflict (name) do nothing;

insert into public.categories (name, description)
values
  ('Apparel', 'Tees, hoodies and wearables'),
  ('Accessories', 'Bags, pins and small goods'),
  ('Stationery', 'Notebooks, pens and paper'),
  ('Home', 'Mugs, decor and homeware'),
  ('Electronics', 'Small devices and cables'),
  ('Uncategorized', 'Explicit fallback for products that do not fit yet')
on conflict (name) do nothing;

commit;
