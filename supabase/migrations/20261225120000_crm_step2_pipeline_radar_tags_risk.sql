-- Step 2 CRM Upgrade (Additive & Backward-Compatible):
-- 1. Add lightweight pipeline, lead attribution, WA channel, and tags on public.customers:
--    pipeline_stage, lost_reason, lead_source, wa_channel, tags (text[]).
-- 2. Add database-level forward-only auto-progression triggers when shares, PIs, #INQ inquiries,
--    or orders are created/linked so pipeline_stage stays accurate with zero scattered sync code.
-- 3. Extend public.customers_live view (appending columns only) with Step 2 fields plus live
--    customer-level financial & fulfillment risk KPIs (unpaid_balance_rmb, shipped_unpaid_rmb,
--    shipped_unpaid_count, pending_ship_count, avg_order_value_rmb).
-- 4. Add service_role-only RPCs:
--    - public.get_buyer_intent_radar(integer, integer): recent active catalog viewers / #INQ buyers without newer orders.
--    - public.update_customer_crm_fields(uuid, text, text, text, text, text[]): atomic CRM metadata & stage updates.
-- 5. Extend public.get_customer_overview_stats(date), public.customer_list_page(...), and
--    public.merge_customers(uuid, uuid) to support pipeline counts, tags/source/WA/risk filters,
--    unpaid_desc sort, and merge preservation.
-- Impact on existing data: purely additive columns & triggers; existing rows, orders, docs, and shares remain intact.

alter table public.customers
  add column if not exists pipeline_stage text,
  add column if not exists lost_reason text,
  add column if not exists lead_source text,
  add column if not exists wa_channel text,
  add column if not exists tags text[] not null default '{}'::text[];

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customers_pipeline_stage_valid'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_pipeline_stage_valid
      check (
        pipeline_stage is null
        or pipeline_stage in (
          '新线索',
          '已发画册',
          '报价/已发PI',
          '寄样/确认细节',
          '待付定金',
          '已成交',
          '暂缓/丢单'
        )
      );
  end if;
end $$;

create index if not exists customers_pipeline_stage_idx
  on public.customers (pipeline_stage);

create index if not exists customers_tags_gin_idx
  on public.customers using gin (tags);

create index if not exists catalog_share_views_created_idx
  on public.catalog_share_views (created_at desc);

-- Pipeline stage ordering helper (0 for paused/lost or unknown, ascending for active progression)
create or replace function public.pipeline_stage_rank(p_stage text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case btrim(coalesce(p_stage, ''))
    when '新线索' then 10
    when '已发画册' then 20
    when '报价/已发PI' then 30
    when '寄样/确认细节' then 40
    when '待付定金' then 50
    when '已成交' then 60
    else 0
  end
$$;

revoke all on function public.pipeline_stage_rank(text) from public, anon, authenticated;
grant execute on function public.pipeline_stage_rank(text) to service_role;

-- Forward-only stage advancement helper used by triggers
create or replace function public.advance_customer_pipeline_stage(
  p_customer_id uuid,
  p_target_stage text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_target_rank integer := public.pipeline_stage_rank(p_target_stage);
begin
  if p_customer_id is null or v_target_rank <= 0 then
    return;
  end if;

  update public.customers
  set
    pipeline_stage = p_target_stage,
    lost_reason = case when p_target_stage = '已成交' then null else lost_reason end
  where id = p_customer_id
    and (
      -- An actual order always moves the customer to 已成交
      (p_target_stage = '已成交' and coalesce(pipeline_stage, '') <> '已成交')
      or (
        -- Passive / pre-order signals only advance active leads forward and never override 暂缓/丢单
        coalesce(pipeline_stage, '') <> '暂缓/丢单'
        and public.pipeline_stage_rank(coalesce(pipeline_stage, case when coalesce(total_orders, 0) > 0 then '已成交' else '新线索' end)) < v_target_rank
      )
    );
end;
$$;

revoke all on function public.advance_customer_pipeline_stage(uuid, text) from public, anon, authenticated;
grant execute on function public.advance_customer_pipeline_stage(uuid, text) to service_role;

-- Update set_customer_derived_fields so ordered customers always reflect 已成交 and null defaults to 新线索
create or replace function public.set_customer_derived_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (timezone('Asia/Hong_Kong', now()))::date;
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

  new.days_since_last_order = public.compute_customer_days_since_last_order(new.last_order_date, v_today);
  new.follow_priority = public.compute_customer_follow_priority(
    new.total_orders,
    new.total_sales_rmb,
    new.last_order_date,
    new.last_follow_result,
    v_today
  );
  new.follow_suggestion = public.compute_customer_follow_suggestion(new.follow_priority);

  if coalesce(new.total_orders, 0) > 0 then
    new.pipeline_stage = '已成交';
    new.lost_reason = null;
  elsif new.pipeline_stage is null or btrim(new.pipeline_stage) = '' then
    new.pipeline_stage = '新线索';
  elsif new.pipeline_stage = '已成交' then
    -- Orders were refunded/zeroed out; step back cleanly to 待付定金/新线索 if needed
    new.pipeline_stage = '新线索';
  end if;

  if coalesce(new.pipeline_stage, '') <> '暂缓/丢单' then
    new.lost_reason = null;
  end if;

  if new.tags is null then
    new.tags = '{}'::text[];
  end if;

  return new;
end;
$$;

-- Backfill pipeline_stage on existing customers (safe & idempotent)
update public.customers
set pipeline_stage = case
  when coalesce(total_orders, 0) > 0 then '已成交'
  else '新线索'
end
where pipeline_stage is null;

-- Automatic forward-only progression triggers on shares, PIs, and showroom inquiries
create or replace function public.trg_advance_stage_on_share()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.published_preset_id is null and new.customer_id is not null then
    perform public.advance_customer_pipeline_stage(new.customer_id, '已发画册');
  end if;
  return new;
end;
$$;

drop trigger if exists catalog_share_links_advance_stage on public.catalog_share_links;
create trigger catalog_share_links_advance_stage
after insert or update of customer_id on public.catalog_share_links
for each row execute function public.trg_advance_stage_on_share();

create or replace function public.trg_advance_stage_on_pi()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.document_type = 'pi' and coalesce(new.status, '') <> 'void' and new.customer_id is not null then
    perform public.advance_customer_pipeline_stage(new.customer_id, '报价/已发PI');
  end if;
  return new;
end;
$$;

drop trigger if exists trade_documents_advance_stage on public.trade_documents;
create trigger trade_documents_advance_stage
after insert or update of customer_id, status on public.trade_documents
for each row execute function public.trg_advance_stage_on_pi();

create or replace function public.trg_advance_stage_on_inquiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.customer_id is not null and coalesce(new.status, '') <> 'archived' then
    perform public.advance_customer_pipeline_stage(new.customer_id, '已发画册');
  end if;
  return new;
end;
$$;

drop trigger if exists catalog_inquiries_advance_stage on public.catalog_inquiries;
create trigger catalog_inquiries_advance_stage
after insert or update of customer_id on public.catalog_inquiries
for each row execute function public.trg_advance_stage_on_inquiry();

revoke all on function public.trg_advance_stage_on_share() from public, anon, authenticated;
grant execute on function public.trg_advance_stage_on_share() to service_role;
revoke all on function public.trg_advance_stage_on_pi() from public, anon, authenticated;
grant execute on function public.trg_advance_stage_on_pi() to service_role;
revoke all on function public.trg_advance_stage_on_inquiry() from public, anon, authenticated;
grant execute on function public.trg_advance_stage_on_inquiry() to service_role;

-- Extend public.customers_live (preserving all existing columns in exact order, appending Step 2 columns + live financial risk)
create or replace view public.customers_live
with (security_invoker = true) as
with today_ref as (
  select (timezone('Asia/Hong_Kong', now()))::date as today
),
active_orders as (
  select
    o.customer_id,
    o.contact,
    o.customer_name,
    o.country,
    o.shipping_status,
    o.sales_amount_effective_rmb as sales,
    coalesce(
      o.received_amount_rmb,
      case when o.payment_status = '定金' then o.deposit_amount_rmb else o.sales_amount_effective_rmb end,
      0
    ) as paid,
    coalesce(o.waived_amount_rmb, 0) as waived
  from public.orders o
  where not o.is_refund_or_cancelled
    and (
      o.payment_status = '定金'
      or o.shipping_status in ('未发货', '备货中', '部分发货')
      or o.sales_amount_effective_rmb > coalesce(
        o.received_amount_rmb,
        case when o.payment_status = '定金' then o.deposit_amount_rmb else o.sales_amount_effective_rmb end,
        0
      ) + coalesce(o.waived_amount_rmb, 0)
    )
),
order_risk as (
  select
    coalesce(ao.customer_id, c_key.id) as cid,
    round(coalesce(sum(greatest(0, ao.sales - ao.paid - ao.waived)), 0)::numeric, 2) as unpaid_balance_rmb,
    round(
      coalesce(
        sum(
          case
            when ao.shipping_status in ('已发货', '部分发货')
              then greatest(0, ao.sales - ao.paid - ao.waived)
            else 0
          end
        ),
        0
      )::numeric,
      2
    ) as shipped_unpaid_rmb,
    count(*) filter (
      where ao.sales > ao.paid + ao.waived
        and ao.shipping_status in ('已发货', '部分发货')
    )::integer as shipped_unpaid_count,
    count(*) filter (
      where ao.shipping_status in ('未发货', '备货中', '部分发货')
    )::integer as pending_ship_count
  from active_orders ao
  left join public.customers c_key
    on ao.customer_id is null
   and c_key.customer_key is not null
   and c_key.customer_key = public.customer_match_key(ao.contact, ao.customer_name, ao.country)
  where coalesce(ao.customer_id, c_key.id) is not null
  group by 1
)
select
  c.id,
  c.customer_key,
  c.name,
  c.contact,
  c.country,
  c.first_order_date,
  c.last_order_date,
  c.main_product_line,
  c.total_orders,
  c.total_quantity,
  c.total_sales_rmb,
  c.repurchase_status,
  c.customer_value_level,
  c.repurchase_potential,
  public.compute_customer_days_since_last_order(c.last_order_date, t.today) as days_since_last_order,
  public.compute_customer_follow_priority(c.total_orders, c.total_sales_rmb, c.last_order_date, c.last_follow_result, t.today) as follow_priority,
  public.compute_customer_follow_suggestion(
    public.compute_customer_follow_priority(c.total_orders, c.total_sales_rmb, c.last_order_date, c.last_follow_result, t.today)
  ) as follow_suggestion,
  c.last_follow_date,
  c.last_follow_result,
  c.next_follow_date,
  c.remark,
  c.default_buyer_name,
  c.default_buyer_address,
  c.default_currency,
  c.default_incoterm,
  c.default_payment_terms,
  c.secondary_contacts,
  c.shipping_warehouse,
  c.created_at,
  c.updated_at,
  coalesce(c.pipeline_stage, case when coalesce(c.total_orders, 0) > 0 then '已成交' else '新线索' end) as pipeline_stage,
  c.lost_reason,
  c.lead_source,
  c.wa_channel,
  coalesce(c.tags, '{}'::text[]) as tags,
  coalesce(r.unpaid_balance_rmb, 0)::numeric(14, 2) as unpaid_balance_rmb,
  coalesce(r.shipped_unpaid_rmb, 0)::numeric(14, 2) as shipped_unpaid_rmb,
  coalesce(r.shipped_unpaid_count, 0)::integer as shipped_unpaid_count,
  coalesce(r.pending_ship_count, 0)::integer as pending_ship_count,
  case
    when coalesce(c.total_orders, 0) > 0
      then round((coalesce(c.total_sales_rmb, 0) / c.total_orders)::numeric, 2)
    else 0::numeric(14, 2)
  end as avg_order_value_rmb
from public.customers c
cross join today_ref t
left join order_risk r on r.cid = c.id;

revoke all on public.customers_live from public, anon, authenticated;
grant select on public.customers_live to service_role;

-- Update overview stats with pipeline stage breakdown, financial risk counts, and Step 2 filter options
create or replace function public.get_customer_overview_stats(p_due_cutoff date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'all', count(*),
        'ordered', count(*) filter (where total_orders > 0),
        'prospect', count(*) filter (where total_orders = 0),
        'due', count(*) filter (where next_follow_date <= p_due_cutoff and follow_priority <> '不再跟进'),
        'unpaid', count(*) filter (where unpaid_balance_rmb > 0),
        'shippedUnpaid', count(*) filter (where shipped_unpaid_count > 0)
      )
      from public.customers_live
    ),
    'pipelineCounts', coalesce((
      select jsonb_object_agg(pipeline_stage, cnt)
      from (
        select pipeline_stage, count(*)::integer as cnt
        from public.customers_live
        where pipeline_stage is not null and pipeline_stage <> ''
        group by pipeline_stage
      ) p
    ), '{}'::jsonb),
    'filterOptions', jsonb_build_object(
      'followPriorities', coalesce((
        select jsonb_agg(follow_priority order by follow_priority)
        from (select distinct follow_priority from public.customers_live where follow_priority is not null and follow_priority <> '') t
      ), '[]'::jsonb),
      'valueLevels', coalesce((
        select jsonb_agg(customer_value_level order by customer_value_level)
        from (select distinct customer_value_level from public.customers_live where customer_value_level is not null and customer_value_level <> '') t
      ), '[]'::jsonb),
      'countries', coalesce((
        select jsonb_agg(country order by country)
        from (select distinct country from public.customers_live where country is not null and country <> '') t
      ), '[]'::jsonb),
      'pipelineStages', coalesce((
        select jsonb_agg(pipeline_stage order by public.pipeline_stage_rank(pipeline_stage) asc, pipeline_stage asc)
        from (select distinct pipeline_stage from public.customers_live where pipeline_stage is not null and pipeline_stage <> '') t
      ), '[]'::jsonb),
      'leadSources', coalesce((
        select jsonb_agg(lead_source order by lead_source)
        from (select distinct lead_source from public.customers_live where lead_source is not null and lead_source <> '') t
      ), '[]'::jsonb),
      'waChannels', coalesce((
        select jsonb_agg(wa_channel order by wa_channel)
        from (select distinct wa_channel from public.customers_live where wa_channel is not null and wa_channel <> '') t
      ), '[]'::jsonb),
      'tags', coalesce((
        select jsonb_agg(tag order by tag)
        from (
          select distinct unnest(tags) as tag
          from public.customers_live
          where cardinality(tags) > 0
        ) t
        where tag is not null and tag <> ''
      ), '[]'::jsonb)
    )
  )
$$;
revoke all on function public.get_customer_overview_stats(date) from public, anon, authenticated;
grant execute on function public.get_customer_overview_stats(date) to service_role;

-- Extend customer_list_page with Step 2 filters (pipelineStage, leadSource, waChannel, tag, riskOnly) & unpaid_desc sort
create or replace function public.customer_list_page(
  p_filters jsonb,
  p_sort text,
  p_offset integer,
  p_limit integer
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched as materialized (
    select c.*
    from public.customers_live c
    where (p_filters->>'followPriority' is null or c.follow_priority = p_filters->>'followPriority')
      and (p_filters->>'valueLevel' is null or c.customer_value_level = p_filters->>'valueLevel')
      and (p_filters->>'country' is null or c.country = p_filters->>'country')
      and (p_filters->>'pipelineStage' is null or c.pipeline_stage = p_filters->>'pipelineStage')
      and (p_filters->>'leadSource' is null or c.lead_source = p_filters->>'leadSource')
      and (p_filters->>'waChannel' is null or c.wa_channel = p_filters->>'waChannel')
      and (p_filters->>'tag' is null or (p_filters->>'tag') = any(c.tags))
      and (
        p_filters->>'riskOnly' is null
        or (p_filters->>'riskOnly' = 'unpaid' and c.unpaid_balance_rmb > 0)
        or (p_filters->>'riskOnly' = 'shipped_unpaid' and c.shipped_unpaid_count > 0)
      )
      and (
        p_filters->>'stage' is null
        or (p_filters->>'stage' = 'prospect' and c.total_orders = 0)
        or (p_filters->>'stage' = 'ordered' and c.total_orders > 0)
      )
      and (
        p_filters->>'dueCutoff' is null
        or (c.next_follow_date <= (p_filters->>'dueCutoff')::date and c.follow_priority <> '不再跟进')
      )
      and (
        p_filters->>'pattern' is null
        or c.name ilike p_filters->>'pattern'
        or coalesce(c.contact, '') ilike p_filters->>'pattern'
        or coalesce(c.country, '') ilike p_filters->>'pattern'
        or coalesce(c.remark, '') ilike p_filters->>'pattern'
        or coalesce(c.default_buyer_name, '') ilike p_filters->>'pattern'
        or coalesce(c.default_buyer_address, '') ilike p_filters->>'pattern'
        or coalesce(c.shipping_warehouse, '') ilike p_filters->>'pattern'
        or coalesce(c.secondary_contacts::text, '') ilike p_filters->>'pattern'
        or coalesce(c.lead_source, '') ilike p_filters->>'pattern'
        or coalesce(c.wa_channel, '') ilike p_filters->>'pattern'
        or array_to_string(c.tags, ' ') ilike p_filters->>'pattern'
      )
  ), ordered as (
    select
      row_number() over (
        order by
          case when p_sort = 'unpaid_desc' then c.shipped_unpaid_rmb end desc nulls last,
          case when p_sort = 'unpaid_desc' then c.unpaid_balance_rmb end desc nulls last,
          case when p_sort = 'last_order_desc' then c.last_order_date end desc nulls last,
          case when p_sort = 'silent_desc' then c.days_since_last_order end desc nulls last,
          case when p_sort = 'due_asc' then c.next_follow_date end asc nulls last,
          case when p_sort = 'orders_desc' then c.total_orders end desc nulls last,
          case when p_sort = 'created_desc' then c.created_at end desc nulls last,
          c.total_sales_rmb desc,
          c.updated_at desc,
          c.id asc
      ) as rn,
      c.*
    from matched c
  ), page as (
    select * from ordered
    order by rn asc
    limit greatest(1, least(coalesce(p_limit, 60), 200))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(p) - 'rn' order by p.rn) from page p), '[]'::jsonb),
    'total', (select count(*) from matched)
  )
$$;
revoke all on function public.customer_list_page(jsonb, text, integer, integer) from public, anon, authenticated;
grant execute on function public.customer_list_page(jsonb, text, integer, integer) to service_role;

-- Atomic CRM metadata update RPC (supports quick pipeline stage changes, tags, lead_source, wa_channel)
create or replace function public.update_customer_crm_fields(
  p_customer_id uuid,
  p_pipeline_stage text default null,
  p_lost_reason text default null,
  p_lead_source text default null,
  p_wa_channel text default null,
  p_tags text[] default null,
  p_update_pipeline boolean default true,
  p_update_meta boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_existing public.customers;
  v_stage text;
  v_lost text;
  v_clean_tags text[];
  v_updated public.customers;
begin
  select * into v_existing from public.customers where id = p_customer_id for update;
  if not found then
    raise exception '客户不存在';
  end if;

  if p_update_pipeline then
    v_stage := nullif(btrim(coalesce(p_pipeline_stage, '')), '');
    if v_stage is not null and v_stage not in ('新线索', '已发画册', '报价/已发PI', '寄样/确认细节', '待付定金', '已成交', '暂缓/丢单') then
      raise exception '商机阶段无效：%', v_stage;
    end if;
    if coalesce(v_existing.total_orders, 0) > 0 then
      v_stage := '已成交';
      v_lost := null;
    else
      v_stage := coalesce(v_stage, v_existing.pipeline_stage, '新线索');
      if v_stage = '已成交' then
        raise exception '客户尚无有效订单，请先新建订单自动转为已成交';
      end if;
      v_lost := case when v_stage = '暂缓/丢单' then nullif(btrim(coalesce(p_lost_reason, '')), '') else null end;
    end if;
  else
    v_stage := v_existing.pipeline_stage;
    v_lost := v_existing.lost_reason;
  end if;

  if p_update_meta and p_tags is not null then
    select coalesce(array_agg(distinct left(btrim(t), 24)), '{}'::text[])
    into v_clean_tags
    from unnest(p_tags) as t
    where nullif(btrim(t), '') is not null;
    if cardinality(v_clean_tags) > 12 then
      v_clean_tags := v_clean_tags[1:12];
    end if;
  else
    v_clean_tags := v_existing.tags;
  end if;

  update public.customers
  set
    pipeline_stage = v_stage,
    lost_reason = v_lost,
    lead_source = case when p_update_meta then nullif(btrim(coalesce(p_lead_source, '')), '') else lead_source end,
    wa_channel = case when p_update_meta then nullif(btrim(coalesce(p_wa_channel, '')), '') else wa_channel end,
    tags = v_clean_tags
  where id = p_customer_id
  returning * into v_updated;

  return to_jsonb(v_updated);
end;
$$;

revoke all on function public.update_customer_crm_fields(uuid, text, text, text, text, text[], boolean, boolean) from public, anon, authenticated;
grant execute on function public.update_customer_crm_fields(uuid, text, text, text, text, text[], boolean, boolean) to service_role;

-- Buyer Intent Radar RPC: surface active catalog viewers & #INQ submitters within p_hours without newer orders
create or replace function public.get_buyer_intent_radar(
  p_hours integer default 72,
  p_limit integer default 12
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select
      now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 72), 720))) as cutoff,
      greatest(1, least(coalesce(p_limit, 12), 50)) as max_rows
  ),
  recent_views as (
    select
      coalesce(s.customer_id, c_match.id) as customer_id,
      v.event_type,
      nullif(btrim(coalesce(v.product_sku, '')), '') as sku,
      s.short_code as share_code,
      s.title as share_title,
      v.created_at
    from public.catalog_share_views v
    join public.catalog_share_links s on s.id = v.share_id
    cross join params p
    left join public.customers c_match
      on s.customer_id is null
     and nullif(btrim(s.customer_contact), '') is not null
     and c_match.customer_key = public.customer_match_key(s.customer_contact, null, null)
    where v.created_at >= p.cutoff
      and s.published_preset_id is null
      and coalesce(s.customer_id, c_match.id) is not null
  ),
  recent_inquiries as (
    select
      coalesce(q.customer_id, c_match.id) as customer_id,
      q.short_code as inquiry_code,
      q.share_title,
      q.items,
      q.created_at
    from public.catalog_inquiries q
    cross join params p
    left join public.customers c_match
      on q.customer_id is null
     and nullif(btrim(q.customer_contact), '') is not null
     and c_match.customer_key = public.customer_match_key(q.customer_contact, null, null)
    where q.created_at >= p.cutoff
      and q.status in ('new', 'quoted')
      and coalesce(q.customer_id, c_match.id) is not null
  ),
  view_agg as (
    select
      customer_id,
      count(*) filter (where event_type = 'view')::integer as view_count,
      count(*) filter (where event_type = 'product_click')::integer as click_count,
      count(*) filter (where event_type = 'whatsapp_inquiry')::integer as wa_click_count,
      count(*) filter (where event_type = 'pdf_download')::integer as pdf_count,
      max(created_at) as last_view_at,
      (array_agg(share_code order by created_at desc))[1] as latest_share_code,
      (array_agg(share_title order by created_at desc))[1] as latest_share_title,
      coalesce(array_agg(distinct sku) filter (where sku is not null), '{}'::text[]) as clicked_skus
    from recent_views
    group by customer_id
  ),
  inq_agg as (
    select
      q.customer_id,
      count(*)::integer as inquiry_count,
      max(q.created_at) as last_inquiry_at,
      (array_agg(q.inquiry_code order by q.created_at desc))[1] as latest_inquiry_code,
      coalesce((
        select array_agg(distinct nullif(btrim(coalesce(it->>'orderCode', it->>'sku', '')), ''))
        from recent_inquiries q2,
             lateral jsonb_array_elements(case when jsonb_typeof(q2.items) = 'array' then q2.items else '[]'::jsonb end) it
        where q2.customer_id = q.customer_id
          and nullif(btrim(coalesce(it->>'orderCode', it->>'sku', '')), '') is not null
      ), '{}'::text[]) as inquired_skus
    from recent_inquiries q
    group by q.customer_id
  ),
  combined as (
    select
      c.id as customer_id,
      c.name as customer_name,
      c.contact,
      c.country,
      c.wa_channel,
      c.pipeline_stage,
      c.total_orders,
      c.total_sales_rmb,
      c.last_order_date,
      coalesce(va.view_count, 0) as view_count,
      coalesce(va.click_count, 0) as click_count,
      coalesce(va.wa_click_count, 0) as wa_click_count,
      coalesce(va.pdf_count, 0) as pdf_count,
      coalesce(ia.inquiry_count, 0) as inquiry_count,
      va.latest_share_code,
      va.latest_share_title,
      ia.latest_inquiry_code,
      greatest(
        coalesce(va.last_view_at, '-infinity'::timestamptz),
        coalesce(ia.last_inquiry_at, '-infinity'::timestamptz)
      ) as last_activity_at,
      (
        select coalesce(array_agg(distinct s), '{}'::text[])
        from unnest(coalesce(ia.inquired_skus, '{}'::text[]) || coalesce(va.clicked_skus, '{}'::text[])) s
        where s is not null and s <> ''
      ) as top_skus,
      (
        coalesce(ia.inquiry_count, 0) * 10
        + coalesce(va.wa_click_count, 0) * 5
        + coalesce(va.click_count, 0) * 2
        + coalesce(va.pdf_count, 0) * 2
        + coalesce(va.view_count, 0)
      )::integer as heat_score
    from public.customers_live c
    left join view_agg va on va.customer_id = c.id
    left join inq_agg ia on ia.customer_id = c.id
    where (va.customer_id is not null or ia.customer_id is not null)
      and c.follow_priority <> '不再跟进'
      and coalesce(c.pipeline_stage, '') <> '暂缓/丢单'
      -- Exclude customers who already placed a newer order on/after their latest catalog activity date (HK time)
      and (
        c.last_order_date is null
        or c.last_order_date < (
          timezone(
            'Asia/Hong_Kong',
            greatest(
              coalesce(va.last_view_at, '-infinity'::timestamptz),
              coalesce(ia.last_inquiry_at, '-infinity'::timestamptz)
            )
          )
        )::date
      )
  ),
  ranked as (
    select
      customer_id as "customerId",
      customer_name as "customerName",
      contact,
      country,
      wa_channel as "waChannel",
      pipeline_stage as "pipelineStage",
      total_orders as "totalOrders",
      total_sales_rmb as "totalSalesRmb",
      view_count as "viewCount",
      click_count as "clickCount",
      wa_click_count as "waClickCount",
      inquiry_count as "inquiryCount",
      latest_share_code as "latestShareCode",
      latest_share_title as "latestShareTitle",
      latest_inquiry_code as "latestInquiryCode",
      last_activity_at as "lastActivityAt",
      greatest(0, floor(extract(epoch from (now() - last_activity_at)) / 3600))::integer as "hoursAgo",
      top_skus[1:5] as "topSkus",
      heat_score as "heatScore"
    from combined
    order by heat_score desc, last_activity_at desc
    limit (select max_rows from params)
  )
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  from ranked r
$$;

revoke all on function public.get_buyer_intent_radar(integer, integer) from public, anon, authenticated;
grant execute on function public.get_buyer_intent_radar(integer, integer) to service_role;

-- Extend merge_customers to also preserve & merge tags, lead_source, wa_channel, and higher-rank pipeline_stage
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
    'mergedInquiries', v_inquiries
  );
end $$;

revoke all on function public.merge_customers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_customers(uuid, uuid) to service_role;
