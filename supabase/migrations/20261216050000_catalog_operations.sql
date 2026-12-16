-- Additive only. No data rewrite. Only the authenticated application server invokes these.
create function public.record_catalog_view(p_share_id uuid, p_event_id uuid, p_meta jsonb, p_password_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.catalog_share_links
  set view_count = view_count + 1, last_viewed_at = clock_timestamp()
  where id = p_share_id and revoked_at is null
    and (expires_at is null or expires_at > clock_timestamp())
    and password_hash = p_password_hash
    and (max_views = 0 or view_count < max_views);
  if not found then return false; end if;
  insert into public.catalog_share_views(id,share_id,event_type,meta)
  values (p_event_id,p_share_id,'view',coalesce(p_meta,'{}'::jsonb));
  return true;
end $$;

-- Each uploaded image has a stable client-generated ID. A replay never overwrites an edit.
create function public.insert_clearance_batch(p_items jsonb)
returns setof public.factory_products language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  current_row public.factory_products;
  serial_no numeric;
  next_sku text;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Invalid clearance batch';
  end if;
  perform pg_advisory_xact_lock(71007, 12);
  select coalesce(max(substring(sku from 7)::numeric), 0) into serial_no
  from public.factory_products where sku ~* '^ROVON-[0-9]+$';
  for item in select value from jsonb_array_elements(p_items) loop
    select * into current_row from public.factory_products where id = (item->>'id')::uuid;
    if found then
      if current_row.business_line <> 'clearance' or current_row.data->>'mainImage' is distinct from item->>'mainImage' then
        raise exception 'Clearance request id conflict';
      end if;
    else
      serial_no := serial_no + 1;
      next_sku := 'ROVON-' || lpad(serial_no::text, greatest(3,length(serial_no::text)), '0');
      insert into public.factory_products(id,business_line,sku,category,material,listed,data,created_at,updated_at)
      values((item->>'id')::uuid,'clearance',next_sku,'clearance','clearance',true,
        item || jsonb_build_object('sku', next_sku),clock_timestamp(),clock_timestamp())
      returning * into current_row;
    end if;
    return next current_row;
  end loop;
end $$;

revoke all on function public.record_catalog_view(uuid,uuid,jsonb,text), public.insert_clearance_batch(jsonb) from public, anon, authenticated;
grant execute on function public.record_catalog_view(uuid,uuid,jsonb,text), public.insert_clearance_batch(jsonb) to service_role;

-- Reuse the existing customer identity and PI matching functions.
create function public.customer_workspace(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with orders as materialized (select * from public.find_customer_orders(p_id)),
  shares as materialized (
    select id,token,short_code,title,customer_label,customer_id,customer_contact,
      max_views,view_count,revoked_at,expires_at,created_at,last_viewed_at
    from public.catalog_share_links
    where published_preset_id is null and (customer_id = p_id or
      (customer_id is null and public.customer_match_key(customer_contact,null,null) =
        (select public.customer_match_key(contact,null,null) from public.customers where id=p_id)))
    order by created_at desc,id desc limit 100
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
      where share_id in (select id from shares) order by created_at desc limit 1000) e)
  ) from public.customers c where c.id=p_id
$$;

-- Sales rankings are presentation only. Count a multi-variant purchase once per product/order.
create function public.catalog_sales_dashboard(p_today date, p_slow_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with demand as materialized (select public.get_showroom_sku_demand() d),
  wanted as (select p.* from public.factory_products p join demand on true
    where p.id::text in (select value->>'productId' from jsonb_array_elements(d->'items'))),
  sales as (
    select p.id as "productId",count(distinct i.order_id) as "orderCount",sum(i.quantity) as "totalQty"
    from public.order_items i join public.orders o on o.id=i.order_id
    join wanted p on p.id::text=i.catalog_snapshot->>'productId' or
      (nullif(i.catalog_snapshot->>'productId','') is null and upper(p.sku)=upper(i.catalog_snapshot->>'catalogSku'))
    where not o.is_refund_or_cancelled and (i.quantity>0 or i.sales_amount_rmb>0)
    group by p.id
  )
  select jsonb_build_object(
    'summary',public.factory_sales_insights_summary(p_today,p_slow_days),
    'demand',d,
    'sales',coalesce((select jsonb_agg(s) from sales s),'[]'::jsonb),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'sku',sku,'category',category,
      'material',material,'listed',listed,'title',data->>'title','variants',data->'variants',
      'status',data->>'status','deletionPending',data->'deletionPending')) from wanted),'[]'::jsonb)
  ) from demand
$$;
revoke all on function public.customer_workspace(uuid), public.catalog_sales_dashboard(date,integer) from public, anon, authenticated;
grant execute on function public.customer_workspace(uuid), public.catalog_sales_dashboard(date,integer) to service_role;

-- One snapshot for the rows, alias search, count and repeat-buyer markers.
create function public.order_list_page(p_filters jsonb, p_offset integer, p_limit integer, p_pending text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched as materialized (
    select id,order_date,created_at from public.orders o
    where (p_filters->>'country' is null or country=p_filters->>'country')
      and (p_filters->>'productLine' is null or product_line=p_filters->>'productLine')
      and (p_filters->>'shippingStatus' is null or shipping_status=p_filters->>'shippingStatus')
      and (p_filters->>'month' is null or (order_date >= (p_filters->>'month')::date and order_date < (p_filters->>'until')::date))
      and (p_filters->>'pendingShipping' is distinct from '1' or (not is_refund_or_cancelled and shipping_status=any(p_pending)))
      and (p_filters->>'pendingBalance' is distinct from '1' or (not is_refund_or_cancelled and payment_status='定金'))
      and (p_filters->>'ready' is distinct from '1' or (not is_refund_or_cancelled and payment_status='已付全款' and shipping_status=any(p_pending)))
      and (p_filters->>'shippedUnpaid' is distinct from '1' or (not is_refund_or_cancelled and payment_status='定金' and shipping_status in ('部分发货','已发货')))
      and (p_filters->>'pattern' is null or customer_name ilike p_filters->>'pattern' or contact ilike p_filters->>'pattern'
        or order_no ilike p_filters->>'pattern' or legacy_order_no ilike p_filters->>'pattern' or tracking_no ilike p_filters->>'pattern'
        or exists (select 1 from public.order_number_aliases a where a.order_id=o.id and a.order_no ilike p_filters->>'pattern'))
  ), page as (
    select * from matched order by order_date desc,created_at desc,id desc limit p_limit offset p_offset
  )
  select jsonb_build_object('rows',coalesce(jsonb_agg(o order by o.order_date desc,o.created_at desc,o.id desc),'[]'::jsonb),
    'total',(select count(*) from matched), 'repeatIds',public.get_repeat_order_ids(array_agg(o.id)))
  from page join public.orders o using(id)
$$;

-- Existing orders keep NULL. A new-form request can be retried without allocating another number.
alter table public.orders add column submission_id uuid;
create unique index orders_submission_id_key on public.orders(submission_id) where submission_id is not null;

-- Keep the existing order/PI checks and refresh both affected customer keys before commit.
create function public.save_order_workspace(
  p_order_id uuid, p_expected_at timestamptz, p_order jsonb, p_items jsonb, p_set_links boolean,
  p_customer_id uuid, p_source_pi_id uuid, p_source_pi_revision integer, p_inquiry_id uuid, p_submission_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prior public.orders;
  current_row public.orders;
  saved jsonb;
begin
  if p_order_id is null and p_submission_id is not null then
    perform pg_advisory_xact_lock(71007, hashtext(p_submission_id::text));
    select * into current_row from public.orders where submission_id=p_submission_id;
    if found then
      return jsonb_build_object('id',current_row.id,'order_no',current_row.order_no,'alreadyConverted',true);
    end if;
  end if;
  if p_order_id is not null then
    select * into prior from public.orders where id=p_order_id for update;
  end if;
  if p_set_links then
    saved := public.save_order_with_business_links(p_order_id,p_expected_at,p_order,p_items,p_customer_id,p_source_pi_id,p_source_pi_revision);
  else
    saved := public.save_order_with_catalog_items(p_order_id,p_expected_at,p_order,p_items);
  end if;
  if saved->>'alreadyConverted'='true' then return saved; end if;
  if p_order_id is null and p_submission_id is not null then
    update public.orders set submission_id=p_submission_id where id=(saved->>'id')::uuid;
  end if;
  select * into strict current_row from public.orders where id=(saved->>'id')::uuid;
  perform public.refresh_customer_stats_for_keys(
    array[public.customer_match_key(prior.contact,prior.customer_name,prior.country),
          public.customer_match_key(current_row.contact,current_row.customer_name,current_row.country)],
    array[prior.customer_id,current_row.customer_id]);
  if p_inquiry_id is not null and p_order_id is null then
    update public.catalog_inquiries set linked_order_id=current_row.id,status='ordered',updated_at=now()
      where id=p_inquiry_id;
    if not found then raise exception '来源询盘已删除，请重新核对'; end if;
  end if;
  return saved;
end $$;
revoke all on function public.order_list_page(jsonb,integer,integer,text[]),
 public.save_order_workspace(uuid,timestamptz,jsonb,jsonb,boolean,uuid,uuid,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.order_list_page(jsonb,integer,integer,text[]),
 public.save_order_workspace(uuid,timestamptz,jsonb,jsonb,boolean,uuid,uuid,integer,uuid,uuid) to service_role;

create function public.save_inquiry_pi(
  p_id uuid, p_revision integer, p_type text, p_no text, p_date date, p_order_id uuid,
  p_source_id uuid, p_data jsonb, p_customer_id uuid, p_inquiry_id uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved jsonb;
begin
  if p_type is distinct from 'pi' then raise exception '需要 PI 单据'; end if;
  if p_customer_id is null then
    saved := public.save_trade_document(p_id,p_revision,p_type,p_no,p_date,p_order_id,p_source_id,p_data);
  else
    saved := public.save_trade_document_for_customer(p_id,p_revision,p_type,p_no,p_date,p_order_id,p_source_id,p_data,p_customer_id);
  end if;
  update public.catalog_inquiries set linked_pi_id=(saved->>'id')::uuid,updated_at=now(),
    status=case when status in ('ordered','archived') then status else 'quoted' end where id=p_inquiry_id;
  if not found then raise exception '来源询盘已删除，请重新核对'; end if;
  return saved;
end $$;
revoke all on function public.save_inquiry_pi(uuid,integer,text,text,date,uuid,uuid,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.save_inquiry_pi(uuid,integer,text,text,date,uuid,uuid,jsonb,uuid,uuid) to service_role;
