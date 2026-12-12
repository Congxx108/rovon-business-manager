-- Batch 3: Prospect customers (pre-first-order), append-only follow-up timeline, and optional customer default trade params.
-- Purely additive & backward compatible: existing customers with total_orders >= 1 keep identical derived fields and stats.

alter table public.customers
  add column if not exists default_buyer_name text,
  add column if not exists default_buyer_address text,
  add column if not exists default_currency text,
  add column if not exists default_incoterm text,
  add column if not exists default_payment_terms text;

create or replace function public.set_customer_derived_fields()
returns trigger
language plpgsql
as $$
begin
  new.repurchase_status = case
    when coalesce(new.total_orders, 0) = 0 then '意向未成单'
    when coalesce(new.total_orders, 0) >= 2 then '已复购'
    else '首单客户'
  end;

  new.customer_value_level = case
    when coalesce(new.total_sales_rmb, 0) >= 100000 then 'S级'
    when coalesce(new.total_sales_rmb, 0) >= 50000 then 'A级'
    when coalesce(new.total_sales_rmb, 0) >= 10000 then 'B级'
    when coalesce(new.total_sales_rmb, 0) > 0 then 'C级'
    else '未统计'
  end;

  new.repurchase_potential = case
    when coalesce(new.total_sales_rmb, 0) >= 10000 then '高潜力'
    when coalesce(new.total_orders, 0) >= 2 or coalesce(new.total_sales_rmb, 0) >= 5000 then '中潜力'
    when coalesce(new.total_sales_rmb, 0) > 0 then '普通潜力'
    else '未判断'
  end;

  new.days_since_last_order = case
    when new.last_order_date is null then null
    else greatest(0, current_date - new.last_order_date)
  end;

  new.follow_priority = case
    when coalesce(new.total_orders, 0) = 0 and new.last_order_date is null then '意向跟进'
    when new.last_order_date is null then '未统计'
    when new.days_since_last_order < 60 then '近期已下单'
    when coalesce(new.total_sales_rmb, 0) >= 10000 and new.days_since_last_order between 60 and 119 then '可跟进'
    when coalesce(new.total_sales_rmb, 0) >= 10000 and new.days_since_last_order >= 120 then '优先跟进'
    when coalesce(new.total_orders, 0) >= 2 and new.days_since_last_order between 60 and 119 then '正常维护'
    when coalesce(new.total_orders, 0) >= 2 and new.days_since_last_order >= 120 then '可跟进'
    when new.days_since_last_order between 60 and 119 then '正常维护'
    when new.days_since_last_order >= 120 then '普通维护'
    else '未统计'
  end;

  new.follow_suggestion = case
    when new.follow_priority = '意向跟进' then '首单前跟进：发手册/报价/促成首单'
    when new.follow_priority = '优先跟进' then '重点联系：询问补货/新品需求'
    when new.follow_priority = '可跟进' then '轻触达：发新品/热卖款'
    when new.follow_priority = '近期已下单' then '60天内不催促，正常维护'
    when new.follow_priority = '正常维护' then '正常维护：节奏不要太频繁'
    when new.follow_priority = '普通维护' then '普通维护'
    else null
  end;

  return new;
end;
$$;

create table public.customer_followups (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  follow_date date not null default current_date,
  channel text not null default 'WhatsApp' check (channel in ('WhatsApp', '微信', '电话', '邮件', '其他')),
  action_type text not null default '常规跟进' check (action_type in ('发产品手册', '报价/PI', '寄样/确认', '催定金/尾款', '推新款/返单', '常规跟进', '其他')),
  result text not null default '',
  summary text not null check (char_length(btrim(summary)) between 1 and 1000),
  next_follow_date date,
  created_at timestamptz not null default now()
);

create index customer_followups_customer_date_idx on public.customer_followups (customer_id, follow_date desc, created_at desc);
alter table public.customer_followups enable row level security;
revoke all on public.customer_followups from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.customer_followups to service_role;

comment on table public.customer_followups is 'Append-only customer follow-up timeline; inserting a record also syncs customers.last_follow_date/result/next_follow_date.';
