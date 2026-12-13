-- Incremental performance indexes and single-RTT aggregation RPCs.
-- Purely additive & backward compatible: no existing tables or rows are modified.

create index if not exists orders_customer_match_key_idx
  on public.orders (public.customer_match_key(contact, customer_name, country))
  where not is_refund_or_cancelled;

create index if not exists orders_pending_shipping_idx
  on public.orders (order_date asc, id asc)
  where not is_refund_or_cancelled and shipping_status in ('未发货', '备货中', '部分发货');

create index if not exists orders_pending_balance_idx
  on public.orders (shipping_status, order_date asc, id asc)
  where not is_refund_or_cancelled and payment_status = '定金';

-- 1. Single-RTT order filter options (replaces full-table orders scan & avoids 1000-row cap)
create or replace function public.get_order_filter_options()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'countries', coalesce((
      select jsonb_agg(country order by country)
      from (select distinct country from public.orders where country is not null and country <> '') t
    ), '[]'::jsonb),
    'productLines', coalesce((
      select jsonb_agg(product_line order by product_line)
      from (select distinct product_line from public.orders where product_line is not null and product_line <> '') t
    ), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(month order by month desc)
      from (select distinct to_char(order_date, 'YYYY-MM') as month from public.orders where order_date is not null) t
    ), '[]'::jsonb)
  )
$$;
revoke all on function public.get_order_filter_options() from public, anon, authenticated;
grant execute on function public.get_order_filter_options() to service_role;

-- 2. Single-RTT repeat-order detection for the current page of <= 50 orders
create or replace function public.get_repeat_order_ids(p_order_ids uuid[])
returns uuid[] language sql stable security invoker set search_path = '' as $$
  with page_orders as (
    select o.id, o.order_date, o.created_at, o.customer_id,
      coalesce(c.customer_key, 'customer-id:' || c.id::text,
        public.customer_match_key(o.contact, o.customer_name, o.country)) as match_key
    from public.orders o
    left join public.customers c on c.id = o.customer_id
    where o.id = any(p_order_ids) and not o.is_refund_or_cancelled
  ), target_keys as (
    select distinct match_key from page_orders where match_key is not null
  ), target_cids as (
    select distinct id from public.customers
    where customer_key in (select match_key from target_keys)
       or ('customer-id:' || id::text) in (select match_key from target_keys)
  ), related_orders as (
    select o.id, o.order_date, o.created_at,
      coalesce(c.customer_key, 'customer-id:' || c.id::text,
        public.customer_match_key(o.contact, o.customer_name, o.country)) as match_key
    from public.orders o
    left join public.customers c on c.id = o.customer_id
    where not o.is_refund_or_cancelled
      and (
        o.customer_id in (select id from target_cids)
        or (o.customer_id is null and public.customer_match_key(o.contact, o.customer_name, o.country) in (select match_key from target_keys))
      )
  ), first_orders as (
    select distinct on (match_key) match_key, id as first_id
    from related_orders
    where match_key is not null
    order by match_key, order_date asc nulls last, created_at asc nulls last, id asc
  )
  select coalesce(array_agg(p.id), '{}'::uuid[])
  from page_orders p
  join first_orders f on f.match_key = p.match_key
  where p.id <> f.first_id
$$;
revoke all on function public.get_repeat_order_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.get_repeat_order_ids(uuid[]) to service_role;

-- 3. Single-RTT customer counts + filter options (replaces 4 COUNT(*) queries + paginated full scan)
create or replace function public.get_customer_overview_stats(p_due_cutoff date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'all', count(*),
        'ordered', count(*) filter (where total_orders > 0),
        'prospect', count(*) filter (where total_orders = 0),
        'due', count(*) filter (where next_follow_date <= p_due_cutoff)
      )
      from public.customers
    ),
    'filterOptions', jsonb_build_object(
      'followPriorities', coalesce((
        select jsonb_agg(follow_priority order by follow_priority)
        from (select distinct follow_priority from public.customers where follow_priority is not null and follow_priority <> '') t
      ), '[]'::jsonb),
      'valueLevels', coalesce((
        select jsonb_agg(customer_value_level order by customer_value_level)
        from (select distinct customer_value_level from public.customers where customer_value_level is not null and customer_value_level <> '') t
      ), '[]'::jsonb),
      'countries', coalesce((
        select jsonb_agg(country order by country)
        from (select distinct country from public.customers where country is not null and country <> '') t
      ), '[]'::jsonb)
    )
  )
$$;
revoke all on function public.get_customer_overview_stats(date) from public, anon, authenticated;
grant execute on function public.get_customer_overview_stats(date) to service_role;

-- 4. Incremental per-customer stats refresh (replaces full-table refresh_customers_from_orders on single-order writes)
create or replace function public.refresh_customer_stats_for_keys(
  p_keys text[],
  p_customer_ids uuid[] default null
)
returns integer language sql set search_path = '' as $$
  with seed_cids as (
    select distinct id
    from public.customers
    where (p_customer_ids is not null and id = any(p_customer_ids))
       or (p_keys is not null and customer_key = any(p_keys))
  ), target_keys as (
    select distinct k as match_key from unnest(coalesce(p_keys, '{}'::text[])) k where k is not null and k <> ''
    union
    select distinct coalesce(c.customer_key, 'customer-id:' || c.id::text) as match_key
    from public.customers c where c.id in (select id from seed_cids)
  ), target_cids as (
    select id from seed_cids
    union
    select c.id from public.customers c where c.customer_key in (select match_key from target_keys)
  ), valid_orders as (
    select o.*, coalesce(c.customer_key, 'customer-id:' || c.id::text,
      public.customer_match_key(o.contact, o.customer_name, o.country)) as match_key
    from public.orders o
    left join public.customers c on c.id = o.customer_id
    where not o.is_refund_or_cancelled
      and (
        o.customer_id in (select id from target_cids)
        or (o.customer_id is null and public.customer_match_key(o.contact, o.customer_name, o.country) in (select match_key from target_keys))
      )
  ), grouped as (
    select match_key,
      (array_agg(customer_name order by order_date desc, created_at desc) filter (where nullif(btrim(customer_name),'') is not null))[1] as name,
      (array_agg(contact order by order_date desc, created_at desc) filter (where nullif(btrim(contact),'') is not null))[1] as contact,
      (array_agg(country order by order_date desc, created_at desc) filter (where nullif(btrim(country),'') is not null))[1] as country,
      (array_agg(product_line order by order_date desc, created_at desc) filter (where nullif(btrim(product_line),'') is not null))[1] as product_line,
      min(order_date) as first_date, max(order_date) as last_date, count(*)::integer as order_count,
      sum(quantity)::integer as quantity_sum, sum(sales_amount_effective_rmb) as sales
    from valid_orders where match_key is not null group by match_key
  ), explicit_without_key as (
    update public.customers c set first_order_date = g.first_date, last_order_date = g.last_date,
      main_product_line = g.product_line, total_orders = g.order_count,
      total_quantity = g.quantity_sum, total_sales_rmb = g.sales
    from grouped g
    where c.id in (select id from target_cids)
      and c.customer_key is null and 'customer-id:' || c.id::text = g.match_key
    returning c.id
  ), ordinary as (
    insert into public.customers as c (
      customer_key, name, contact, country, first_order_date, last_order_date, main_product_line,
      total_orders, total_quantity, total_sales_rmb
    )
    select match_key, coalesce(name, contact, '未命名客户'), contact, country,
      first_date, last_date, product_line, order_count, quantity_sum, sales
    from grouped where match_key not like 'customer-id:%'
    on conflict (customer_key) where customer_key is not null do update set
      contact = coalesce(nullif(btrim(c.contact),''), excluded.contact),
      country = coalesce(nullif(btrim(c.country),''), excluded.country),
      first_order_date = excluded.first_order_date, last_order_date = excluded.last_order_date,
      main_product_line = excluded.main_product_line, total_orders = excluded.total_orders,
      total_quantity = excluded.total_quantity, total_sales_rmb = excluded.total_sales_rmb
    returning id
  ), zeroed as (
    update public.customers c set first_order_date = null, last_order_date = null, main_product_line = null,
      total_orders = 0, total_quantity = 0, total_sales_rmb = 0
    where c.id in (select id from target_cids)
      and (c.total_orders > 0 or c.last_order_date is not null or c.total_sales_rmb <> 0)
      and not exists (select 1 from grouped g
        where g.match_key = coalesce(c.customer_key, 'customer-id:' || c.id::text))
    returning c.id
  )
  select ((select count(*) from explicit_without_key) + (select count(*) from ordinary) +
    (select count(*) from zeroed))::integer
$$;
revoke all on function public.refresh_customer_stats_for_keys(text[], uuid[]) from public, anon, authenticated;
grant execute on function public.refresh_customer_stats_for_keys(text[], uuid[]) to service_role;
