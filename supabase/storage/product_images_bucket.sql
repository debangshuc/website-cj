-- BE-CAT-03 - product image storage bucket (hosted Supabase only)
--
-- Run this script in the SQL Editor of the NEW Supabase project, then run
-- `verify_product_images_bucket.sql`. It is intentionally NOT in
-- `supabase/migrations`: the disposable local PostgreSQL cluster does not have the
-- `storage` schema, so including it would break `scripts/dev-db.ps1 reset`.
--
-- Settings (12-deployment.md §5.4):
--   bucket            product-images
--   public read       on
--   file size limit   1 MB after server processing
--   allowed MIME      image/jpeg, image/png, image/webp
--   object paths      products/{product_id}/{uuid}.webp, branding/{uuid}.webp
--   writes            backend service role only (no anon/authenticated write policy)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public URL reads. Supabase serves public buckets without a token, and this
-- policy also lets the authenticated Storage API read objects.
drop policy if exists "product_images_public_read" on storage.objects;
create policy "product_images_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'product-images');

-- Defence in depth: remove any stale write policy so uploads and deletes can only
-- happen through FastAPI with the service-role key (which bypasses RLS).
drop policy if exists "product_images_authenticated_write" on storage.objects;
drop policy if exists "product_images_anon_write" on storage.objects;
drop policy if exists "product_images_public_write" on storage.objects;
