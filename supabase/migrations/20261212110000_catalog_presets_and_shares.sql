-- Add persistent catalog presets, customer anti-leak share links, and lightweight view analytics.
-- Purely additive: does not alter or lock any existing business or catalog table.

create table public.catalog_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  source text not null default 'filters' check (source in ('filters', 'selected')),
  filters jsonb not null default '{}'::jsonb,
  product_ids text[] not null default '{}'::text[],
  currencies jsonb not null default '{}'::jsonb,
  export_mode text not null default 'separate' check (export_mode in ('separate', 'combined')),
  template_category text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index catalog_presets_updated_idx on public.catalog_presets (updated_at desc, id desc);
alter table public.catalog_presets enable row level security;
revoke all on public.catalog_presets from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.catalog_presets to service_role;
create trigger catalog_presets_touch_updated_at before update on public.catalog_presets
for each row execute function public.catalog_touch_updated_at();

comment on table public.catalog_presets is 'Saved factory catalog filter combinations and persistent custom selection lists.';

create table public.catalog_share_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (char_length(token) between 32 and 128),
  short_code text not null check (short_code ~ '^[A-Z0-9]{6,12}$'),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  customer_label text not null check (char_length(btrim(customer_label)) between 1 and 80),
  customer_contact text not null default '' check (char_length(customer_contact) <= 80),
  note text not null default '' check (char_length(note) <= 300),
  preset_id uuid references public.catalog_presets(id) on delete set null,
  source text not null default 'filters' check (source in ('filters', 'selected')),
  filters jsonb not null default '{}'::jsonb,
  product_ids text[] not null default '{}'::text[],
  currencies jsonb not null default '{}'::jsonb,
  show_secondary_currency boolean not null default true,
  allow_pdf_download boolean not null default false,
  watermark_enabled boolean not null default true,
  watermark_text text not null default '' check (char_length(watermark_text) <= 80),
  password_hash text not null default '' check (char_length(password_hash) <= 255),
  expires_at timestamptz,
  max_views integer not null default 0 check (max_views >= 0),
  view_count integer not null default 0 check (view_count >= 0),
  last_viewed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index catalog_share_links_created_idx on public.catalog_share_links (created_at desc, id desc);
create index catalog_share_links_active_idx on public.catalog_share_links (revoked_at, expires_at);
alter table public.catalog_share_links enable row level security;
revoke all on public.catalog_share_links from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.catalog_share_links to service_role;
create trigger catalog_share_links_touch_updated_at before update on public.catalog_share_links
for each row execute function public.catalog_touch_updated_at();

comment on table public.catalog_share_links is 'Customer-facing anti-leak catalog share links with optional password, expiry, view limits, watermark, and revocation.';

create table public.catalog_share_views (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.catalog_share_links(id) on delete cascade,
  event_type text not null check (event_type in ('view', 'product_click', 'whatsapp_inquiry', 'pdf_download')),
  product_id text,
  product_sku text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index catalog_share_views_share_created_idx on public.catalog_share_views (share_id, created_at desc);
alter table public.catalog_share_views enable row level security;
revoke all on public.catalog_share_views from public, anon, authenticated, service_role;
grant select, insert, delete on public.catalog_share_views to service_role;

comment on table public.catalog_share_views is 'Lightweight customer viewing, product interest, PDF download, and WhatsApp inquiry events for shared catalogs.';
