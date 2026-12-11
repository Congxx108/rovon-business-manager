-- Large template originals are uploaded directly to a private, size-limited bucket.
-- No anonymous or authenticated Storage policies are granted for this bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'catalog-template-staging', 'catalog-template-staging', false,
  20971520, array['image/jpeg', 'image/png', 'image/webp']
);
