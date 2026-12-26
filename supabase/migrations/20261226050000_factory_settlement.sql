-- Contract balances are independent of RMB proceeds. Existing orders stay RMB-based.
alter table public.orders
  add column contract_currency text,
  add column contract_amount numeric(16,2),
  add column contract_due numeric(16,2),
  add constraint valid_contract check (
    (contract_currency is null and contract_amount is null and contract_due is null)
    or (contract_currency is not null and contract_currency ~ '^[A-Z]{3}$'
        and contract_currency not in ('CNY','RMB') and contract_amount is not null
        and contract_amount > 0 and contract_amount < 'Infinity'::numeric
        and contract_due between 0 and contract_amount and contract_due is not null
        and sales_amount_rmb > 0 and payments_tracked));
alter table public.order_payments add column contract_applied numeric(16,2);

-- Translate unpaid balances only for RMB aggregates, never for permission to ship.
create function public.contract_due_rmb(due numeric, total numeric, sales numeric)
returns numeric language sql strict immutable set search_path='' as $$
  select case when due=0 then 0 else greatest(0.01,round(sales*due/total,2)) end
$$;
revoke all on function public.contract_due_rmb(numeric,numeric,numeric) from public,anon,authenticated;
grant execute on function public.contract_due_rmb(numeric,numeric,numeric) to service_role;

create function public.apply_contract_payment() returns trigger language plpgsql set search_path='' as $$
declare currency text;
begin
  select contract_currency into currency from public.orders where id=new.order_id for update;
  if currency is null then
    if new.contract_applied is not null then raise exception '请刷新并核对合同币种'; end if;
    return new;
  end if;
  if new.payment_currency<>'RMB' and (new.foreign_amount is null or new.foreign_amount<=0) then
    raise exception '请填写外币实收金额';
  end if;
  if (case new.payment_currency when 'Naira' then 'NGN' when 'Cedis' then 'GHS' else new.payment_currency end)=currency then
    new.contract_applied:=new.foreign_amount;
  end if;
  if new.contract_applied is null or new.contract_applied<=0 or new.contract_applied>='Infinity'::numeric
     or new.amount_rmb<=0 or new.waived_rmb<>0 then
    raise exception '外币合同请核对折抵原币金额、实际到账人民币，不可直接用人民币减免';
  end if;
  return new;
end $$;
revoke all on function public.apply_contract_payment() from public,anon,authenticated;
create trigger apply_contract_payment before insert or update on public.order_payments
  for each row execute function public.apply_contract_payment();

-- A different receipt currency needs an explicitly agreed amount in contract currency.
create function public.record_cross_currency_payment(
  p_order_id uuid,p_payment_id uuid,p_payment_date date,p_type text,p_currency text,
  p_foreign numeric,p_amount numeric,p_method text,p_remark text,p_waived numeric,
  p_waiver_reason text,p_actor uuid,p_applied numeric
) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order_id and contract_currency is not null and not is_refund_or_cancelled for update;
  if not found then raise exception '未找到有效外币合同'; end if;
  if p_applied<>round(p_applied,2) or p_foreign<>round(p_foreign,2) or p_amount<>round(p_amount,2) then
    raise exception '收款金额最多两位小数';
  end if;
  if exists(select from public.order_payments where id=p_payment_id and order_id=p_order_id) then return; end if;
  insert into public.order_payments(id,order_id,payment_date,payment_type,payment_currency,foreign_amount,
    amount_rmb,rmb_payment_method,remark,waived_rmb,recorded_by,contract_applied)
  values(p_payment_id,p_order_id,p_payment_date,p_type,p_currency,p_foreign,p_amount,p_method,p_remark,p_waived,p_actor,p_applied);
  update public.orders set payments_tracked=true where id=p_order_id;
end $$;
revoke all on function public.record_cross_currency_payment(uuid,uuid,date,text,text,numeric,numeric,text,text,numeric,text,uuid,numeric) from public,anon,authenticated;
grant execute on function public.record_cross_currency_payment(uuid,uuid,date,text,text,numeric,numeric,text,text,numeric,text,uuid,numeric) to service_role;

create or replace function public.sync_order_payment_and_shipping() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  paid numeric;
  waived numeric;
  outstanding numeric;
  latest public.order_payments;
  entering_shipping boolean;
begin
  entering_shipping := new.shipping_status in ('部分发货', '已发货');
  if tg_op = 'UPDATE' then
    new.payments_tracked := new.payments_tracked or old.payments_tracked;
    entering_shipping := entering_shipping and new.shipping_status is distinct from old.shipping_status;
  end if;

  if new.payments_tracked then
    select coalesce(sum(amount_rmb), 0), coalesce(sum(waived_rmb), 0)
      into paid, waived from public.order_payments where order_id = new.id;
    select * into latest from public.order_payments
      where order_id = new.id and amount_rmb > 0
      order by payment_date desc, created_at desc, id desc limit 1;
    outstanding := greatest(0, new.sales_amount_rmb - paid - waived - new.sample_credit_applied_rmb);
    if new.contract_currency is not null then
      -- Sample credits are RMB deductions valued at the order's original conversion.
      select greatest(0,new.contract_amount-coalesce(sum(contract_applied),0)
        -round(new.sample_credit_applied_rmb*new.contract_amount/nullif(new.sales_amount_rmb,0),2))
        into outstanding from public.order_payments where order_id=new.id;
      new.contract_due:=outstanding;
    end if;
    new.received_amount_rmb := paid;
    new.waived_amount_rmb := waived;
    new.payment_status := case when outstanding = 0 then '已付全款' else '定金' end;
    new.deposit_amount_rmb := case when outstanding = 0 then 0 else paid end;
    new.payment_currency := latest.payment_currency;
    new.rmb_payment_method := latest.rmb_payment_method;
  else
    new.received_amount_rmb := null;
    new.waived_amount_rmb := null;
    outstanding := case when new.payment_status = '定金'
      then greatest(0, new.sales_amount_rmb - coalesce(new.deposit_amount_rmb, 0)) else 0 end;
  end if;

  if entering_shipping and current_setting('rovon.shipment_sync',true) is distinct from new.id::text and (outstanding > 0 or new.is_refund_or_cancelled) then
    raise exception '尾款结清后才可发货，已取消或退款订单不可发货';
  end if;
  return new;
end $$;

create or replace function public.confirm_order_shipment(
  p_order uuid,p_request uuid,p_actor text,p_data jsonb,p_lines jsonb,p_expected timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  o public.orders;
  s public.order_shipments;
  i public.order_items;
  qty int;
  available int;
  sent int:=0;
  outstanding numeric;
  opening boolean:=coalesce((p_data->>'opening')::boolean,false);
  approve boolean:=coalesce((p_data->>'approve')::boolean,false);
  reason text:=nullif(btrim(p_data->>'override_reason'),'');
  actor text:=nullif(lower(btrim(p_actor)),'');
  result uuid;
  fallback boolean;
begin
  select * into strict o from public.orders where id=p_order for update;
  select id into result from public.order_shipments where order_id=p_order and request_id=p_request;
  if found then return result; end if;
  if p_expected is not null and p_expected<>o.updated_at then raise exception '订单已变化，请刷新核对后再发货'; end if;
  if actor is null or o.is_refund_or_cancelled or o.shipping_status not in ('未发货','备货中','部分发货')
    then raise exception '订单不可发货'; end if;
  if not opening and o.shipping_status='部分发货' and not o.legacy_partial_needs_reconcile
    and not exists(select from public.order_shipments where order_id=p_order and status='confirmed') then
    raise exception '无法确认历史批次，请先核对';
  end if;
  if opening is distinct from o.legacy_partial_needs_reconcile or (opening and p_lines is null)
    then raise exception '历史已发数量待核对，必须逐款填写期初数量，不能直接发货'; end if;
  if p_lines is not null and jsonb_typeof(p_lines)<>'object' then raise exception '请按款填写实发数量'; end if;
  outstanding:=coalesce(o.contract_due,greatest(0,o.sales_amount_rmb-coalesce(o.received_amount_rmb,
    case when o.payment_status='定金' then coalesce(o.deposit_amount_rmb,0) else o.sales_amount_rmb end)
    -coalesce(o.waived_amount_rmb,0)-o.sample_credit_applied_rmb));
  if not opening and outstanding>0 then
    if not approve or reason is null or not exists(select from public.staff_roles where email=actor and role='owner')
      then raise exception '尾款结清后才可发货，例外需老板本人勾选本批放行并填写原因'; end if;
  elsif approve then
    raise exception '本批无需特批，请核对订单余额';
  end if;
  select not exists(select from public.order_items where order_id=p_order) into fallback;
  if fallback then
    if o.fulfillment_mode='production' or o.quantity<=0 then raise exception '请先补齐生产明细'; end if;
    insert into public.order_items(order_id,product_line,quantity,sales_amount_rmb,sort_order)
      values(p_order,coalesce(o.product_line,'女包'),o.quantity,o.sales_amount_rmb,0) returning * into i;
    if p_lines is not null and p_lines ? 'legacy' then
      p_lines:=(p_lines-'legacy')||jsonb_build_object(i.id::text,p_lines->'legacy');
    end if;
  end if;
  if not opening and o.fulfillment_mode='production' and not exists(
    select from public.order_items where order_id=p_order and supply_mode<>'spot')
    then raise exception '请先核对生产款及供货方式'; end if;
  s:=jsonb_populate_record(null::public.order_shipments,p_data);
  if s.attachment_id is not null and not exists(select from public.order_attachments
      where order_id=p_order and id=s.attachment_id and category='物流底单') then raise exception '请选本订单物流底单'; end if;
  if (not opening and s.shipped_date is null) or s.shipped_date>(now() at time zone 'Asia/Shanghai')::date
    then raise exception '请填写真实发货日期'; end if;
  if not opening and exists(select from public.order_shipments where order_id=p_order and status='confirmed'
    and shipped_date>s.shipped_date) then raise exception '发货日期不能早于上一有效批次'; end if;
  insert into public.order_shipments(order_id,batch_no,request_id,is_legacy_opening,prior_status,
    shipped_date,shipping_method,shipping_company,tracking_no,container_no,cartons,cbm,gross_weight_kg,
    warehouse_snapshot,shipping_remark,attachment_id,confirmed_by,override_by,override_reason,override_at)
  values(p_order,o.order_no||'-F'||(select count(*)+1 from public.order_shipments where order_id=p_order),
    p_request,opening,o.shipping_status,s.shipped_date,s.shipping_method,s.shipping_company,s.tracking_no,
    s.container_no,s.cartons,s.cbm,s.gross_weight_kg,s.warehouse_snapshot,s.shipping_remark,s.attachment_id,
    actor,case when approve then actor end,case when approve then reason end,case when approve then now() end)
  returning id into result;
  for i in select * from public.order_items where order_id=p_order order by id for update loop
    if opening and (p_lines->>i.id::text) is null then raise exception '请逐款核对已发数量，未发请填 0'; end if;
    available:=i.quantity-public.shipped_total(i.id);
    qty:=case when p_lines is null then available else coalesce((p_lines->>i.id::text)::integer,0) end;
    p_lines:=p_lines-i.id::text;
    if qty<0 or qty>available then raise exception '实发超过欠发量或数量无效'; end if;
    if qty=0 then continue; end if;
    if i.supply_mode<>'spot' and qty>coalesce(i.ready_qty,0)-i.shipped_qty
      then raise exception '生产未完工，本批不能超过剩余合格数量'; end if;
    insert into public.shipment_items(shipment_id,order_item_id,style_code,shipped_qty)
      values(result,i.id,coalesce(i.catalog_snapshot->>'orderCode',i.manual_code,i.product_line),qty);
    sent:=sent+qty;
  end loop;
  if sent=0 or (p_lines is not null and p_lines<>'{}') then raise exception '请核对本订单款号及实发数量'; end if;
  if opening and sent>=o.quantity then raise exception '历史部分发货的期初数量必须小于订单总数'; end if;
  perform public.refresh_shipment_totals(p_order);
  return result;
end $$;

create or replace function public.business_dashboard_summary(p_from date, p_to date, p_grain text, p_today date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with valid_orders as (
    select order_date, country, quantity, sales_amount_effective_rmb as sales, shipping_status, fulfillment_mode, production_stage, partial_ready, legacy_partial_needs_reconcile,
      coalesce(received_amount_rmb,
        case when payment_status = '定金' then deposit_amount_rmb else sales_amount_effective_rmb end, 0) as paid,
      coalesce(waived_amount_rmb,0) + sample_credit_applied_rmb as deductions, public.contract_due_rmb(contract_due,contract_amount,sales_amount_rmb) as fx_due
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
      count(*) filter (where coalesce(fx_due,sales-paid-deductions)<=0 and not legacy_partial_needs_reconcile and (fulfillment_mode='spot' or production_stage='已完工' or partial_ready)) as ready
    from valid_orders where shipping_status in ('未发货', '备货中', '部分发货')
  ), balances as (
    select count(*) as count, count(*) filter (where shipping_status in ('已发货','部分发货')) as shipped,
      coalesce(sum(sales),0) as sales, coalesce(sum(paid),0) as paid, coalesce(sum(coalesce(fx_due,sales - paid - deductions)),0) as balance
    from valid_orders where coalesce(fx_due,sales-paid-deductions)>0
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
    o.sales_amount_effective_rmb as sales, public.contract_due_rmb(o.contract_due,o.contract_amount,o.sales_amount_rmb) as fx_due,
    coalesce(
      o.received_amount_rmb,
      case when o.payment_status = '定金' then o.deposit_amount_rmb else o.sales_amount_effective_rmb end,
      0
    ) as paid,
    coalesce(o.waived_amount_rmb, 0) + o.sample_credit_applied_rmb as deductions
  from public.orders o
  where not o.is_refund_or_cancelled
    and (
      o.payment_status = '定金'
      or o.shipping_status in ('未发货', '备货中', '部分发货')
      or o.sales_amount_effective_rmb > coalesce(
        o.received_amount_rmb,
        case when o.payment_status = '定金' then o.deposit_amount_rmb else o.sales_amount_effective_rmb end,
        0
      ) + coalesce(o.waived_amount_rmb, 0) + o.sample_credit_applied_rmb
    )
),
order_risk as (
  select
    coalesce(ao.customer_id, c_key.id) as cid,
    round(coalesce(sum(greatest(0, coalesce(ao.fx_due,ao.sales - ao.paid - ao.deductions))), 0)::numeric, 2) as unpaid_balance_rmb,
    round(
      coalesce(
        sum(
          case
            when ao.shipping_status in ('已发货', '部分发货')
              then greatest(0, coalesce(ao.fx_due,ao.sales - ao.paid - ao.deductions))
            else 0
          end
        ),
        0
      )::numeric,
      2
    ) as shipped_unpaid_rmb,
    count(*) filter (
      where coalesce(ao.fx_due,ao.sales-ao.paid-ao.deductions)>0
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

create or replace function public.save_order_workspace(
  p_order_id uuid, p_expected_at timestamptz, p_order jsonb, p_items jsonb, p_set_links boolean,
  p_customer_id uuid, p_source_pi_id uuid, p_source_pi_revision integer, p_inquiry_id uuid, p_submission_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prior public.orders;
  current_row public.orders;
  saved jsonb;
  dispatch boolean;
  inquiry public.catalog_inquiries;
  currency text:=nullif(upper(trim(p_order->>'contract_currency')),'');
  opening numeric:=coalesce((p_order->>'opening_foreign')::numeric,0);
  proceeds numeric:=coalesce((p_order->>'opening_rmb')::numeric,0);
begin
  if p_order_id is null and p_submission_id is not null then
    perform pg_advisory_xact_lock(71007, hashtext(p_submission_id::text));
    select * into current_row from public.orders where submission_id=p_submission_id;
    if found then
      return jsonb_build_object('id',current_row.id,'order_no',current_row.order_no,'alreadyConverted',true);
    end if;
  end if;
  if p_order_id is null and (p_inquiry_id is not null or p_source_pi_id is not null) then
    for inquiry in select * from public.catalog_inquiries
      where id=p_inquiry_id or linked_pi_id=p_source_pi_id order by id for update
    loop
      if inquiry.linked_order_id is not null and not exists (
        select from public.orders where id=inquiry.linked_order_id and source_pi_id=p_source_pi_id
      ) then raise exception '该询盘已有订单，请刷新后查看原订单'; end if;
    end loop;
  end if;
  if p_order_id is not null then
    select * into prior from public.orders where id=p_order_id for update;
  end if;
  dispatch:=p_order->>'shipping_status'='已发货' and coalesce(prior.shipping_status,'未发货') in ('未发货','备货中');
  if dispatch then
    p_order:=p_order||jsonb_build_object('shipping_status',coalesce(prior.shipping_status,'未发货'));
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
  if p_order ? 'fulfillment_mode' then
    update public.orders set
      promised_delivery_date=(p_order->>'promised_delivery_date')::date,
      delivery_milestone=p_order->>'delivery_milestone', fulfillment_mode=p_order->>'fulfillment_mode',
      owner_email=p_order->>'owner_email', customization_notes=p_order->>'customization_notes',
      sample_confirmation=p_order->>'sample_confirmation',
      source_sample_id=coalesce(prior.source_sample_id,(p_order->>'source_sample_id')::uuid),
      source_sample_revision=coalesce(prior.source_sample_revision,(p_order->>'source_sample_revision')::int)
    where id=(saved->>'id')::uuid;
  end if;
  if p_order_id is null and currency is not null then
    if opening<0 or proceeds<0 or (opening>0)<>(proceeds>0) or opening<>round(opening,2)
       or proceeds<>round(proceeds,2) or (p_order->>'contract_amount')::numeric<>round((p_order->>'contract_amount')::numeric,2)
       or coalesce((p_order->>'deposit_amount_rmb')::numeric,0)>0 then
      raise exception '请同时填写合同原币实收和人民币到账，最多两位小数';
    end if;
    update public.orders set contract_currency=currency,contract_amount=(p_order->>'contract_amount')::numeric,
      payments_tracked=true where id=(saved->>'id')::uuid;
    if opening>0 then
      perform public.record_order_payment((saved->>'id')::uuid,gen_random_uuid(),(p_order->>'order_date')::date,
        case when opening>=(p_order->>'contract_amount')::numeric then '全款' else '定金' end,
        currency,opening,proceeds,null,p_order->>'payment_remark',0,null,null);
    end if;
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
  if p_order_id is null and p_source_pi_id is not null then
    update public.catalog_inquiries set linked_order_id=current_row.id,status='ordered',updated_at=now()
      where linked_pi_id=p_source_pi_id;
  end if;
  if dispatch then
    perform public.confirm_order_shipment(current_row.id,gen_random_uuid(),p_order->>'shipment_actor',
      p_order||jsonb_build_object('shipped_date',coalesce(current_row.shipping_date,(now() at time zone 'Asia/Shanghai')::date)),null);
  end if;
  return saved;
end $$;

create or replace function public.guard_batch_document() returns trigger language plpgsql security definer set search_path='' as $$
declare
  batch uuid:=(new.data->>'shipment_id')::uuid;
  s public.order_shipments;
begin
  if old.shipment_id is not null and batch is distinct from old.shipment_id then raise exception '不可更换关联批次'; end if;
  new.shipment_id:=batch;
  if new.status='void' then return new; end if;
  if batch is null then
    if new.document_type in ('ci','packing') and new.order_id is not null then
      perform 1 from public.orders where id=new.order_id for update;
      if exists(select from public.order_shipments where order_id=new.order_id and status='confirmed' and not is_legacy_opening)
        and (new.data->>'combined_order_id') is distinct from new.order_id::text then
        raise exception '已有实发批次，请从订单选择批次或明确确认整单合开';
      end if;
    end if;
    return new;
  end if;
  select * into s from public.order_shipments where id=batch for share;
  if not found or s.status<>'confirmed' or s.is_legacy_opening or new.order_id is distinct from s.order_id
    or new.document_type not in ('ci','packing') then raise exception '请核对出货批次与订单'; end if;
  if (new.data ? 'shipment_label' and new.data->>'shipment_label' is distinct from s.batch_no) then
    raise exception '批次号与发货记录不一致';
  end if;
  if jsonb_array_length(new.data->'items') is distinct from (select count(*) from public.shipment_items where shipment_id=batch)
    or exists(select from public.shipment_items l where l.shipment_id=batch and not exists(
      select from jsonb_array_elements(new.data->'items') x
      join public.order_items i on i.id=l.order_item_id
      where x->>'id'=l.order_item_id::text and (x->>'quantity')::numeric=l.shipped_qty
        and x->'catalog_snapshot'->>'productId' is not distinct from i.catalog_snapshot->>'productId'
        and x->'catalog_snapshot'->>'suffix' is not distinct from i.catalog_snapshot->>'suffix'))
    then raise exception '单据款号和数量必须匹配本批实发明细'; end if;
  return new;
end $$;
