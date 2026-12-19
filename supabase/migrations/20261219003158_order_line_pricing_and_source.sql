-- Existing items stay unchanged. NULL price means the exact line total is authoritative.
alter table public.order_items
  add column business_line text check (business_line in ('factory', 'clearance')),
  add column manual_code varchar(100),
  add column item_description varchar(240),
  add column unit_price_rmb numeric(16,2) check (unit_price_rmb >= 0),
  add constraint order_item_amount_matches_price check (
    unit_price_rmb is null or sales_amount_rmb = quantity * unit_price_rmb
  );

create or replace function public.save_order_with_catalog_items(
  p_order_id uuid, p_expected_at timestamptz, p_order jsonb, p_items jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  values_to_save public.orders;
  saved_order public.orders;
  item public.order_items;
  previous_context text := current_setting('rovon.saving_catalog_order', true);
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) < 1 then
    raise exception '请至少填写一条产品明细';
  end if;
  values_to_save := jsonb_populate_record(null::public.orders, p_order);

  if p_order_id is not null then
    select * into saved_order from public.orders where id = p_order_id for update;
    if not found then raise exception '该订单不存在'; end if;
    if p_expected_at is distinct from saved_order.updated_at then
      raise exception '订单已在其他页面更新，请重新打开后再编辑';
    end if;
    -- Aggregate CSV and pre-upgrade clients cannot silently discard new line details.
    if exists (select 1 from public.order_items where order_id = p_order_id
        and (business_line is not null or manual_code is not null or item_description is not null or unit_price_rmb is not null))
        and exists (select 1 from jsonb_array_elements(p_items) x where not (x ? 'business_line')) then
      raise exception '订单已有货源或计价明细，请在最新版订单编辑页更新，不能用汇总数据覆盖';
    end if;
    if exists (
      select 1 from jsonb_populate_recordset(null::public.order_items, p_items) incoming
      where incoming.id is not null and not exists (
        select 1 from public.order_items current_item
        where current_item.id = incoming.id and current_item.order_id = p_order_id
      )
    ) then raise exception '订单明细已变化，请重新打开订单'; end if;
  elsif exists (select 1 from jsonb_populate_recordset(null::public.order_items, p_items) x where x.id is not null) then
    raise exception '新订单不能引用已有明细标识';
  end if;

  if exists (select 1 from jsonb_populate_recordset(null::public.order_items, p_items) x
      where x.id is not null group by x.id having count(*) > 1) then
    raise exception '订单明细标识重复';
  end if;

  if p_order_id is null then
    insert into public.orders (
      order_no, order_date, customer_name, contact, country, product_line, quantity,
      sales_amount_rmb, order_status, payment_status, deposit_amount_rmb, payment_currency,
      rmb_payment_method, payment_remark, shipping_status, shipping_method, shipping_company,
      tracking_no, shipping_date, shipping_remark, is_refund_or_cancelled, remark
    ) values (
      values_to_save.order_no, values_to_save.order_date, values_to_save.customer_name,
      values_to_save.contact, values_to_save.country, values_to_save.product_line, values_to_save.quantity,
      values_to_save.sales_amount_rmb, values_to_save.order_status, values_to_save.payment_status,
      values_to_save.deposit_amount_rmb, values_to_save.payment_currency, values_to_save.rmb_payment_method,
      values_to_save.payment_remark, values_to_save.shipping_status, values_to_save.shipping_method,
      values_to_save.shipping_company, values_to_save.tracking_no, values_to_save.shipping_date,
      values_to_save.shipping_remark, values_to_save.is_refund_or_cancelled, values_to_save.remark
    ) returning * into saved_order;
  end if;

  perform set_config('rovon.saving_catalog_order', saved_order.id::text, true);
  if p_order_id is not null then
    update public.orders set
      order_no = values_to_save.order_no, order_date = values_to_save.order_date,
      customer_name = values_to_save.customer_name, contact = values_to_save.contact,
      country = values_to_save.country, product_line = values_to_save.product_line,
      quantity = values_to_save.quantity, sales_amount_rmb = values_to_save.sales_amount_rmb,
      order_status = values_to_save.order_status, payment_status = values_to_save.payment_status,
      deposit_amount_rmb = values_to_save.deposit_amount_rmb, payment_currency = values_to_save.payment_currency,
      rmb_payment_method = values_to_save.rmb_payment_method, payment_remark = values_to_save.payment_remark,
      shipping_status = values_to_save.shipping_status, shipping_method = values_to_save.shipping_method,
      shipping_company = values_to_save.shipping_company, tracking_no = values_to_save.tracking_no,
      shipping_date = values_to_save.shipping_date, shipping_remark = values_to_save.shipping_remark,
      is_refund_or_cancelled = values_to_save.is_refund_or_cancelled, remark = values_to_save.remark
    where id = p_order_id returning * into saved_order;
    delete from public.order_items current_item where current_item.order_id = p_order_id
      and not exists (select 1 from jsonb_populate_recordset(null::public.order_items, p_items) incoming
        where incoming.id = current_item.id);
  end if;
  for item in select * from jsonb_populate_recordset(null::public.order_items, p_items)
  loop
    if item.id is null then
      insert into public.order_items (
        order_id, product_line, quantity, sales_amount_rmb, sort_order, catalog_snapshot,
        business_line, manual_code, item_description, unit_price_rmb
      ) values (
        saved_order.id, item.product_line, item.quantity, item.sales_amount_rmb, item.sort_order, item.catalog_snapshot,
        item.business_line, item.manual_code, item.item_description, item.unit_price_rmb
      );
    else
      update public.order_items set product_line = item.product_line, quantity = item.quantity,
        sales_amount_rmb = item.sales_amount_rmb, sort_order = item.sort_order, catalog_snapshot = item.catalog_snapshot,
        business_line = item.business_line, manual_code = item.manual_code,
        item_description = item.item_description, unit_price_rmb = item.unit_price_rmb
      where id = item.id and order_id = saved_order.id;
    end if;
  end loop;
  perform set_config('rovon.saving_catalog_order', coalesce(previous_context,''), true);
  return jsonb_build_object('id', saved_order.id, 'order_no', saved_order.order_no);
end $$;
revoke all on function public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb) to service_role;
