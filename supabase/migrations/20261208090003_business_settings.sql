-- FND-03 - Database foundation
-- Singleton business settings row. The API updates it; it is never deleted.

create table if not exists public.business_settings (
  id smallint primary key default 1,
  business_name text not null default 'Retro Chibi',
  address text,
  phone text,
  email extensions.citext,
  logo_path text,
  currency char(3) not null default 'INR',
  timezone text not null default 'Asia/Kolkata',
  default_low_stock_threshold integer not null default 5,
  receipt_footer text,
  alerts_enabled boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint business_settings_singleton_check check (id = 1),
  constraint business_settings_address_length_check check (address is null or char_length(address) <= 300),
  constraint business_settings_phone_length_check check (phone is null or char_length(phone) <= 30),
  constraint business_settings_currency_check check (currency = 'INR'),
  constraint business_settings_timezone_check check (timezone = 'Asia/Kolkata'),
  constraint business_settings_low_stock_threshold_check
    check (default_low_stock_threshold between 0 and 100000),
  constraint business_settings_receipt_footer_length_check
    check (receipt_footer is null or char_length(receipt_footer) <= 300)
);

drop trigger if exists business_settings_set_updated_at on public.business_settings;
create trigger business_settings_set_updated_at
  before update on public.business_settings
  for each row
  execute function public.set_updated_at();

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
