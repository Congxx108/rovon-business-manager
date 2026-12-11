alter table public.order_items
  add column catalog_snapshot jsonb,
  add constraint order_items_catalog_snapshot_shape check (
    catalog_snapshot is null or (
      jsonb_typeof(catalog_snapshot) = 'object'
      and catalog_snapshot ?& array['productId','suffix','orderCode','catalogSku']
    )
  );

-- Old editors and aggregate CSV imports must not erase detailed transactions.
create function public.protect_linked_order_totals() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (new.product_line, new.quantity, new.sales_amount_rmb)
       is distinct from (old.product_line, old.quantity, old.sales_amount_rmb)
     and current_setting('rovon.saving_catalog_order', true) is distinct from old.id::text
     and exists (select 1 from public.order_items
       where order_id = old.id and catalog_snapshot is not null) then
    raise exception '该订单含已关联货号，请在订单编辑中修改商品明细和金额';
  end if;
  return new;
end $$;
revoke all on function public.protect_linked_order_totals() from public, anon, authenticated;
grant execute on function public.protect_linked_order_totals() to service_role;
create trigger protect_linked_order_totals before update of product_line, quantity, sales_amount_rmb on public.orders
for each row execute function public.protect_linked_order_totals();

create function public.protect_linked_order_item() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_setting('rovon.saving_catalog_order', true) is distinct from old.order_id::text
      and exists (select 1 from public.orders where id = old.order_id) then
    raise exception '商品明细包含货号，请刷新订单页面后再保存';
  end if;
  return old;
end $$;
revoke all on function public.protect_linked_order_item() from public, anon, authenticated;
grant execute on function public.protect_linked_order_item() to service_role;
create trigger protect_linked_order_item before delete on public.order_items for each row
when (old.catalog_snapshot is not null) execute function public.protect_linked_order_item();

-- The business header, order number, and optional SKU snapshots commit together.
create function public.save_order_with_catalog_items(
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
        order_id, product_line, quantity, sales_amount_rmb, sort_order, catalog_snapshot
      ) values (
        saved_order.id, item.product_line, item.quantity, item.sales_amount_rmb, item.sort_order, item.catalog_snapshot
      );
    else
      update public.order_items set product_line = item.product_line, quantity = item.quantity,
        sales_amount_rmb = item.sales_amount_rmb, sort_order = item.sort_order, catalog_snapshot = item.catalog_snapshot
      where id = item.id and order_id = saved_order.id;
    end if;
  end loop;
  perform set_config('rovon.saving_catalog_order', coalesce(previous_context,''), true);
  return jsonb_build_object('id', saved_order.id, 'order_no', saved_order.order_no);
end $$;
revoke all on function public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb) to service_role;
