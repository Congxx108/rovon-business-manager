-- CRM Step 3: Lightweight sample/OEM tracker with auto stage & follow-up reminder,
-- plus enriched customer_workspace (payments + samples) for unified panoramic timeline.
-- Purely additive, service_role-only RLS & RPC grants, zero breaking changes.

create table if not exists public.customer_samples (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  sample_type text not null default '现货样'
    check (sample_type in ('现货样', 'OEM打样', '色卡/配件')),
  sku_summary text not null,
  quantity integer not null default 1 check (quantity > 0),
  sample_fee_rmb numeric(12,2) not null default 0 check (sample_fee_rmb >= 0),
  fee_status text not null default '免费样'
    check (fee_status in ('免费样', '待收样费', '已收样费', '已抵扣货款')),
  status text not null default '准备中'
    check (status in ('准备中', '已寄出', '客户已收', '确认满意', '需修改', '已取消')),
  courier text,
  tracking_no text,
  shipped_date date,
  received_date date,
  linked_pi_id uuid references public.trade_documents(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_samples_customer_idx
  on public.customer_samples (customer_id, created_at desc);

create index if not exists customer_samples_active_status_idx
  on public.customer_samples (status, shipped_date desc)
  where status in ('准备中', '已寄出', '客户已收', '需修改');

drop trigger if exists customer_samples_set_updated_at on public.customer_samples;
create trigger customer_samples_set_updated_at
  before update on public.customer_samples
  for each row execute function public.set_updated_at();

alter table public.customer_samples enable row level security;
revoke all on table public.customer_samples from public, anon, authenticated;
grant all on table public.customer_samples to service_role;

-- Forward-only stage trigger: active sample record advances prospect to '寄样/确认细节'
create or replace function public.trg_customer_samples_advance_stage()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.customer_id is not null and coalesce(new.status, '') <> '已取消' then
    perform public.advance_customer_pipeline_stage(new.customer_id, '寄样/确认细节');
  end if;
  return new;
end;
$$;

revoke all on function public.trg_customer_samples_advance_stage() from public, anon, authenticated;
grant execute on function public.trg_customer_samples_advance_stage() to service_role;

drop trigger if exists customer_samples_advance_stage on public.customer_samples;
create trigger customer_samples_advance_stage
  after insert or update of status, customer_id on public.customer_samples
  for each row execute function public.trg_customer_samples_advance_stage();

-- Atomic sample save RPC (create or update) with automatic 7-10 day follow-up reminder on dispatch
create or replace function public.save_customer_sample(
  p_customer_id uuid,
  p_sample_id uuid default null,
  p_sample_type text default '现货样',
  p_sku_summary text default '',
  p_quantity integer default 1,
  p_sample_fee_rmb numeric default 0,
  p_fee_status text default '免费样',
  p_status text default '准备中',
  p_courier text default null,
  p_tracking_no text default null,
  p_shipped_date date default null,
  p_received_date date default null,
  p_linked_pi_id uuid default null,
  p_notes text default null,
  p_auto_reminder_days integer default 7
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_existing public.customer_samples;
  v_saved public.customer_samples;
  v_today date := (now() at time zone 'Asia/Hong_Kong')::date;
  v_clean_sku text := left(btrim(coalesce(p_sku_summary, '')), 200);
  v_type text := coalesce(nullif(btrim(coalesce(p_sample_type, '')), ''), '现货样');
  v_fee_status text := coalesce(nullif(btrim(coalesce(p_fee_status, '')), ''), '免费样');
  v_status text := coalesce(nullif(btrim(coalesce(p_status, '')), ''), '准备中');
  v_qty integer := coalesce(p_quantity, 1);
  v_fee numeric(12,2) := round(greatest(coalesce(p_sample_fee_rmb, 0), 0), 2);
  v_shipped_date date := p_shipped_date;
  v_received_date date := p_received_date;
  v_prev_status text := null;
  v_reminder_days integer := coalesce(p_auto_reminder_days, 0);
  v_target_reminder date := null;
  v_reminder_applied boolean := false;
  v_final_next_follow date := null;
begin
  if p_customer_id is null then
    raise exception '缺少客户标识';
  end if;
  if v_clean_sku = '' then
    raise exception '请填写样品款号或打样说明';
  end if;
  if v_qty <= 0 or v_qty > 100000 then
    raise exception '样品数量需为正整数';
  end if;
  if v_type not in ('现货样', 'OEM打样', '色卡/配件') then
    raise exception '样品类型无效：%', v_type;
  end if;
  if v_fee_status not in ('免费样', '待收样费', '已收样费', '已抵扣货款') then
    raise exception '样费状态无效：%', v_fee_status;
  end if;
  if v_status not in ('准备中', '已寄出', '客户已收', '确认满意', '需修改', '已取消') then
    raise exception '样品状态无效：%', v_status;
  end if;

  if v_fee = 0 and v_fee_status = '待收样费' then
    v_fee_status := '免费样';
  end if;

  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found then
    raise exception '客户不存在';
  end if;

  if p_sample_id is not null then
    select * into v_existing
    from public.customer_samples
    where id = p_sample_id and customer_id = p_customer_id
    for update;
    if not found then
      raise exception '样品记录不存在';
    end if;
    v_prev_status := v_existing.status;
  end if;

  if v_status in ('已寄出', '客户已收', '确认满意', '需修改') and v_shipped_date is null then
    v_shipped_date := coalesce(v_existing.shipped_date, v_today);
  end if;
  if v_status in ('客户已收', '确认满意') and v_received_date is null then
    v_received_date := coalesce(v_existing.received_date, v_today);
  end if;

  if p_sample_id is null then
    insert into public.customer_samples (
      customer_id, sample_type, sku_summary, quantity, sample_fee_rmb,
      fee_status, status, courier, tracking_no, shipped_date, received_date,
      linked_pi_id, notes
    ) values (
      p_customer_id,
      v_type,
      v_clean_sku,
      v_qty,
      v_fee,
      v_fee_status,
      v_status,
      nullif(btrim(coalesce(p_courier, '')), ''),
      nullif(btrim(coalesce(p_tracking_no, '')), ''),
      v_shipped_date,
      v_received_date,
      p_linked_pi_id,
      nullif(btrim(coalesce(p_notes, '')), '')
    )
    returning * into v_saved;
  else
    update public.customer_samples
    set
      sample_type = v_type,
      sku_summary = v_clean_sku,
      quantity = v_qty,
      sample_fee_rmb = v_fee,
      fee_status = v_fee_status,
      status = v_status,
      courier = nullif(btrim(coalesce(p_courier, '')), ''),
      tracking_no = nullif(btrim(coalesce(p_tracking_no, '')), ''),
      shipped_date = v_shipped_date,
      received_date = v_received_date,
      linked_pi_id = p_linked_pi_id,
      notes = nullif(btrim(coalesce(p_notes, '')), '')
    where id = p_sample_id and customer_id = p_customer_id
    returning * into v_saved;
  end if;

  -- Auto-schedule a follow-up reminder when sample enters '已寄出' (respecting '不再跟进' & earlier reminders)
  v_final_next_follow := v_customer.next_follow_date;
  if v_status = '已寄出'
     and coalesce(v_prev_status, '') <> '已寄出'
     and v_reminder_days between 1 and 60
     and coalesce(v_customer.last_follow_result, '') <> '不再跟进'
     and coalesce(v_customer.follow_priority, '') <> '不再跟进' then
    v_target_reminder := coalesce(v_shipped_date, v_today) + v_reminder_days;
    if v_customer.next_follow_date is null or v_target_reminder < v_customer.next_follow_date then
      update public.customers
      set next_follow_date = v_target_reminder
      where id = p_customer_id;
      v_final_next_follow := v_target_reminder;
      v_reminder_applied := true;
    end if;
  end if;

  return jsonb_build_object(
    'sample', to_jsonb(v_saved),
    'nextFollowDate', v_final_next_follow,
    'reminderApplied', v_reminder_applied
  );
end;
$$;

revoke all on function public.save_customer_sample(uuid, uuid, text, text, integer, numeric, text, text, text, text, date, date, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.save_customer_sample(uuid, uuid, text, text, integer, numeric, text, text, text, text, date, date, uuid, text, integer) to service_role;

-- Extend customer_workspace(uuid) to include order_payments and customer_samples for unified panoramic timeline
create or replace function public.customer_workspace(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with cust as materialized (
    select * from public.customers_live where id = p_id
  ),
  orders as materialized (select * from public.find_customer_orders(p_id)),
  shares as materialized (
    select id,token,short_code,title,customer_label,customer_id,customer_contact,
      max_views,view_count,revoked_at,expires_at,created_at,last_viewed_at
    from public.catalog_share_links
    where published_preset_id is null and (customer_id = p_id or
      (customer_id is null and public.customer_match_key(customer_contact,null,null) =
        (select public.customer_match_key(contact,null,null) from cust)))
    order by created_at desc,id desc limit 100
  ),
  inquiries as materialized (
    select
      q.id,
      q.short_code,
      q.share_id,
      q.share_short_code,
      q.share_title,
      q.customer_id,
      q.customer_label,
      q.customer_contact,
      q.wa_code,
      q.order_mode,
      q.destination,
      q.currency_primary,
      q.currency_secondary,
      q.total_styles,
      q.total_pcs,
      q.est_primary_total,
      q.est_cny_total,
      q.items,
      q.status,
      q.linked_pi_id,
      pi.status as pi_status,
      coalesce(pi.current_version, 0) as pi_version,
      q.linked_order_id,
      q.created_at,
      q.updated_at
    from public.catalog_inquiries q
    left join public.trade_documents pi on pi.id = q.linked_pi_id
    where q.customer_id = p_id
       or (
         q.customer_id is null
         and nullif(btrim(q.customer_contact), '') is not null
         and public.customer_match_key(q.customer_contact, null, null) =
           (select public.customer_match_key(contact, null, null) from cust)
       )
    order by q.created_at desc, q.id desc
    limit 50
  )
  select jsonb_build_object(
    'customer', to_jsonb(c),
    'orders', (select jsonb_agg(o order by order_date desc,id) from orders o),
    'items', (select jsonb_agg(i order by sort_order,id) from public.order_items i
      where order_id in (select id from orders) and catalog_snapshot is not null),
    'payments', coalesce((select jsonb_agg(p) from (select * from public.order_payments
      where order_id in (select id from orders) order by payment_date desc, created_at desc limit 100) p), '[]'::jsonb),
    'documents', (select jsonb_agg(d order by document_date desc,id) from public.find_customer_trade_documents(p_id) d),
    'followups', (select jsonb_agg(f) from (select * from public.customer_followups
      where customer_id=p_id order by follow_date desc,created_at desc limit 100) f),
    'shares', (select jsonb_agg(s order by created_at desc,id desc) from shares s),
    'events', (select jsonb_agg(e) from (select share_id,event_type,product_sku from public.catalog_share_views
      where share_id in (select id from shares) order by created_at desc limit 1000) e),
    'inquiries', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc, q.id desc) from inquiries q), '[]'::jsonb),
    'samples', coalesce((select jsonb_agg(sp) from (select * from public.customer_samples
      where customer_id = p_id order by coalesce(shipped_date, created_at::date) desc, created_at desc limit 50) sp), '[]'::jsonb)
  ) from cust c
$$;
revoke all on function public.customer_workspace(uuid) from public, anon, authenticated;
grant execute on function public.customer_workspace(uuid) to service_role;

-- Extend merge_customers to also move customer_samples to target customer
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
  v_samples integer := 0;
  v_merged_remark text;
  v_source_note text;
  v_merged_warehouse text;
  v_extra_contacts jsonb := '[]'::jsonb;
  v_merged_contacts jsonb := '[]'::jsonb;
  v_merged_tags text[] := '{}'::text[];
  v_merged_stage text;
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

  update public.customer_samples set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_samples = row_count;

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

  v_merged_warehouse := case
    when nullif(btrim(v_target.shipping_warehouse), '') is null then nullif(btrim(v_source.shipping_warehouse), '')
    when nullif(btrim(v_source.shipping_warehouse), '') is null then btrim(v_target.shipping_warehouse)
    when btrim(v_target.shipping_warehouse) = btrim(v_source.shipping_warehouse) then btrim(v_target.shipping_warehouse)
    else btrim(v_target.shipping_warehouse) || E'\n' || btrim(v_source.shipping_warehouse)
  end;

  if nullif(btrim(v_source.contact), '') is not null
     and nullif(btrim(v_target.contact), '') is not null
     and public.customer_match_key(v_source.contact, null, null)
         is distinct from public.customer_match_key(v_target.contact, null, null) then
    v_extra_contacts := jsonb_build_array(
      jsonb_build_object(
        'id', gen_random_uuid()::text,
        'role', '原合并号码',
        'channel', '其他',
        'value', btrim(v_source.contact),
        'note', '合并自 ' || coalesce(nullif(btrim(v_source.name), ''), '历史客户')
      )
    );
  end if;

  with combined as (
    select elem, 1 as src_rank, ord
    from jsonb_array_elements(coalesce(v_target.secondary_contacts, '[]'::jsonb)) with ordinality as t(elem, ord)
    union all
    select elem, 2 as src_rank, ord
    from jsonb_array_elements(coalesce(v_source.secondary_contacts, '[]'::jsonb)) with ordinality as s(elem, ord)
    union all
    select elem, 3 as src_rank, ord
    from jsonb_array_elements(v_extra_contacts) with ordinality as e(elem, ord)
  ), deduped as (
    select distinct on (lower(btrim(coalesce(elem->>'value', ''))))
      elem, src_rank, ord
    from combined
    where nullif(btrim(coalesce(elem->>'value', '')), '') is not null
    order by lower(btrim(coalesce(elem->>'value', ''))), src_rank asc, ord asc
  )
  select coalesce(jsonb_agg(elem order by src_rank asc, ord asc), '[]'::jsonb)
  into v_merged_contacts
  from deduped;

  select coalesce(array_agg(distinct t), '{}'::text[])
  into v_merged_tags
  from unnest(coalesce(v_target.tags, '{}'::text[]) || coalesce(v_source.tags, '{}'::text[])) as t
  where nullif(btrim(t), '') is not null;
  if cardinality(v_merged_tags) > 12 then
    v_merged_tags := v_merged_tags[1:12];
  end if;

  v_merged_stage := case
    when public.pipeline_stage_rank(v_source.pipeline_stage) > public.pipeline_stage_rank(v_target.pipeline_stage)
      then v_source.pipeline_stage
    else coalesce(v_target.pipeline_stage, v_source.pipeline_stage)
  end;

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
    default_payment_terms = coalesce(nullif(btrim(default_payment_terms), ''), v_source.default_payment_terms),
    secondary_contacts = v_merged_contacts,
    shipping_warehouse = v_merged_warehouse,
    tags = v_merged_tags,
    lead_source = coalesce(nullif(btrim(lead_source), ''), v_source.lead_source),
    wa_channel = coalesce(nullif(btrim(wa_channel), ''), v_source.wa_channel),
    pipeline_stage = v_merged_stage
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
    'mergedInquiries', v_inquiries,
    'mergedSamples', v_samples
  );
end $$;

revoke all on function public.merge_customers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_customers(uuid, uuid) to service_role;
