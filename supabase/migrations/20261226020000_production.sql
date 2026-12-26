-- Phase 2. Existing orders and sales remain untouched. Tasks are written only by locked RPCs.
alter table public.orders add column production_stage text;
alter table public.order_items
  add column supply_mode text not null default 'spot' check(supply_mode in ('spot','in_house','outsourced')),
  add column color_breakdown text,
  add column item_customization text,
  add column ready_qty integer check(ready_qty between 0 and quantity),
  add column shipped_qty integer not null default 0 check(shipped_qty >= 0);

create table public.production_tasks (
  id uuid primary key default gen_random_uuid(),
  task_no text unique not null,
  order_id uuid not null references public.orders,
  factory_name text not null check(length(trim(factory_name)) between 1 and 80),
  factory_type text not null check(factory_type in ('in_house','outsourced')),
  owner_email text, planned_finish_date date, actual_finish_date date,
  stage text not null check(stage in ('待排产','备料/产前样','生产中','验货/返工','已完工','暂停')),
  blocker_note text, packaging text, craft text, confirmation text, drawing_ids uuid[] not null default '{}',
  material_checks jsonb not null default '{}' check(jsonb_typeof(material_checks)='object'),
  current_sheet_version integer not null default 0,
  updated_at timestamptz not null default now(),
  check(stage <> '暂停' or nullif(trim(blocker_note),'') is not null)
);
create index production_by_order on public.production_tasks(order_id);
create table public.production_task_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.production_tasks on delete cascade,
  order_item_id uuid not null references public.order_items,
  unique(task_id,order_item_id),
  allocated_qty integer not null check(allocated_qty > 0),
  task_color_breakdown text,
  passed_qty integer not null default 0 check(passed_qty >= 0),
  rework_qty integer not null default 0 check(rework_qty >= 0),
  qc_status text not null check(qc_status in ('免验','待验','合格','需返工')),
  qc_note text,
  check(passed_qty + rework_qty <= allocated_qty),
  check((qc_status='需返工') = (rework_qty>0)),
  check(qc_status <> '合格' or passed_qty=allocated_qty)
);
create index production_by_line on public.production_task_items(order_item_id);
create table public.production_task_versions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.production_tasks on delete cascade,
  version integer not null check(version>0), unique(task_id,version),
  snapshot jsonb not null, change_summary text not null,
  issued_by text not null, issued_at timestamptz not null default now()
);
alter table public.production_tasks enable row level security;
alter table public.production_task_items enable row level security;
alter table public.production_task_versions enable row level security;
revoke all on public.production_tasks, public.production_task_items, public.production_task_versions from public,anon,authenticated,service_role;
grant select on public.production_tasks, public.production_task_items, public.production_task_versions to service_role;

-- Serialize allocations and order edits on the order. Never trust submitted counters.
create function public.guard_production_line() returns trigger language plpgsql set search_path='' as $$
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
  new.shipped_qty:=coalesce(old.shipped_qty,0);
  new.ready_qty:=case when new.supply_mode='spot' then new.quantity else coalesce(passed,0) end;
  return new;
end $$;
create trigger production_line_guard before insert or update or delete on public.order_items
  for each row execute function public.guard_production_line();

create function public.guard_production_order() returns trigger language plpgsql set search_path='' as $$
declare
  complete boolean;
  stage_name text;
begin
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
  if new.shipping_status in ('部分发货','已发货') and
     (tg_op='INSERT' or old.shipping_status is distinct from new.shipping_status or old.fulfillment_mode<>'production'
      or exists(select from public.production_tasks where order_id=new.id)) and
     (new.production_stage<>'已完工' or new.shipping_status='部分发货' or old.shipping_status='部分发货') then
    raise exception '生产未完工或分批数量待核对，不能直接发货';
  end if;
  return new;
end $$;
create trigger zz_production_guard before insert or update on public.orders
  for each row execute function public.guard_production_order();

create function public.refresh_production_order() returns trigger language plpgsql set search_path='' as $$
begin
  update public.orders set production_stage=null where id=coalesce(new.order_id,old.order_id) and fulfillment_mode='production';
  return null;
end $$;
create trigger production_line_refresh after insert or update or delete on public.order_items
  for each row execute function public.refresh_production_order();

create function public.save_production_task(p_order uuid,p_task uuid,p_expected timestamptz,p_data jsonb)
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
  if parent.fulfillment_mode <> 'production' or parent.is_refund_or_cancelled or parent.shipping_status not in ('未发货','备货中')
    then raise exception '只能安排未发货的有效生产订单'; end if;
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


-- Only explicitly selected production fields cross the PDF boundary.
create view public.production_sheets with (security_invoker=true) as
with source as (
select t.id,o.customer_name,o.contact,o.country,jsonb_build_object(
  'task',t.task_no,'version',t.current_sheet_version+1,'order',case when o.order_no ~ '^[A-Za-z]{0,4}[0-9-]+$'
    then right(o.order_no,12) else upper(left(o.id::text,8)) end,
  'factory',t.factory_name,'finish',t.planned_finish_date,'delivery',o.promised_delivery_date,
  'craft',t.craft,'confirmation',t.confirmation,'packaging',t.packaging,
  'drawings',coalesce((select jsonb_agg(a.storage_path order by a.id) from public.order_attachments a
    where a.order_id=o.id and a.id=any(t.drawing_ids) and a.category='生产工艺图'),'[]'::jsonb),
  'items',(select jsonb_agg(jsonb_build_object(
    'code',coalesce(i.catalog_snapshot->>'orderCode',i.manual_code,i.product_line),
    'image',i.catalog_snapshot->>'imageUrl','spec',coalesce(i.catalog_snapshot->>'specification',i.item_description),
    'colors',coalesce(l.task_color_breakdown,i.color_breakdown),'qty',l.allocated_qty,'craft',i.item_customization)
    order by i.sort_order,i.id) from public.production_task_items l join public.order_items i on i.id=l.order_item_id
    where l.task_id=t.id)
) as sheet
from public.production_tasks t join public.orders o on o.id=t.order_id
), inspected as (
  select *, lower(concat_ws(' ',sheet->>'factory',sheet->>'confirmation',sheet->>'craft',sheet->>'packaging',
    (select string_agg(concat_ws(' ',i->>'code',i->>'spec',i->>'colors',i->>'craft'),' ')
      from jsonb_array_elements(sheet->'items') i))) as printed from source
)
select id,case when printed ~ '(whatsapp|@|[¥￥$€]|单价|成交价|尾款|定金|付款|收款|[0-9][ ]*元|usd|rmb|cny|[+][0-9 -]{8,})'
  or exists(select from unnest(array[customer_name,contact,country]) token
    where length(trim(token))>=3 and strpos(printed,lower(trim(token)))>0)
  then null else sheet end as sheet from inspected;

create function public.issue_production_sheet(p_task uuid,p_sheet jsonb,p_actor text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  current_sheet jsonb;
  previous jsonb;
  changes text;
  parent public.orders;
begin
  select o.* into strict parent from public.orders o join public.production_tasks t on o.id=t.order_id
    where t.id=p_task for update of o;
  if parent.is_refund_or_cancelled then raise exception '已取消订单不能下发'; end if;
  select sheet into strict current_sheet from public.production_sheets where id=p_task;
  if current_sheet is null then raise exception '生产资料含疑似客户信息或价格'; end if;
  if current_sheet is distinct from p_sheet then raise exception '生产资料已变化，请刷新后重新核对'; end if;
  select snapshot into previous from public.production_task_versions where task_id=p_task order by version desc limit 1;
  select string_agg(label,'、') into changes from (values
    ('items','款式与工艺'),('craft','整单工艺'),('factory','生产单位'),('finish','完工日'),
    ('confirmation','确认依据'),('drawings','工艺图'),('delivery','交期'),('packaging','包装'),('order','订单短号')
  ) as fields(k,label) where previous->k is distinct from current_sheet->k;
  insert into public.production_task_versions(task_id,version,snapshot,change_summary,issued_by)
    values(p_task,(current_sheet->>'version')::int,current_sheet,
      case when previous is null then '首次下发' else coalesce(changes,'原样重发') end,p_actor);
  update public.production_tasks set current_sheet_version=current_sheet_version+1 where id=p_task;
  return (current_sheet->>'version')::int;
end $$;

create function public.protect_production_drawing() returns trigger language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=old.order_id for update;
  if exists(select from public.production_tasks t where t.order_id=old.order_id and (old.id=any(t.drawing_ids)
    or exists(select from public.production_task_versions v where v.task_id=t.id and v.snapshot->'drawings' ? old.storage_path)))
    then raise exception '工艺图已被生产任务或历史生产单引用'; end if;
  return old;
end $$;
create trigger protect_production_drawing before delete on public.order_attachments for each row
  when(old.category='生产工艺图') execute function public.protect_production_drawing();

revoke all on public.production_sheets from public,anon,authenticated;
grant select on public.production_sheets to service_role;
revoke all on function public.guard_production_line(),public.guard_production_order(),public.refresh_production_order(),
  public.protect_production_drawing(),public.save_production_task(uuid,uuid,timestamptz,jsonb),
  public.issue_production_sheet(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.save_production_task(uuid,uuid,timestamptz,jsonb), public.issue_production_sheet(uuid,jsonb,text) to service_role;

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
    if exists(select from public.order_items where order_id=p_order_id and
        (supply_mode<>'spot' or color_breakdown is not null or item_customization is not null))
      and exists(select from jsonb_array_elements(p_items) x where not (x ? 'supply_mode'))
      then raise exception '订单已有生产资料，请刷新订单编辑页后再保存'; end if;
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
        business_line, manual_code, item_description, unit_price_rmb, supply_mode, color_breakdown, item_customization
      ) values (
        saved_order.id, item.product_line, item.quantity, item.sales_amount_rmb, item.sort_order, item.catalog_snapshot,
        item.business_line, item.manual_code, item.item_description, item.unit_price_rmb, coalesce(item.supply_mode,'spot'), item.color_breakdown, item.item_customization
      );
    else
      update public.order_items set product_line = item.product_line, quantity = item.quantity,
        sales_amount_rmb = item.sales_amount_rmb, sort_order = item.sort_order, catalog_snapshot = item.catalog_snapshot,
        business_line = item.business_line, manual_code = item.manual_code,
        item_description = item.item_description, unit_price_rmb = item.unit_price_rmb,
        supply_mode = coalesce(item.supply_mode,supply_mode), color_breakdown=item.color_breakdown, item_customization=item.item_customization
      where id = item.id and order_id = saved_order.id;
    end if;
  end loop;
  perform set_config('rovon.saving_catalog_order', coalesce(previous_context,''), true);
  return jsonb_build_object('id', saved_order.id, 'order_no', saved_order.order_no);
end $$;

create or replace function public.import_business_orders(p_rows jsonb)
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
    perform public.save_order_with_catalog_items(order_id, existing.updated_at, header, items);
  end loop;
  perform public.refresh_customers_from_orders();
  return jsonb_array_length(p_rows);
end $$;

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
      and (p_filters->>'ready' is distinct from '1' or (not is_refund_or_cancelled and (fulfillment_mode='spot' or production_stage='已完工') and payment_status='已付全款' and shipping_status=any(p_pending)))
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
    select order_date, country, quantity, sales_amount_effective_rmb as sales, shipping_status, fulfillment_mode, production_stage,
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
      count(*) filter (where paid + deductions >= sales and (fulfillment_mode='spot' or production_stage='已完工')) as ready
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


create view public.production_board with (security_invoker=true) as
select o.id order_id,o.order_no,o.promised_delivery_date,t.id task_id,t.task_no,t.factory_type,t.factory_name,
  coalesce(t.owner_email,o.owner_email) owner_email,coalesce(t.stage,'待排产') stage,t.planned_finish_date,
  t.blocker_note,t.material_checks,t.current_sheet_version,
  (t.stage='暂停' or t.material_checks<>'{}' or nullif(trim(t.blocker_note),'') is not null) blocked,
  (select jsonb_agg(jsonb_build_object('code',coalesce(i.catalog_snapshot->>'orderCode',i.manual_code,i.product_line),
    'allocated',l.allocated_qty,'passed',l.passed_qty,'repair',l.rework_qty,'colors',coalesce(l.task_color_breakdown,i.color_breakdown))
    order by i.sort_order) from public.production_task_items l join public.order_items i on l.order_item_id=i.id
    where l.task_id=t.id) lines
from public.orders o left join public.production_tasks t on t.order_id=o.id
where o.fulfillment_mode='production' and not o.is_refund_or_cancelled and o.shipping_status in ('未发货','备货中');
revoke all on public.production_board from public,anon,authenticated;
grant select on public.production_board to service_role;
