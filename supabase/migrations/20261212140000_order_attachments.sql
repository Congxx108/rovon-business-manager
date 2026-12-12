-- Batch 4: Additive order attachments table (payment slips, waybills, packing photos, custom sign-off).
-- Safe on existing production data: adds a new child table only; does not alter orders, customers, or trade_documents.
-- Files are stored inside the existing private `trade-document-files` bucket under `order-attachments/<order_id>/...`.

create table if not exists public.order_attachments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  category text not null default '其他凭证',
  file_name text not null,
  storage_path text not null,
  mime_type text not null,
  file_size integer not null default 0 check (file_size >= 0),
  note text,
  uploaded_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_order_attachments_order_created
  on public.order_attachments (order_id, created_at desc);

alter table public.order_attachments enable row level security;

revoke all on table public.order_attachments from public, anon, authenticated;
grant all on table public.order_attachments to service_role;
