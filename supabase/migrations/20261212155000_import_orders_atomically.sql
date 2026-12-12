create function public.import_business_orders(p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  entry jsonb;
  header jsonb;
  items jsonb;
  existing public.orders;
  order_id uuid;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'CSV 订单格式不正确'; end if;
  for entry in select value from jsonb_array_elements(p_rows) order by value->>'id' nulls last
  loop
    header := entry->'order';
    order_id := (entry->>'id')::uuid;
    existing := null;
    if order_id is not null then
      select * into existing from public.orders where id = order_id for update;
      if not found or existing.order_no is distinct from header->>'order_no' then
        raise exception '已有订单发生变更，请重新预览 CSV';
      end if;
      if exists (select 1 from public.order_items i where i.order_id = existing.id and i.catalog_snapshot is not null) then
        raise exception 'CSV 中有已关联货号的订单，请在订单编辑中更新明细';
      end if;
      header := header || jsonb_build_object(
        'payment_status', existing.payment_status, 'deposit_amount_rmb', existing.deposit_amount_rmb,
        'payment_currency', existing.payment_currency, 'rmb_payment_method', existing.rmb_payment_method,
        'payment_remark', existing.payment_remark, 'order_status', existing.order_status,
        'is_refund_or_cancelled', existing.is_refund_or_cancelled
      );
    end if;
    items := jsonb_build_array(jsonb_build_object(
      'product_line', coalesce(header->>'product_line','女包'), 'quantity', header->'quantity',
      'sales_amount_rmb', header->'sales_amount_rmb', 'sort_order', 0
    ));
    perform public.save_order_with_catalog_items(order_id, existing.updated_at, header, items);
  end loop;
  perform public.refresh_customers_from_orders();
  return jsonb_array_length(p_rows);
end $$;

revoke all on function public.import_business_orders(jsonb) from public, anon, authenticated;
grant execute on function public.import_business_orders(jsonb) to service_role;
