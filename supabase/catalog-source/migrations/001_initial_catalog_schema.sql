create table if not exists public.products (
  product_code text primary key,
  category text not null default 'Handbags',
  title text not null default '',
  image_path text not null,
  image_url text not null,
  price_rmb numeric(10, 2) not null,
  manual_order integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists products_active_sort_idx
  on public.products (deleted_at, manual_order, price_rmb desc, product_code);

create table if not exists public.catalog_settings (
  id text primary key default 'default',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.catalog_settings (id, settings)
values ('default', '{}'::jsonb)
on conflict (id) do nothing;

-- Storage buckets for cloud mode.
-- Product and template images are read directly by the browser/PDF preview,
-- so these buckets are public-read. Writes are performed server-side with
-- SUPABASE_SERVICE_ROLE_KEY and are not exposed to the browser.
insert into storage.buckets (id, name, public)
values
  ('product-images', 'product-images', true),
  ('catalog-templates', 'catalog-templates', true)
on conflict (id) do update
set public = excluded.public;
