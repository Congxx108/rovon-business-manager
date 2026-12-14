-- Additive migration: single-RTT SQL aggregation RPC for showroom SKU demand.
-- Replaces fetching up to 5000 catalog_share_views + 500 catalog_inquiries JSONB rows into Node.js.
-- Impact on existing data: purely additive & backward compatible; service_role execute only.

create index if not exists catalog_share_views_product_click_idx
  on public.catalog_share_views (product_id)
  where event_type = 'product_click' and product_id is not null;

create or replace function public.get_showroom_sku_demand()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with active_inquiries as (
    select id, items, created_at
    from public.catalog_inquiries
    where status <> 'archived'
  ),
  inquiry_lines as (
    select
      ai.id as inquiry_id,
      ai.created_at,
      item->>'productId' as product_id,
      case
        when (item->>'qty') ~ '^[0-9]+$' then (item->>'qty')::bigint
        else 0::bigint
      end as qty
    from active_inquiries ai
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(ai.items) = 'array' then ai.items else '[]'::jsonb end
    ) as item
    where nullif(btrim(item->>'productId'), '') is not null
  ),
  inquiry_by_product as (
    select
      product_id,
      count(distinct inquiry_id)::integer as inquiry_count,
      coalesce(sum(qty), 0)::bigint as inquiry_pcs,
      max(created_at) as last_inquiry_at
    from inquiry_lines
    group by product_id
  ),
  clicks_by_product as (
    select
      product_id::text as product_id,
      count(*)::integer as product_clicks
    from public.catalog_share_views
    where event_type = 'product_click' and product_id is not null
    group by product_id
  ),
  combined as (
    select
      coalesce(i.product_id, c.product_id) as product_id,
      coalesce(i.inquiry_count, 0) as inquiry_count,
      coalesce(i.inquiry_pcs, 0) as inquiry_pcs,
      coalesce(c.product_clicks, 0) as product_clicks,
      coalesce(to_char(i.last_inquiry_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '') as last_inquiry_at
    from inquiry_by_product i
    full outer join clicks_by_product c on c.product_id = i.product_id
  )
  select jsonb_build_object(
    'totalInquiries', (select count(*)::integer from active_inquiries),
    'totalProductClicks', (select coalesce(sum(product_clicks), 0)::integer from clicks_by_product),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'productId', product_id,
        'inquiryCount', inquiry_count,
        'inquiryPcs', inquiry_pcs,
        'productClicks', product_clicks,
        'lastInquiryAt', last_inquiry_at
      ))
      from combined
    ), '[]'::jsonb)
  )
$$;

revoke all on function public.get_showroom_sku_demand() from public, anon, authenticated;
grant execute on function public.get_showroom_sku_demand() to service_role;
