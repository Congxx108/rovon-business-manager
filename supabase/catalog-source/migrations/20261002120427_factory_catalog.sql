-- Additive only: no UPDATE/DELETE of legacy products or images.
create table if not exists public.factory_products (
  id uuid primary key default gen_random_uuid(),
  sku text,
  category text not null check (category in ('travel','shoulder','chest_waist')),
  material text not null check (material in ('pu','coated_oxford','oxford','nylon')),
  listed boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint factory_sku_format check (sku is null or (sku = upper(btrim(sku)) and sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,31}$')),
  constraint factory_variants check (jsonb_typeof(data->'variants') = 'array' and jsonb_array_length(data->'variants') between 1 and 2)
);
create unique index if not exists factory_products_sku_unique on public.factory_products (upper(sku)) where sku is not null;
create index if not exists factory_products_catalog_idx on public.factory_products (category,listed,material);
alter table public.factory_products enable row level security;
-- New factory API is server-only and checks active internal profiles before using service_role.
-- No public or direct browser table API access is added.
revoke all on public.factory_products from anon, authenticated;
grant all on public.factory_products to service_role;
comment on table public.factory_products is 'Factory styles; legacy products remain in products. data contains images, variants, colors and optional feature. listed is reversible catalog status.';
