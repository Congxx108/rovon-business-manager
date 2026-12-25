-- Step 1 CRM Foundation Upgrade (Additive & Backward-Compatible):
-- 1. Add secondary_contacts (jsonb array) and shipping_warehouse (text) on public.customers.
-- 2. Introduce live customer metric computation helpers + public.customers_live view so
--    days_since_last_order, follow_priority, and follow_suggestion always reflect today's date
--    and exclude customers explicitly marked '不再跟进'.
-- 3. Add service_role-only RPCs:
--    - public.customer_list_page(jsonb, text, integer, integer): full-field search + multi-sort + live priority filter.
--    - public.update_customer_profile(...): transactional profile & primary contact update with historical linkage anchoring and conflict checks.
-- 4. Update public.customer_workspace(uuid) to read from customers_live and include linked catalog_inquiries (#INQ).
-- 5. Update public.get_customer_overview_stats(date), public.business_dashboard_summary(...),
--    public.save_customer_followup(...), and public.merge_customers(uuid, uuid) for consistency.
-- Impact on existing data: purely additive columns with safe defaults; existing rows, orders, documents, and shares remain intact.

alter table public.customers
  add column if not exists secondary_contacts jsonb not null default '[]'::jsonb,
  add column if not exists shipping_warehouse text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customers_secondary_contacts_is_array'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_secondary_contacts_is_array
      check (jsonb_typeof(secondary_contacts) = 'array');
  end if;
end $$;

create or replace function public.compute_customer_days_since_last_order(
  p_last_order_date date,
  p_today date default (timezone('Asia/Hong_Kong', now()))::date
)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_last_order_date is null then null
    else greatest(0, p_today - p_last_order_date)
  end
$$;

create or replace function public.compute_customer_follow_priority(
  p_total_orders integer,
  p_total_sales_rmb numeric,
  p_last_order_date date,
  p_last_follow_result text,
  p_today date default (timezone('Asia/Hong_Kong', now()))::date
)
returns text
language sql
immutable
set search_path = ''
as $$
  with calc as (
    select public.compute_customer_days_since_last_order(p_last_order_date, p_today) as days
  )
  select case
    when btrim(coalesce(p_last_follow_result, '')) = '不再跟进' then '不再跟进'
    when coalesce(p_total_orders, 0) = 0 and p_last_order_date is null then '意向跟进'
    when p_last_order_date is null then '未统计'
    when calc.days < 60 then '近期已下单'
    when coalesce(p_total_sales_rmb, 0) >= 10000 and calc.days between 60 and 119 then '可跟进'
    when coalesce(p_total_sales_rmb, 0) >= 10000 and calc.days >= 120 then '优先跟进'
    when coalesce(p_total_orders, 0) >= 2 and calc.days between 60 and 119 then '正常维护'
    when coalesce(p_total_orders, 0) >= 2 and calc.days >= 120 then '可跟进'
    when calc.days between 60 and 119 then '正常维护'
    when calc.days >= 120 then '普通维护'
    else '未统计'
  end
  from calc
$$;

create or replace function public.compute_customer_follow_suggestion(p_priority text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_priority = '不再跟进' then '已标记不再跟进（如需恢复请追加跟进）'
    when p_priority = '意向跟进' then '首单前跟进：发手册/报价/促成首单'
    when p_priority = '优先跟进' then '重点联系：询问补货/新品需求'
    when p_priority = '可跟进' then '轻触达：发新品/热卖款'
    when p_priority = '近期已下单' then '60天内不催促，正常维护'
    when p_priority = '正常维护' then '正常维护：节奏不要太频繁'
    when p_priority = '普通维护' then '普通维护'
    else null
  end
$$;

revoke all on function public.compute_customer_days_since_last_order(date, date) from public, anon, authenticated;
grant execute on function public.compute_customer_days_since_last_order(date, date) to service_role;
revoke all on function public.compute_customer_follow_priority(integer, numeric, date, text, date) from public, anon, authenticated;
grant execute on function public.compute_customer_follow_priority(integer, numeric, date, text, date) to service_role;
revoke all on function public.compute_customer_follow_suggestion(text) from public, anon, authenticated;
grant execute on function public.compute_customer_follow_suggestion(text) to service_role;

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

  return new;
end;
$$;

create or replace view public.customers_live
with (security_invoker = true) as
with today_ref as (
  select (timezone('Asia/Hong_Kong', now()))::date as today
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
  c.updated_at
from public.customers c
cross join today_ref t;

revoke all on public.customers_live from public, anon, authenticated;
grant select on public.customers_live to service_role;

-- Update overview stats to compute counts & filter options against live dynamic priorities.
create or replace function public.get_customer_overview_stats(p_due_cutoff date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'all', count(*),
        'ordered', count(*) filter (where total_orders > 0),
        'prospect', count(*) filter (where total_orders = 0),
        'due', count(*) filter (where next_follow_date <= p_due_cutoff and follow_priority <> '不再跟进')
      )
      from public.customers_live
    ),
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
      ), '[]'::jsonb)
    )
  )
$$;
revoke all on function public.get_customer_overview_stats(date) from public, anon, authenticated;
grant execute on function public.get_customer_overview_stats(date) to service_role;

-- Single-RTT live customer list with full-field search and multi-sort.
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
      )
  ), ordered as (
    select
      row_number() over (
        order by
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

-- Update dashboard summary dueToday count to ignore customers marked '不再跟进'.
create or replace function public.business_dashboard_summary(p_from date, p_to date, p_grain text, p_today date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with valid_orders as (
    select order_date, country, quantity, sales_amount_effective_rmb as sales, shipping_status,
      coalesce(received_amount_rmb,
        case when payment_status = '定金' then deposit_amount_rmb else sales_amount_effective_rmb end, 0) as paid,
      coalesce(waived_amount_rmb,0) as waived
    from public.orders where not is_refund_or_cancelled
  ), in_period as (
    select * from valid_orders where order_date between p_from and p_to
  ), trend as (
    select case when p_grain = 'day' then to_char(order_date,'YYYY-MM-DD') else to_char(order_date,'YYYY-MM') end as month,
      sum(sales) as sales, sum(quantity) as quantity from in_period group by 1
  ), country_sales as (
    select coalesce(nullif(country,''),'未填写') as country, sum(sales) as sales, sum(quantity) as quantity
    from in_period group by 1
  ), shipping as (
    select count(*) as count, coalesce(sum(sales),0) as sales, coalesce(sum(quantity),0) as quantity,
      count(*) filter (where paid + waived >= sales) as ready
    from valid_orders where shipping_status in ('未发货', '备货中', '部分发货')
  ), balances as (
    select count(*) as count, count(*) filter (where shipping_status in ('已发货','部分发货')) as shipped,
      coalesce(sum(sales),0) as sales, coalesce(sum(paid),0) as paid, coalesce(sum(sales - paid - waived),0) as balance
    from valid_orders where sales > paid + waived
  )
  select jsonb_build_object(
    'totalSalesRmb',(select coalesce(sum(sales),0) from in_period),
    'totalQuantity',(select coalesce(sum(quantity),0) from in_period),
    'totalOrders',(select count(*) from in_period),
    'monthlySales',coalesce((select jsonb_agg(to_jsonb(trend) order by month) from trend),'[]'::jsonb),
    'countrySales',coalesce((select jsonb_agg(to_jsonb(country_sales) order by sales desc) from country_sales),'[]'::jsonb),
    'shipping',(select to_jsonb(shipping) from shipping),
    'balances',(select to_jsonb(balances) from balances),
    'dueToday',(select count(*) from public.customers where next_follow_date <= p_today and btrim(coalesce(last_follow_result, '')) <> '不再跟进')
  )
$$;
revoke all on function public.business_dashboard_summary(date, date, text, date) from public, anon, authenticated;
grant execute on function public.business_dashboard_summary(date, date, text, date) to service_role;

-- Auto-clear active reminder when a customer is explicitly marked '不再跟进' without a new next_follow_date.
create or replace function public.save_customer_followup(
  p_customer_id uuid, p_date date, p_channel text, p_action text, p_result text,
  p_summary text, p_next_date date, p_clear_reminder boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  customer public.customers;
  v_stop_follow boolean := btrim(coalesce(p_result, '')) = '不再跟进';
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
      last_follow_result = coalesce(nullif(p_result, ''), p_action),
      next_follow_date = case
        when p_clear_reminder then null
        when p_next_date is not null then p_next_date
        when v_stop_follow then null
        else customer.next_follow_date
      end
    where id = p_customer_id;
  end if;
end $$;
revoke all on function public.save_customer_followup(uuid, date, text, text, text, text, date, boolean) from public, anon, authenticated;
grant execute on function public.save_customer_followup(uuid, date, text, text, text, text, date, boolean) to service_role;

-- Extend customer_workspace(uuid) to use customers_live and include linked showroom inquiries (#INQ).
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
    'documents', (select jsonb_agg(d order by document_date desc,id) from public.find_customer_trade_documents(p_id) d),
    'followups', (select jsonb_agg(f) from (select * from public.customer_followups
      where customer_id=p_id order by follow_date desc,created_at desc limit 100) f),
    'shares', (select jsonb_agg(s order by created_at desc,id desc) from shares s),
    'events', (select jsonb_agg(e) from (select share_id,event_type,product_sku from public.catalog_share_views
      where share_id in (select id from shares) order by created_at desc limit 1000) e),
    'inquiries', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc, q.id desc) from inquiries q), '[]'::jsonb)
  ) from cust c
$$;
revoke all on function public.customer_workspace(uuid) from public, anon, authenticated;
grant execute on function public.customer_workspace(uuid) to service_role;

-- Safe transactional profile update allowing primary contact edits without detaching historical orders/docs/shares/inquiries.
create or replace function public.update_customer_profile(
  p_customer_id uuid,
  p_name text,
  p_contact text,
  p_country text,
  p_last_follow_date date,
  p_last_follow_result text,
  p_next_follow_date date,
  p_remark text,
  p_default_buyer_name text,
  p_default_buyer_address text,
  p_default_currency text,
  p_default_incoterm text,
  p_default_payment_terms text,
  p_secondary_contacts jsonb default '[]'::jsonb,
  p_shipping_warehouse text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old public.customers;
  v_conflict public.customers;
  v_updated public.customers;
  v_clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_clean_contact text := nullif(btrim(coalesce(p_contact, '')), '');
  v_clean_country text := nullif(btrim(coalesce(p_country, '')), '');
  v_new_key text;
  v_contacts jsonb := case
    when p_secondary_contacts is not null and jsonb_typeof(p_secondary_contacts) = 'array'
      then p_secondary_contacts
    else '[]'::jsonb
  end;
begin
  if v_clean_name is null then
    raise exception '客户名不能为空';
  end if;

  select * into v_old from public.customers where id = p_customer_id for update;
  if not found then
    raise exception '客户不存在';
  end if;

  v_new_key := public.customer_match_key(v_clean_contact, v_clean_name, v_clean_country);

  if v_new_key is not null then
    select * into v_conflict
    from public.customers
    where id <> p_customer_id and customer_key = v_new_key
    limit 1;
    if found then
      raise exception '该联系方式或客户标识已被「%」占用，请前往「重复客户排查」进行合并', v_conflict.name;
    end if;
  end if;

  -- Anchor any unlinked historical orders/docs/shares/inquiries matching the previous key before changing customer_key.
  if v_old.customer_key is not null and v_new_key is distinct from v_old.customer_key then
    update public.orders o
    set customer_id = p_customer_id
    where o.customer_id is null
      and public.customer_match_key(o.contact, o.customer_name, o.country) = v_old.customer_key;

    if v_old.customer_key like 'contact:%' then
      update public.trade_documents d
      set customer_id = p_customer_id
      where d.customer_id is null
        and d.order_id is null
        and (
          public.customer_match_key(d.data #>> '{buyer,phone}', null, null) = v_old.customer_key
          or public.customer_match_key(d.data #>> '{buyer,contact}', null, null) = v_old.customer_key
        );

      update public.catalog_share_links s
      set customer_id = p_customer_id
      where s.customer_id is null
        and s.published_preset_id is null
        and public.customer_match_key(s.customer_contact, null, null) = v_old.customer_key;

      update public.catalog_inquiries q
      set customer_id = p_customer_id
      where q.customer_id is null
        and public.customer_match_key(q.customer_contact, null, null) = v_old.customer_key;
    end if;
  end if;

  update public.customers
  set
    name = v_clean_name,
    contact = v_clean_contact,
    country = v_clean_country,
    customer_key = v_new_key,
    last_follow_date = p_last_follow_date,
    last_follow_result = nullif(btrim(coalesce(p_last_follow_result, '')), ''),
    next_follow_date = p_next_follow_date,
    remark = nullif(btrim(coalesce(p_remark, '')), ''),
    default_buyer_name = nullif(btrim(coalesce(p_default_buyer_name, '')), ''),
    default_buyer_address = nullif(btrim(coalesce(p_default_buyer_address, '')), ''),
    default_currency = nullif(btrim(coalesce(p_default_currency, '')), ''),
    default_incoterm = nullif(btrim(coalesce(p_default_incoterm, '')), ''),
    default_payment_terms = nullif(btrim(coalesce(p_default_payment_terms, '')), ''),
    secondary_contacts = v_contacts,
    shipping_warehouse = nullif(btrim(coalesce(p_shipping_warehouse, '')), '')
  where id = p_customer_id
  returning * into v_updated;

  return to_jsonb(v_updated);
end;
$$;
revoke all on function public.update_customer_profile(uuid, text, text, text, date, text, date, text, text, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.update_customer_profile(uuid, text, text, text, date, text, date, text, text, text, text, text, text, jsonb, text) to service_role;

-- Extend merge_customers to also preserve source secondary_contacts, distinct source contact, and shipping_warehouse.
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

  -- Keep source primary contact as a secondary contact when it differs from target's primary contact.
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
    shipping_warehouse = v_merged_warehouse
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
