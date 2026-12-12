-- Add multi-currency order payment ledger to support cross-currency deposit + balance settlements.
-- Purely additive: does not alter orders, order_items, or existing revenue calculation logic.

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  payment_date date not null default current_date,
  payment_type text not null default '尾款' check (payment_type in ('定金', '尾款', '全款', '补款')),
  payment_currency text not null default 'RMB',
  foreign_amount numeric(14,2) check (foreign_amount is null or foreign_amount >= 0),
  amount_rmb numeric(12,2) not null check (amount_rmb >= 0),
  rmb_payment_method text,
  remark text,
  created_at timestamptz not null default now()
);

create index order_payments_order_date_idx on public.order_payments (order_id, payment_date asc, created_at asc);
alter table public.order_payments enable row level security;
revoke all on public.order_payments from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.order_payments to service_role;

comment on table public.order_payments is 'Per-order payment installments (supports multi-currency deposit + balance settlement while preserving orders summary fields).';
