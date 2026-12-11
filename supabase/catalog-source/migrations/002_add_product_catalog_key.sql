alter table public.products
add column if not exists catalog_key text;

update public.products
set catalog_key = 'handbag'
where catalog_key is null or btrim(catalog_key) = '';

alter table public.products
alter column catalog_key set default 'handbag';

alter table public.products
alter column catalog_key set not null;

create index if not exists products_catalog_active_sort_idx
on public.products (catalog_key, deleted_at, manual_order, price_rmb desc, product_code);
