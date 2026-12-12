insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-attachment-staging', 'order-attachment-staging', false, 8388608,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
