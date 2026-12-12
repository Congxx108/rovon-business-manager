create function public.business_dashboard_summary(p_from date, p_to date, p_grain text, p_today date)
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
    'dueToday',(select count(*) from public.customers where next_follow_date <= p_today)
  )
$$;
revoke all on function public.business_dashboard_summary(date,date,text,date) from public, anon, authenticated;
grant execute on function public.business_dashboard_summary(date,date,text,date) to service_role;

create function public.factory_sales_insights_summary(p_today date, p_slow_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with eligible as (
    select i.id, i.order_id, i.quantity, i.sales_amount_rmb as sales, i.catalog_snapshot as snapshot, o.order_date,
      coalesce(c.customer_key, 'customer-id:' || c.id::text,
        public.customer_match_key(o.contact, o.customer_name, o.country)) as buyer
    from public.order_items i join public.orders o on o.id = i.order_id
    left join public.customers c on c.id = o.customer_id
    where not o.is_refund_or_cancelled
  ), lines as (
    select *, coalesce(nullif(snapshot->>'orderCode',''), nullif(snapshot->>'catalogSku',''), snapshot->>'productId') as key,
      case when (snapshot->>'referenceCny') ~ '^[0-9]{1,12}(\.[0-9]{1,8})?$'
        then nullif((snapshot->>'referenceCny')::numeric,0) end as reference
    from eligible where snapshot is not null and (quantity > 0 or sales > 0)
  ), sales as (
    select key, sum(quantity) as quantity, sum(sales) as sales, count(distinct order_id) as orders,
      count(distinct buyer) as buyers, max(order_date) as last_date,
      sum(reference * quantity) filter (where reference > 0 and quantity > 0 and sales > 0) as weighted_ref,
      sum(sales) filter (where reference > 0 and quantity > 0 and sales > 0) as weighted_sales,
      sum(quantity) filter (where reference > 0 and quantity > 0 and sales > 0) as weighted_qty
    from lines group by key
  ), identities as (
    select distinct on (key) key, snapshot from lines order by key, order_date desc, id desc
  ), repeats as (
    select key, count(*) as buyers from (
      select key, buyer from lines where buyer is not null group by key, buyer having count(distinct order_id) > 1
    ) repeat_buyers group by key
  ), top as (
    select sales.key, coalesce(snapshot->>'productId','') as "productId",
      coalesce(nullif(snapshot->>'orderCode',''), sales.key) as "orderCode",
      coalesce(nullif(snapshot->>'catalogSku',''), sales.key) as "catalogSku",
      coalesce(snapshot->>'title','') as title, coalesce(snapshot->>'category','') as category,
      coalesce(snapshot->>'specification','') as specification,
      quantity as "totalQty", round(sales.sales,2) as "totalSalesRmb", orders as "orderCount",
      sales.buyers as "buyerCount", coalesce(repeats.buyers,0) as "repeatBuyerCount",
      coalesce(round(sales.sales/nullif(quantity,0),2),0) as "avgDealPriceRmb",
      round(weighted_ref/nullif(weighted_qty,0),2) as "referenceCny",
      round((weighted_sales/nullif(weighted_ref,0)-1)*100,1) as "discountPct",
      last_date as "lastOrderDate"
    from sales join identities using (key) left join repeats using (key)
    order by sales.sales desc, quantity desc, sales.key limit 30
  ), sold_products as (
    select distinct snapshot->>'productId' as id from lines
  ), sold_codes as (
    select upper(btrim(snapshot->>'catalogSku')) as code from lines
    union select upper(btrim(snapshot->>'orderCode')) from lines
  ), slow as (
    select p.id as "productId", coalesce(nullif(btrim(p.sku),''),'未编号') as sku,
      coalesce(nullif(p.data->>'title',''),'-') as title, p.category, p.material,
      p.data->>'mainImage' as "mainImage",
      (select min(case when (variant->>'priceCny') ~ '^[0-9]{1,12}(\.[0-9]{1,8})?$'
        then nullif((variant->>'priceCny')::numeric,0) end)
        from jsonb_array_elements(case when jsonb_typeof(p.data->'variants') = 'array' then p.data->'variants' else '[]'::jsonb end) variant) as "minPriceCny",
      p_today - (p.created_at at time zone 'Asia/Hong_Kong')::date as "listedDays",
      (p.created_at at time zone 'Asia/Hong_Kong')::date as "createdDate"
    from public.factory_products p
    where p.listed and coalesce(p.data->>'deletionPending','false') <> 'true'
      and p_today - (p.created_at at time zone 'Asia/Hong_Kong')::date >= p_slow_days
      and not exists (select 1 from sold_products where id = p.id::text)
      and not exists (select 1 from sold_codes where code <> '' and code = upper(btrim(p.sku)))
    order by "listedDays" desc, p.id limit 40
  )
  select jsonb_build_object(
    'eligibleItems',(select count(*) from eligible),
    'linkedOrderItemCount',(select count(*) from eligible where snapshot is not null),
    'linkedOrderCount',(select count(distinct order_id) from lines),
    'linkedSalesRmb',(select coalesce(round(sum(sales),2),0) from lines),
    'avgRealizationPct',(select round(sum(weighted_sales)/nullif(sum(weighted_ref),0)*100,1) from sales),
    'topSkus',coalesce((select jsonb_agg(to_jsonb(top) order by "totalSalesRmb" desc, "totalQty" desc, key) from top),'[]'::jsonb),
    'slowMovingSkus',coalesce((select jsonb_agg(to_jsonb(slow) order by "listedDays" desc, "productId") from slow),'[]'::jsonb),
    'slowDaysThreshold',p_slow_days
  )
$$;
revoke all on function public.factory_sales_insights_summary(date,integer) from public, anon, authenticated;
grant execute on function public.factory_sales_insights_summary(date,integer) to service_role;
