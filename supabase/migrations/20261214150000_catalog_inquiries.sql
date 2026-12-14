-- Additive migration (P3):
-- 1. Create public.catalog_inquiries to persist buyer shortlist snapshots (#INQ-XXXX)
--    from the public showroom (/c/[token]) for 1-click PI / Order creation and SKU demand analytics.
-- 2. Extend public.merge_customers() to also rebind catalog_inquiries.customer_id.
-- Impact on existing data: purely additive; existing tables and rows are unaffected.

create table if not exists public.catalog_inquiries (
  id uuid primary key default gen_random_uuid(),
  short_code text not null unique,
  share_id uuid not null references public.catalog_share_links(id) on delete cascade,
  share_short_code text not null default '',
  share_title text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  customer_label text not null default '',
  customer_contact text not null default '',
  wa_code text not null default '',
  order_mode text not null default 'ready_stock' check (order_mode in ('ready_stock', 'oem')),
  destination text not null default '',
  currency_primary text not null default 'USD',
  currency_secondary text,
  total_styles integer not null default 0 check (total_styles >= 0),
  total_pcs integer not null default 0 check (total_pcs >= 0),
  est_primary_total numeric(14, 2),
  est_cny_total numeric(14, 2),
  items jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'quoted', 'ordered', 'archived')),
  linked_pi_id uuid references public.trade_documents(id) on delete set null,
  linked_order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists catalog_inquiries_created_idx
  on public.catalog_inquiries (created_at desc, id desc);
create index if not exists catalog_inquiries_share_idx
  on public.catalog_inquiries (share_id, created_at desc);
create index if not exists catalog_inquiries_customer_idx
  on public.catalog_inquiries (customer_id, created_at desc)
  where customer_id is not null;
create index if not exists catalog_inquiries_status_idx
  on public.catalog_inquiries (status, created_at desc);

alter table public.catalog_inquiries enable row level security;
revoke all on public.catalog_inquiries from public, anon, authenticated;
grant all on public.catalog_inquiries to service_role;

-- Extend merge_customers so merging duplicate customers also transfers showroom inquiries.
create or replace function public.merge_customers(
  p_source_id uuid,
  p_target_id uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_source public.customers;
  v_target public.customers;
  v_orders integer := 0;
  v_docs integer := 0;
  v_followups integer := 0;
  v_shares integer := 0;
  v_inquiries integer := 0;
  v_merged_remark text;
  v_source_note text;
begin
  if p_source_id is null or p_target_id is null then
    raise exception '请选择待合并的源客户与目标客户';
  end if;
  if p_source_id = p_target_id then
    raise exception '不能将客户合并到自身';
  end if;

  perform 1 from public.customers
  where id in (p_source_id, p_target_id)
  order by id
  for update;

  select * into v_source from public.customers where id = p_source_id;
  if not found then
    raise exception '源客户不存在或已被合并';
  end if;
  select * into v_target from public.customers where id = p_target_id;
  if not found then
    raise exception '目标客户不存在';
  end if;

  update public.orders o
  set customer_id = p_target_id
  where o.customer_id = p_source_id
     or (
       o.customer_id is null
       and v_source.customer_key is not null
       and public.customer_match_key(o.contact, o.customer_name, o.country) = v_source.customer_key
     );
  get diagnostics v_orders = row_count;

  update public.trade_documents set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_docs = row_count;

  update public.customer_followups set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_followups = row_count;

  update public.catalog_share_links set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_shares = row_count;

  update public.catalog_inquiries set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_inquiries = row_count;

  v_source_note := concat_ws(' / ',
    nullif(btrim(v_source.name), ''),
    nullif(btrim(v_source.contact), ''),
    nullif(btrim(v_source.remark), '')
  );
  if nullif(btrim(v_source_note), '') is not null then
    v_merged_remark := case
      when nullif(btrim(v_target.remark), '') is not null
        then btrim(v_target.remark) || E'\n[已合并记录] ' || v_source_note
      else '[已合并记录] ' || v_source_note
    end;
  else
    v_merged_remark := v_target.remark;
  end if;

  update public.customers
  set
    contact = coalesce(nullif(btrim(contact), ''), v_source.contact),
    country = coalesce(nullif(btrim(country), ''), v_source.country),
    remark = v_merged_remark,
    next_follow_date = case
      when next_follow_date is null then v_source.next_follow_date
      when v_source.next_follow_date is null then next_follow_date
      else least(next_follow_date, v_source.next_follow_date)
    end,
    last_follow_date = case
      when last_follow_date is null then v_source.last_follow_date
      when v_source.last_follow_date is null then last_follow_date
      else greatest(last_follow_date, v_source.last_follow_date)
    end,
    last_follow_result = case
      when last_follow_date is null then coalesce(last_follow_result, v_source.last_follow_result)
      when v_source.last_follow_date is not null and v_source.last_follow_date > last_follow_date
        then coalesce(v_source.last_follow_result, last_follow_result)
      else last_follow_result
    end,
    default_buyer_name = coalesce(nullif(btrim(default_buyer_name), ''), v_source.default_buyer_name),
    default_buyer_address = coalesce(nullif(btrim(default_buyer_address), ''), v_source.default_buyer_address),
    default_currency = coalesce(nullif(btrim(default_currency), ''), v_source.default_currency),
    default_incoterm = coalesce(nullif(btrim(default_incoterm), ''), v_source.default_incoterm),
    default_payment_terms = coalesce(nullif(btrim(default_payment_terms), ''), v_source.default_payment_terms)
  where id = p_target_id;

  delete from public.customers where id = p_source_id;

  perform public.refresh_customer_stats_for_keys(
    array_remove(array[v_target.customer_key, v_source.customer_key], null),
    array[p_target_id]
  );

  return jsonb_build_object(
    'sourceId', p_source_id,
    'targetId', p_target_id,
    'mergedOrders', v_orders,
    'mergedDocs', v_docs,
    'mergedFollowups', v_followups,
    'mergedShares', v_shares,
    'mergedInquiries', v_inquiries
  );
end $$;

revoke all on function public.merge_customers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_customers(uuid, uuid) to service_role;
