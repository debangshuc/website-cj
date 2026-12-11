-- BE-CAT-03 - verify the hosted product image bucket
-- Run in the NEW Supabase project SQL Editor after `product_images_bucket.sql`.
-- Expected notice: BE-CAT-03 storage checks passed

do $$
declare
  bucket record;
  write_policy_count int;
begin
  select *
    into bucket
    from storage.buckets
   where id = 'product-images';

  if bucket.id is null then
    raise exception 'product-images bucket is missing';
  end if;
  if bucket.public is not true then
    raise exception 'product-images bucket must be public-read';
  end if;
  if bucket.file_size_limit is distinct from 1048576 then
    raise exception 'product-images file_size_limit must be 1048576 bytes';
  end if;
  if bucket.allowed_mime_types is null
     or not (
       bucket.allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']
       and bucket.allowed_mime_types <@ array['image/jpeg', 'image/png', 'image/webp']
     ) then
    raise exception 'product-images allowed_mime_types must be exactly jpeg/png/webp';
  end if;

  select count(*)
    into write_policy_count
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     and (
       coalesce(qual, '') like '%product-images%'
       or coalesce(with_check, '') like '%product-images%'
     );
  if write_policy_count > 0 then
    raise exception 'product-images must have no anon/authenticated write policy';
  end if;

  raise notice 'BE-CAT-03 storage checks passed';
end $$;

-- Evidence for the ledger: bucket settings and every storage.objects policy.
select id, name, public, file_size_limit, allowed_mime_types
  from storage.buckets
 where id = 'product-images';

select policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'storage'
   and tablename = 'objects'
 order by policyname;
