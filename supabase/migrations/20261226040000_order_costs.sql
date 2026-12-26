-- Existing orders remain uncosted. No changes to sales, payments or historical documents.
alter table public.orders
  add direct_shipping_cost_rmb numeric(14,2) check (direct_shipping_cost_rmb between 0 and 999999999999.99),
  add extra_processing_cost_rmb numeric(14,2) check (extra_processing_cost_rmb between 0 and 999999999999.99),
  add other_direct_cost_rmb numeric(14,2) check (other_direct_cost_rmb between 0 and 999999999999.99),
  add cost_status text not null default '未填' check (cost_status in ('未填','估算','已核实'));
alter table public.order_items
  add unit_cost_rmb numeric(14,2) check (unit_cost_rmb between 0 and 999999999999.99);

-- Keep an estimate for quantity/price changes, never copy a cost to a replacement style.
create function public.recheck_line_cost() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if (new.manual_code,new.business_line,new.product_line,new.catalog_snapshot,new.item_description,
        new.item_customization,new.supply_mode,new.color_breakdown)
      is distinct from (old.manual_code,old.business_line,old.product_line,old.catalog_snapshot,old.item_description,
        old.item_customization,old.supply_mode,old.color_breakdown) then
      new.unit_cost_rmb:=null;
    elsif (new.quantity,new.sales_amount_rmb) is not distinct from (old.quantity,old.sales_amount_rmb) then
      return new;
    end if;
  end if;
  update public.orders set cost_status='估算'
    where id=coalesce(new.order_id,old.order_id) and cost_status='已核实';
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger recheck_line_cost before insert or update or delete on public.order_items
  for each row execute function public.recheck_line_cost();

create function public.save_order_costs(p_order uuid,p_expected timestamptz,p_costs jsonb,p_fees jsonb,p_verified boolean)
returns void language plpgsql set search_path='' as $$
declare
  o public.orders;
  total int;
  filled int;
  units bigint;
  freight numeric;
  processing numeric;
  other_fee numeric;
begin
  select * into strict o from public.orders where id=p_order for update;
  if o.updated_at is distinct from p_expected then raise exception '订单已更新，请刷新后重新核算'; end if;
  if o.is_refund_or_cancelled then raise exception '取消或退款订单不参与核算'; end if;
  if jsonb_typeof(p_costs) is distinct from 'object' or jsonb_typeof(p_fees) is distinct from 'object'
    or not (p_fees ?& array['shipping','processing','other']) then raise exception '核算数据不完整'; end if;
  if exists(select from (select value from jsonb_each_text(p_costs) union all
      select value from jsonb_each_text(p_fees)) v where value !~ '^[0-9]{1,12}([.][0-9]{1,2})?$')
    then raise exception '费用和单价须为非负金额，最多两位小数'; end if;
  freight:=(p_fees->>'shipping')::numeric;
  processing:=(p_fees->>'processing')::numeric;
  other_fee:=(p_fees->>'other')::numeric;
  select count(*),count(p_costs->>id::text),sum(quantity) into total,filled,units
    from public.order_items where order_id=p_order;
  if total=0 or units<>o.quantity or total<>(select count(*) from jsonb_object_keys(p_costs))
    or exists(select from public.order_items where order_id=p_order and not (p_costs ? id::text))
    then raise exception '订单明细不匹配，请先核对款号和数量'; end if;
  if p_verified and (filled<total or freight is null) then raise exception '请补齐成本和卖方运费后再核实'; end if;
  update public.order_items set unit_cost_rmb=(p_costs->>id::text)::numeric
    where order_id=p_order and unit_cost_rmb is distinct from (p_costs->>id::text)::numeric;
  update public.orders set direct_shipping_cost_rmb=freight,extra_processing_cost_rmb=processing,
    other_direct_cost_rmb=other_fee,cost_status=case when p_verified then '已核实'
      when filled=0 and coalesce(freight,processing,other_fee) is null then '未填' else '估算' end
    where id=p_order;
end $$;

-- Keep coverage and totals separate. SUM(null) stays null when nothing is costed.
create view public.order_contributions with (security_invoker=true) as
select o.id,to_char(o.order_date,'YYYY-MM') as month,o.cost_status,o.sales_amount_effective_rmb as sales,
  case when l.units=o.quantity and l.total=l.filled then
    o.sales_amount_effective_rmb-l.goods-o.direct_shipping_cost_rmb
      -coalesce(o.extra_processing_cost_rmb,0)-coalesce(o.other_direct_cost_rmb,0) end as contribution
from public.orders o left join (
  select order_id,count(*) total,count(unit_cost_rmb) filled,sum(quantity) units,sum(quantity*unit_cost_rmb) goods
  from public.order_items group by order_id
) l on l.order_id=o.id where not o.is_refund_or_cancelled;

create view public.monthly_contributions with (security_invoker=true) as
select month,count(*) total,count(contribution) filled,
  count(contribution) filter(where cost_status='已核实') verified,
  sum(sales) sales,sum(contribution) contribution
from public.order_contributions group by month;

create view public.monthly_style_margins with (security_invoker=true) as
select to_char(o.order_date,'YYYY-MM') as month,
  coalesce(nullif(i.catalog_snapshot->>'orderCode',''),nullif(i.manual_code,''),'未录款号 · '||i.product_line) as style,
  count(*) total,count(i.unit_cost_rmb) filled,sum(i.quantity) units,
  sum(i.sales_amount_rmb) sales,sum(i.sales_amount_rmb-i.quantity*i.unit_cost_rmb) margin
from public.orders o join public.order_items i on i.order_id=o.id
where not o.is_refund_or_cancelled group by 1,2;

revoke all on public.order_contributions,public.monthly_contributions,public.monthly_style_margins from public,anon,authenticated;
grant select on public.order_contributions,public.monthly_contributions,public.monthly_style_margins to service_role;
revoke all on function public.save_order_costs(uuid,timestamptz,jsonb,jsonb,boolean),public.recheck_line_cost() from public,anon,authenticated;
grant execute on function public.save_order_costs(uuid,timestamptz,jsonb,jsonb,boolean),public.recheck_line_cost() to service_role;
