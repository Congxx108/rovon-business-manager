-- Rovon Catalog cloud database schema
-- Run this file in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  role text not null default 'assistant'
    check (role in ('owner', 'admin', 'assistant')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  catalog_key text not null default 'handbag',
  category text not null default 'Handbags',
  title text not null default '',
  image_path text not null,
  image_url text not null,
  price_rmb numeric(10, 2) not null check (price_rmb >= 0),
  manual_order integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.catalog_settings (
  id text primary key default 'default',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.catalog_settings (id, settings)
values ('default', '{}'::jsonb)
on conflict (id) do nothing;

create index if not exists profiles_email_idx
  on public.profiles (email);

create index if not exists profiles_active_role_idx
  on public.profiles (active, role);

create index if not exists products_active_sort_idx
  on public.products (deleted_at, manual_order, price_rmb desc, product_code);

create index if not exists products_catalog_active_sort_idx
  on public.products (catalog_key, deleted_at, manual_order, price_rmb desc, product_code);

create index if not exists products_product_code_idx
  on public.products (product_code);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists products_touch_updated_at on public.products;
create trigger products_touch_updated_at
before update on public.products
for each row execute function public.touch_updated_at();

drop trigger if exists catalog_settings_touch_updated_at on public.catalog_settings;
create trigger catalog_settings_touch_updated_at
before update on public.catalog_settings
for each row execute function public.touch_updated_at();

create or replace function public.is_authorized_catalog_user()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and active = true
  );
$$;

create or replace function public.is_catalog_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and active = true
      and role in ('owner', 'admin')
  );
$$;

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.catalog_settings enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "Admins can read profiles" on public.profiles;
create policy "Admins can read profiles"
on public.profiles
for select
to authenticated
using (public.is_catalog_admin());

drop policy if exists "Admins can manage profiles" on public.profiles;
create policy "Admins can manage profiles"
on public.profiles
for all
to authenticated
using (public.is_catalog_admin())
with check (public.is_catalog_admin());

drop policy if exists "Authorized users can read products" on public.products;
create policy "Authorized users can read products"
on public.products
for select
to authenticated
using (public.is_authorized_catalog_user());

drop policy if exists "Authorized users can insert products" on public.products;
create policy "Authorized users can insert products"
on public.products
for insert
to authenticated
with check (public.is_authorized_catalog_user());

drop policy if exists "Authorized users can update products" on public.products;
create policy "Authorized users can update products"
on public.products
for update
to authenticated
using (public.is_authorized_catalog_user())
with check (public.is_authorized_catalog_user());

drop policy if exists "Authorized users can delete products" on public.products;
create policy "Authorized users can delete products"
on public.products
for delete
to authenticated
using (public.is_authorized_catalog_user());

drop policy if exists "Authorized users can read catalog settings" on public.catalog_settings;
create policy "Authorized users can read catalog settings"
on public.catalog_settings
for select
to authenticated
using (public.is_authorized_catalog_user());

drop policy if exists "Authorized users can update catalog settings" on public.catalog_settings;
create policy "Authorized users can update catalog settings"
on public.catalog_settings
for all
to authenticated
using (public.is_authorized_catalog_user())
with check (public.is_authorized_catalog_user());

-- Factory catalog (2026-10-02)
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
