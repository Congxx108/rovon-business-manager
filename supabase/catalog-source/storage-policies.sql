-- Rovon Catalog Supabase Storage setup
-- Run this file in the Supabase SQL Editor after schema.sql.

insert into storage.buckets (id, name, public)
values
  ('product-images', 'product-images', true),
  ('catalog-assets', 'catalog-assets', true)
on conflict (id) do update
set public = excluded.public;

drop policy if exists "Authorized users can upload product images" on storage.objects;
create policy "Authorized users can upload product images"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'product-images'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Authorized users can update product images" on storage.objects;
create policy "Authorized users can update product images"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'product-images'
  and public.is_authorized_catalog_user()
)
with check (
  bucket_id = 'product-images'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Authorized users can delete product images" on storage.objects;
create policy "Authorized users can delete product images"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'product-images'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Public can read product images" on storage.objects;
create policy "Public can read product images"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'product-images');

drop policy if exists "Authorized users can upload catalog assets" on storage.objects;
create policy "Authorized users can upload catalog assets"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'catalog-assets'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Authorized users can update catalog assets" on storage.objects;
create policy "Authorized users can update catalog assets"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'catalog-assets'
  and public.is_authorized_catalog_user()
)
with check (
  bucket_id = 'catalog-assets'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Authorized users can delete catalog assets" on storage.objects;
create policy "Authorized users can delete catalog assets"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'catalog-assets'
  and public.is_authorized_catalog_user()
);

drop policy if exists "Public can read catalog assets" on storage.objects;
create policy "Public can read catalog assets"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'catalog-assets');
