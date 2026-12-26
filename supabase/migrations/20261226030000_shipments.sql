-- Phase 3. Batch mutations serialize on orders.id. No inferred legacy quantities.
alter table public.orders
  add column legacy_partial_needs_reconcile boolean not null default false,
  add column partial_ready boolean not null default false,
  drop constraint orders_shipping_method_valid,
  add constraint orders_shipping_method_valid check (shipping_method is null or shipping_method in
    ('快运','物流','自提/其他','国内货代仓','国际快递','空运','海运整柜(FCL)','海运拼箱(LCL)','国内快运物流','自提')) not valid;

-- Preserve timestamps, payment and delivery history during the one-time marker update.
do $$
begin
  lock table public.orders in access exclusive mode;
  alter table public.orders disable trigger set_orders_updated_at;
  alter table public.orders disable trigger sync_order_payment_and_shipping;
  alter table public.orders disable trigger guard_delivery;
  alter table public.orders disable trigger zz_production_guard;
  update public.orders set legacy_partial_needs_reconcile=true where shipping_status='部分发货';
  alter table public.orders enable trigger zz_production_guard;
  alter table public.orders enable trigger guard_delivery;
  alter table public.orders enable trigger sync_order_payment_and_shipping;
  alter table public.orders enable trigger set_orders_updated_at;
end $$;

create table public.order_shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  batch_no text not null, unique(order_id,batch_no),
  request_id uuid not null unique,
  status text not null default 'confirmed' check(status in ('confirmed','voided')),
  is_legacy_opening boolean not null default false,
  prior_status text not null,
  shipped_date date, shipping_method text, shipping_company text, tracking_no text,
  container_no text, cartons int check(cartons>0), cbm numeric(14,4) check(cbm>0),
  gross_weight_kg numeric(14,3) check(gross_weight_kg>0),
  warehouse_snapshot text, shipping_remark text,
  attachment_id uuid references public.order_attachments(id),
  confirmed_by text not null, confirmed_at timestamptz not null default clock_timestamp(),
  override_by text, override_reason text, override_at timestamptz,
  voided_by text, void_reason text, voided_at timestamptz,
  check(is_legacy_opening or shipped_date is not null)
);
create unique index one_active_opening on public.order_shipments(order_id)
  where is_legacy_opening and status='confirmed';
create table public.shipment_items (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.order_shipments,
  order_item_id uuid references public.order_items on delete set null,
  style_code text not null, shipped_qty int not null check(shipped_qty>0),
  unique(shipment_id,order_item_id)
);
create index shipment_item_line on public.shipment_items(order_item_id);
alter table public.trade_documents add column shipment_id uuid references public.order_shipments(id) on delete set null;
create index document_by_shipment on public.trade_documents(shipment_id) where shipment_id is not null;
alter table public.order_shipments enable row level security;
alter table public.shipment_items enable row level security;
revoke all on public.order_shipments,public.shipment_items from public,anon,authenticated,service_role;
grant select on public.order_shipments,public.shipment_items to service_role;

-- Updating shipment counters already refreshes the order once, after all lines.
drop trigger production_line_refresh on public.order_items;
create trigger production_line_refresh after insert or delete or update of quantity,ready_qty,supply_mode,order_id
  on public.order_items for each row execute function public.refresh_production_order();

-- Never derive shipped quantities from form fields. The ledger is the only source.
create function public.shipped_total(line_id uuid) returns integer
language sql stable set search_path='' as $$
  select coalesce(sum(i.shipped_qty),0)::int from public.shipment_items i
    join public.order_shipments s on s.id=i.shipment_id
    where i.order_item_id=line_id and s.status='confirmed'
$$;

create or replace function public.guard_production_line() returns trigger language plpgsql set search_path='' as $$
declare
  allocated int;
  passed int;
begin
  perform 1 from public.orders where id=coalesce(new.order_id,old.order_id) for update;
  if tg_op <> 'INSERT' then
    select coalesce(sum(allocated_qty),0),coalesce(sum(passed_qty),0) into allocated,passed
      from public.production_task_items where order_item_id=old.id;
    if allocated>0 or old.shipped_qty>0 then
      if tg_op='DELETE' then raise exception '已分配或已发货的款式不能删除'; end if;
      if (new.order_id,new.manual_code,new.product_line,new.business_line,new.catalog_snapshot,new.supply_mode)
        is distinct from (old.order_id,old.manual_code,old.product_line,old.business_line,old.catalog_snapshot,old.supply_mode)
        then raise exception '已安排生产或发货，不能更换款号、品类或供货方式'; end if;
      if new.quantity < greatest(allocated,old.shipped_qty) then raise exception '数量低于已分配或已发数，请先调整生产任务'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  new.shipped_qty:=public.shipped_total(new.id);
  new.ready_qty:=case when new.supply_mode='spot' then new.quantity else coalesce(passed,0) end;
  if new.shipped_qty>new.quantity or (new.supply_mode<>'spot' and new.shipped_qty>new.ready_qty) then
    raise exception '订购或合格数量不能低于已发数量';
  end if;
  return new;
end $$;

create or replace function public.guard_production_order() returns trigger language plpgsql set search_path='' as $$
declare
  complete boolean;
  stage_name text;
begin
  new.partial_ready:=false;
  if new.fulfillment_mode='spot' then
    if tg_op='UPDATE' and old.fulfillment_mode='production' and
       (exists(select from public.production_tasks where order_id=new.id)
        or (new.shipping_status in ('已发货','部分发货') and new.shipping_status is distinct from old.shipping_status)) then
      raise exception '已有生产任务，不能切回现货';
    end if;
    new.production_stage:=null;
    return new;
  end if;
  select bool_and(i.supply_mode='spot' or i.ready_qty is not distinct from i.quantity) and sum(i.quantity)=new.quantity
    into complete from public.order_items i where i.order_id=new.id;
  select stage into stage_name from public.production_tasks where order_id=new.id and stage<>'已完工'
    order by case stage when '暂停' then 0 when '验货/返工' then 1 else 2 end,task_no limit 1;
  new.production_stage:=case when complete and stage_name is null and
    exists(select from public.production_tasks where order_id=new.id) then '已完工'
    else coalesce(stage_name,'待排产') end;
  new.partial_ready:=exists(select from public.order_items i where i.order_id=new.id
    and (case when i.supply_mode='spot' then i.quantity else coalesce(i.ready_qty,0) end)>i.shipped_qty
    and (i.supply_mode<>'spot' or exists(select from public.order_items p where p.order_id=new.id and p.supply_mode<>'spot')));
  return new;
end $$;

create or replace function public.save_production_task(p_order uuid,p_task uuid,p_expected timestamptz,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  parent public.orders;
  prior public.production_tasks;
  t public.production_tasks;
  l public.production_task_items;
  line public.order_items;
  seen uuid[]:='{}';
  planned int;
begin
  select * into strict parent from public.orders where id=p_order for update;
  if parent.fulfillment_mode <> 'production' or parent.is_refund_or_cancelled or parent.legacy_partial_needs_reconcile or parent.shipping_status not in ('未发货','备货中','部分发货')
    then raise exception '只能安排未发齐且已核对的有效生产订单'; end if;
  if p_task is not null then
    select * into strict prior from public.production_tasks where id=p_task and order_id=p_order for update;
    if prior.updated_at is distinct from p_expected then raise exception '任务已变化，请刷新后再编辑'; end if;
  end if;
  t:=jsonb_populate_record(null::public.production_tasks,p_data);
  if t.stage='暂停' and nullif(trim(t.blocker_note),'') is null then raise exception '暂停时请填写阻塞原因'; end if;
  if t.stage='已完工' and t.material_checks<>'{}' then raise exception '请先核对缺料清单'; end if;
  if t.stage='已完工' and nullif(trim(t.blocker_note),'') is not null then raise exception '请先清除阻塞原因'; end if;
  if exists(select from unnest(t.drawing_ids) d where not exists(
    select from public.order_attachments a where a.id=d and a.order_id=p_order and a.category='生产工艺图' and a.mime_type like 'image/%'
  )) then raise exception '只能选择本订单的生产工艺图'; end if;
  insert into public.production_tasks(id,task_no,order_id,factory_name,factory_type,owner_email,planned_finish_date,
    actual_finish_date,stage,blocker_note,material_checks,packaging,craft,confirmation,drawing_ids)
  values(coalesce(p_task,gen_random_uuid()),coalesce(prior.task_no,'P'||upper(left(replace(p_order::text,'-',''),12))||'-'||
    (select count(*)+1 from public.production_tasks where order_id=p_order)),p_order,t.factory_name,t.factory_type,
    t.owner_email,t.planned_finish_date,case when t.stage='已完工' then coalesce(prior.actual_finish_date,(now() at time zone 'Asia/Shanghai')::date) end,
    t.stage,t.blocker_note,coalesce(t.material_checks,'{}'),t.packaging,t.craft,t.confirmation,coalesce(t.drawing_ids,'{}'))
  on conflict(id) do update set factory_name=excluded.factory_name,factory_type=excluded.factory_type,
    owner_email=excluded.owner_email,planned_finish_date=excluded.planned_finish_date,actual_finish_date=excluded.actual_finish_date,
    stage=excluded.stage,blocker_note=excluded.blocker_note,material_checks=excluded.material_checks,
    packaging=excluded.packaging,craft=excluded.craft,confirmation=excluded.confirmation,drawing_ids=excluded.drawing_ids,updated_at=clock_timestamp()
  returning id into p_task;
  for l in select * from jsonb_populate_recordset(null::public.production_task_items,p_data->'items') loop
    select * into strict line from public.order_items where id=l.order_item_id and order_id=p_order for update;
    if line.supply_mode='spot' or line.id=any(seen) then raise exception '请勿分配现货或重复款式'; end if;
    seen:=array_append(seen,line.id);
    select coalesce(sum(allocated_qty),0) into planned from public.production_task_items
      where order_item_id=line.id and task_id<>p_task;
    if planned+l.allocated_qty>line.quantity then raise exception '超出本款可分配数量，剩余 % 件',line.quantity-planned; end if;
    if exists(select from public.production_task_items where task_id=p_task and order_item_id=line.id
        and passed_qty+rework_qty>l.allocated_qty)
      then raise exception '不能将分配数量减至已验货数量以下'; end if;
    if l.passed_qty+l.rework_qty>l.allocated_qty then raise exception '合格与返工合计超过分配数量'; end if;
    if t.stage='已完工' and (l.passed_qty<>l.allocated_qty or l.qc_status not in ('合格','免验'))
      then raise exception '请先完成验货并核对合格数量'; end if;
    if (l.qc_status='需返工')<>(l.rework_qty>0) or (l.qc_status='合格' and l.passed_qty<>l.allocated_qty)
      then raise exception '验货状态与合格、返工数量不一致'; end if;
    insert into public.production_task_items(task_id,order_item_id,allocated_qty,task_color_breakdown,passed_qty,rework_qty,qc_status,qc_note)
    values(p_task,line.id,l.allocated_qty,nullif(trim(l.task_color_breakdown),''),l.passed_qty,l.rework_qty,l.qc_status,l.qc_note)
    on conflict(task_id,order_item_id) do update set allocated_qty=excluded.allocated_qty,task_color_breakdown=excluded.task_color_breakdown,
      passed_qty=excluded.passed_qty,rework_qty=excluded.rework_qty,qc_status=excluded.qc_status,qc_note=excluded.qc_note;
  end loop;
  if cardinality(seen)=0 then raise exception '请至少分配一款'; end if;
  if exists(select from public.production_task_items where task_id=p_task and not(order_item_id=any(seen)) and passed_qty+rework_qty>0)
    then raise exception '不能移除已有验货数量的款式'; end if;
  -- Include formerly allocated lines in the refresh even after removing them.
  select array_agg(distinct order_item_id) into seen from public.production_task_items where task_id=p_task;
  delete from public.production_task_items where task_id=p_task and order_item_id not in
    (select (v->>'order_item_id')::uuid from jsonb_array_elements(p_data->'items') v);
  update public.order_items set ready_qty=null where id=any(seen);
  return p_task;
end $$;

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

create or replace function public.import_business_orders(p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  entry jsonb;
  header jsonb;
  items jsonb;
  existing public.orders;
  result jsonb;
  dispatch boolean;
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
      if existing.legacy_partial_needs_reconcile or existing.shipping_status='已发货'
          or exists(select from public.order_shipments s where s.order_id=existing.id) then
        raise exception 'CSV 不可覆盖已发货、待核对或有发货批次的订单';
      end if;
      if existing.fulfillment_mode='production' or exists(select from public.production_tasks where production_tasks.order_id=existing.id)
        or exists(select from public.sample_credits where target_order_id=existing.id) then
        raise exception 'CSV 不可覆盖生产跟单或已有样费抵扣的订单';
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
    dispatch:=header->>'shipping_status'='已发货';
    if dispatch then header:=header||jsonb_build_object('shipping_status','未发货'); end if;
    result:=public.save_order_with_catalog_items(order_id, existing.updated_at, header, items);
    if dispatch then
      perform public.confirm_order_shipment((result->>'id')::uuid,gen_random_uuid(),entry->>'actor',
        header||jsonb_build_object('shipped_date',header->>'shipping_date'),null);
    end if;
  end loop;
  perform public.refresh_customers_from_orders();
  return jsonb_array_length(p_rows);
end $$;

create or replace view public.production_board with (security_invoker=true) as
select o.id order_id,o.order_no,o.promised_delivery_date,t.id task_id,t.task_no,t.factory_type,t.factory_name,
  coalesce(t.owner_email,o.owner_email) owner_email,coalesce(t.stage,'待排产') stage,t.planned_finish_date,
  t.blocker_note,t.material_checks,t.current_sheet_version,
  (t.stage='暂停' or t.material_checks<>'{}' or nullif(trim(t.blocker_note),'') is not null) blocked,
  (select jsonb_agg(jsonb_build_object('code',coalesce(i.catalog_snapshot->>'orderCode',i.manual_code,i.product_line),
    'allocated',l.allocated_qty,'passed',l.passed_qty,'repair',l.rework_qty,'colors',coalesce(l.task_color_breakdown,i.color_breakdown))
    order by i.sort_order) from public.production_task_items l join public.order_items i on l.order_item_id=i.id
    where l.task_id=t.id) lines
from public.orders o left join public.production_tasks t on t.order_id=o.id
where o.fulfillment_mode='production' and not o.is_refund_or_cancelled and o.shipping_status in ('未发货','备货中','部分发货');

create or replace function public.order_list_page(p_filters jsonb, p_offset integer, p_limit integer, p_pending text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched as materialized (
    select id,order_date,created_at from public.orders o
    where (p_filters->>'country' is null or country=p_filters->>'country')
      and (p_filters->>'productLine' is null or product_line=p_filters->>'productLine')
      and (p_filters->>'shippingStatus' is null or shipping_status=p_filters->>'shippingStatus')
      and (p_filters->>'month' is null or (order_date >= (p_filters->>'month')::date and order_date < (p_filters->>'until')::date))
      and (p_filters->>'pendingShipping' is distinct from '1' or (not is_refund_or_cancelled and shipping_status=any(p_pending)))
      and (p_filters->>'pendingBalance' is distinct from '1' or (not is_refund_or_cancelled and payment_status='定金'))
      and (p_filters->>'ready' is distinct from '1' or (not is_refund_or_cancelled and not legacy_partial_needs_reconcile and (fulfillment_mode='spot' or production_stage='已完工' or partial_ready) and payment_status='已付全款' and shipping_status=any(p_pending)))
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

create or replace function public.business_dashboard_summary(p_from date, p_to date, p_grain text, p_today date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with valid_orders as (
    select order_date, country, quantity, sales_amount_effective_rmb as sales, shipping_status, fulfillment_mode, production_stage, partial_ready, legacy_partial_needs_reconcile,
      coalesce(received_amount_rmb,
        case when payment_status = '定金' then deposit_amount_rmb else sales_amount_effective_rmb end, 0) as paid,
      coalesce(waived_amount_rmb,0) + sample_credit_applied_rmb as deductions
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
      count(*) filter (where paid + deductions >= sales and not legacy_partial_needs_reconcile and (fulfillment_mode='spot' or production_stage='已完工' or partial_ready)) as ready
    from valid_orders where shipping_status in ('未发货', '备货中', '部分发货')
  ), balances as (
    select count(*) as count, count(*) filter (where shipping_status in ('已发货','部分发货')) as shipped,
      coalesce(sum(sales),0) as sales, coalesce(sum(paid),0) as paid, coalesce(sum(sales - paid - deductions),0) as balance
    from valid_orders where sales > paid + deductions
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

create or replace function public.fulfillment_queue(today date) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'making',count(*) filter(where status='需修改' or (status='准备中' and r.completed_date is null)),
 'sending',count(*) filter(where status='准备中' and r.completed_date is not null),
 'feedback',count(*) filter(where status in ('已寄出','客户已收') and s.shipped_date<=today-7 and r.customer_feedback is null),
 'fees',count(*) filter(where fee_status='待收样费'),
 'orders',coalesce((select jsonb_agg(o) from (
   select id,order_no,promised_delivery_date,shipping_status,fulfillment_mode,delivery_milestone from public.orders
    where not is_refund_or_cancelled and actual_delivered_date is null and
      (promised_delivery_date is not null or (shipping_status='已发货' and (fulfillment_mode='production' or exists(select from public.order_shipments s where s.order_id=orders.id and s.status='confirmed'))))
    order by promised_delivery_date,id
 ) o),'[]'))
 from public.customer_samples s left join lateral (
   select completed_date,customer_feedback from public.sample_revisions where sample_id=s.id and revision_no=s.current_revision_no
 ) r on true
$$;


create function public.guard_shipment_header() returns trigger language plpgsql set search_path='' as $$
begin
  if current_setting('rovon.shipment_sync',true)=new.id::text then return new; end if;
  if new.legacy_partial_needs_reconcile is distinct from coalesce(old.legacy_partial_needs_reconcile,false) or
     (new.shipping_status is distinct from old.shipping_status and
       (new.shipping_status in ('已发货','部分发货') or old.shipping_status in ('已发货','部分发货'))) then
    raise exception '请通过发货批次确认发货或冲销，不可直接修改发货状态';
  end if;
  if tg_op='UPDATE' and not new.payments_tracked and old.payment_status='定金' and
      (new.payment_status<>old.payment_status or new.deposit_amount_rmb is distinct from old.deposit_amount_rmb) then
    raise exception '请通过收款台账登记尾款，不可直接更改定金或全款状态';
  end if;
  if tg_op='UPDATE' and old.shipping_status in ('部分发货','已发货') then
    if (new.shipping_method,new.shipping_company,new.tracking_no,new.shipping_date,new.shipping_remark)
        is distinct from (old.shipping_method,old.shipping_company,old.tracking_no,old.shipping_date,old.shipping_remark)
        and exists(select from public.order_shipments where order_id=old.id and status='confirmed') then
      raise exception '请通过批次管理物流信息';
    end if;
    if old.legacy_partial_needs_reconcile and new.quantity<>old.quantity then
      raise exception '历史已发数量待核对，暂不能更改订单总数';
    end if;
  end if;
  return new;
end $$;
create trigger zzz_shipment_header before insert or update on public.orders
  for each row execute function public.guard_shipment_header();

-- Internal helper. Caller owns the order lock, and has validated the batch.
create function public.refresh_shipment_totals(p_order uuid) returns void
language plpgsql set search_path='' as $$
declare
  recent public.order_shipments;
  previous text:=current_setting('rovon.shipment_sync',true);
  total int;
  sent int;
  initial text;
  pending boolean;
begin
  select * into recent from public.order_shipments
    where order_id=p_order and status='confirmed' order by confirmed_at desc,id desc limit 1;
  select prior_status into initial from public.order_shipments where order_id=p_order
    and prior_status in ('未发货','备货中') order by confirmed_at desc,id desc limit 1;
  initial:=coalesce(initial,'部分发货');
  pending:=initial='部分发货' and recent.id is null;
  update public.order_items set shipped_qty=public.shipped_total(id)
    where order_id=p_order and shipped_qty<>public.shipped_total(id);
  select sum(quantity),coalesce(sum(shipped_qty),0) into total,sent from public.order_items where order_id=p_order;
  if total is distinct from (select quantity from public.orders where id=p_order) then
    raise exception '明细数量与订单总数不符，请核对明细';
  end if;
  perform set_config('rovon.shipment_sync',p_order::text,true);
  update public.orders set
    legacy_partial_needs_reconcile=pending,
    shipping_status=case when sent=0 then initial when sent=total then '已发货' else '部分发货' end,
    shipping_method=recent.shipping_method, shipping_company=recent.shipping_company,
    tracking_no=recent.tracking_no,shipping_date=recent.shipped_date,shipping_remark=recent.shipping_remark
  where id=p_order;
  perform set_config('rovon.shipment_sync',coalesce(previous,''),true);
end $$;

create function public.confirm_order_shipment(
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
  outstanding:=greatest(0,o.sales_amount_rmb-coalesce(o.received_amount_rmb,
    case when o.payment_status='定金' then coalesce(o.deposit_amount_rmb,0) else o.sales_amount_rmb end)
    -coalesce(o.waived_amount_rmb,0)-o.sample_credit_applied_rmb);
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


create function public.void_order_shipment(p_order uuid,p_shipment uuid,p_actor text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
  s public.order_shipments;
begin
  perform 1 from public.orders where id=p_order for update;
  select * into strict s from public.order_shipments where id=p_shipment and order_id=p_order for update;
  if s.status='voided' then return; end if;
  if nullif(trim(p_reason),'') is null or nullif(trim(p_actor),'') is null then raise exception '请填写冲销原因和操作人'; end if;
  if s.is_legacy_opening and exists(select from public.order_shipments where order_id=p_order and status='confirmed' and id<>s.id)
    then raise exception '请先核对后续批次，不能单独冲销期初'; end if;
  if exists(select from public.trade_documents where shipment_id=s.id and current_version>0 and status<>'void')
    then raise exception '本批已有出具单据，请先核对并作废对应单据'; end if;
  update public.order_shipments set status='voided',void_reason=btrim(p_reason),voided_by=p_actor,voided_at=now()
    where id=s.id;
  perform public.refresh_shipment_totals(p_order);
end $$;

-- Edits may increase or reduce an ordered quantity above the shipped floor.
create function public.recheck_shipment_quantities() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  target uuid:=coalesce(new.order_id,old.order_id);
  o public.orders;
  sent integer;
begin
  select * into o from public.orders where id=target;
  if o.legacy_partial_needs_reconcile or o.shipping_status not in ('部分发货','已发货') then return null; end if;
  if not exists(select from public.order_shipments where order_id=target and status='confirmed') then return null; end if;
  select sum(shipped_qty) into sent from public.order_items where order_id=target having sum(quantity)=o.quantity;
  if sent is not null and (sent=o.quantity)<>(o.shipping_status='已发货') then
    perform public.refresh_shipment_totals(target);
  end if;
  return null;
end $$;
create trigger recheck_shipment_quantities after insert or delete or update of quantity on public.order_items
  for each row execute function public.recheck_shipment_quantities();

create function public.guard_batch_document() returns trigger language plpgsql security definer set search_path='' as $$
declare
  batch uuid:=(new.data->>'shipment_id')::uuid;
  s public.order_shipments;
begin
  if old.shipment_id is not null and batch is distinct from old.shipment_id then raise exception '不可更换关联批次'; end if;
  new.shipment_id:=batch;
  if batch is null or new.status='void' then return new; end if;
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
create trigger guard_batch_document before insert or update of data,order_id,status,shipment_id on public.trade_documents
  for each row execute function public.guard_batch_document();

create function public.remove_payment_confirmed(p_order_id uuid,p_payment_id uuid,p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  state text;
begin
  select shipping_status into strict state from public.orders where id=p_order_id for update;
  if state in ('已发货','部分发货') and p_confirm is not true then
    raise exception '订单已发货，删除收款可能产生待收尾款，请再次确认';
  end if;
  delete from public.order_payments where order_id=p_order_id and id=p_payment_id;
  if found then update public.orders set payments_tracked=true where id=p_order_id; end if;
end $$;
create or replace function public.delete_order_payment(p_order_id uuid,p_payment_id uuid)
returns void language sql security invoker set search_path='' as $$
  select public.remove_payment_confirmed(p_order_id,p_payment_id,false)
$$;
revoke delete on public.order_payments from service_role;
revoke all on function public.refresh_shipment_totals(uuid),public.recheck_shipment_quantities(),
 public.guard_shipment_header(),public.guard_batch_document(),public.shipped_total(uuid),
 public.confirm_order_shipment(uuid,uuid,text,jsonb,jsonb,timestamptz),
 public.void_order_shipment(uuid,uuid,text,text),public.remove_payment_confirmed(uuid,uuid,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.shipped_total(uuid),public.confirm_order_shipment(uuid,uuid,text,jsonb,jsonb,timestamptz),
 public.void_order_shipment(uuid,uuid,text,text),public.remove_payment_confirmed(uuid,uuid,boolean) to service_role;

create or replace function public.save_order_workspace(
  p_order_id uuid, p_expected_at timestamptz, p_order jsonb, p_items jsonb, p_set_links boolean,
  p_customer_id uuid, p_source_pi_id uuid, p_source_pi_revision integer, p_inquiry_id uuid, p_submission_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prior public.orders;
  current_row public.orders;
  saved jsonb;
  dispatch boolean;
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
  if dispatch then
    perform public.confirm_order_shipment(current_row.id,gen_random_uuid(),p_order->>'shipment_actor',
      p_order||jsonb_build_object('shipped_date',coalesce(current_row.shipping_date,(now() at time zone 'Asia/Shanghai')::date)),null);
  end if;
  return saved;
end $$;
