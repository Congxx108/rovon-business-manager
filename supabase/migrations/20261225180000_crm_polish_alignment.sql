-- CRM Polish & Cross-Module Alignment (Migration #38)
-- 1. Align save_customer_followup(...) with Step 2 pipeline_stage:
--    - Forward-advance prospect pipeline_stage from action_type / result
--    - Transition prospect to '暂缓/丢单' when marked '不再跟进'
-- 2. Align update_customer_crm_fields(...) with reminder & follow_priority:
--    - Clear next_follow_date when moving a prospect to '暂缓/丢单'
--    - Wake up last_follow_result when manually reviving a prospect out of '暂缓/丢单'
-- 3. Support 'last_follow_desc' sort in customer_list_page(...) so the standard list
--    subsumes the legacy standalone "recent followed" table.

create or replace function public.save_customer_followup(
  p_customer_id uuid, p_date date, p_channel text, p_action text, p_result text,
  p_summary text, p_next_date date, p_clear_reminder boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  customer public.customers;
  v_result text := btrim(coalesce(p_result, ''));
  v_action text := btrim(coalesce(p_action, ''));
  v_stop_follow boolean := v_result = '不再跟进';
  v_target_stage text := null;
begin
  select * into customer from public.customers where id = p_customer_id for update;
  if not found then raise exception '客户不存在'; end if;
  if p_next_date < p_date or (p_next_date is not null and p_clear_reminder) then
    raise exception '请核对下次联系日期和取消提醒选项';
  end if;

  insert into public.customer_followups (
    customer_id, follow_date, channel, action_type, result, summary, next_follow_date
  ) values (p_customer_id, p_date, p_channel, p_action, p_result, p_summary, p_next_date);

  if customer.last_follow_date is null or p_date >= customer.last_follow_date then
    update public.customers set
      last_follow_date = p_date,
      last_follow_result = coalesce(nullif(v_result, ''), p_action),
      next_follow_date = case
        when p_clear_reminder then null
        when p_next_date is not null then p_next_date
        when v_stop_follow then null
        else customer.next_follow_date
      end,
      pipeline_stage = case
        when v_stop_follow and coalesce(customer.total_orders, 0) = 0 then '暂缓/丢单'
        else pipeline_stage
      end,
      lost_reason = case
        when v_stop_follow and coalesce(customer.total_orders, 0) = 0
          then coalesce(nullif(btrim(coalesce(customer.lost_reason, '')), ''), '标记不再跟进')
        else lost_reason
      end
    where id = p_customer_id;
  end if;

  -- Forward-advance active prospects based on follow-up action/result (never downgrades or revives 暂缓/丢单)
  if not v_stop_follow and coalesce(customer.total_orders, 0) = 0 then
    v_target_stage := case
      when v_action = '催定金/尾款' then '待付定金'
      when v_action = '寄样/确认' then '寄样/确认细节'
      when v_action = '报价/PI' or v_result = '已发PI待确认' then '报价/已发PI'
      when v_action = '发产品手册' or v_result = '已发手册待看款' then '已发画册'
      else null
    end;
    if v_target_stage is not null then
      perform public.advance_customer_pipeline_stage(p_customer_id, v_target_stage);
    end if;
  end if;
end $$;

revoke all on function public.save_customer_followup(uuid, date, text, text, text, text, date, boolean) from public, anon, authenticated;
grant execute on function public.save_customer_followup(uuid, date, text, text, text, text, date, boolean) to service_role;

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
  v_clear_reminder boolean := false;
  v_revived_from_stopped boolean := false;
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
      v_clear_reminder := (v_stage = '暂缓/丢单' and coalesce(v_existing.pipeline_stage, '') <> '暂缓/丢单');
      v_revived_from_stopped := (
        v_stage <> '暂缓/丢单'
        and coalesce(v_existing.pipeline_stage, '') = '暂缓/丢单'
        and btrim(coalesce(v_existing.last_follow_result, '')) = '不再跟进'
      );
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
    next_follow_date = case when v_clear_reminder then null else next_follow_date end,
    last_follow_result = case when v_revived_from_stopped then '重新激活跟进' else last_follow_result end,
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
          case when p_sort = 'last_follow_desc' then c.last_follow_date end desc nulls last,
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
