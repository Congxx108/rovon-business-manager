-- No inferred historical receipts, no rewrite of sales or CRM statistics.
create table public.staff_roles (
 email text primary key check(email=lower(trim(email))), role text not null check(role in ('owner','assistant')), display_name text
);
create sequence public.sample_serial;
grant usage on sequence public.sample_serial to service_role;
alter table public.customer_samples
 add sample_no text unique, add catalog_snapshot jsonb,
 add express_fee_rmb numeric(12,2) not null default 0 check(express_fee_rmb>=0),
 add fee_currency text default 'RMB', add foreign_amount numeric(14,2) check(foreign_amount>=0),
 add deductible_policy text not null default '不抵扣' check(deductible_policy in ('免费','不抵扣','可抵扣')),
 add deductible_limit_rmb numeric(12,2) not null default 0 check(deductible_limit_rmb>=0),
 add current_revision_no int not null default 0, add promised_ship_date date, add owner_email text;
alter table public.customer_samples alter sample_no set default
 ('S'||to_char(now() at time zone 'Asia/Shanghai','YYMM')||'-'||to_char(nextval('public.sample_serial'),'FM999999999000'));

create table public.sample_revisions (
 id uuid primary key default gen_random_uuid(), sample_id uuid not null references public.customer_samples on delete cascade,
 revision_no int not null check(revision_no>0), changes_summary text, factory_name text, completed_date date,
 courier text, tracking_no text, shipped_date date, received_date date, customer_feedback text,
 status text not null, confirmed_at timestamptz, confirmed_evidence text, attachments jsonb not null default '[]',
 unique(sample_id,revision_no), check(received_date>=shipped_date)
);
alter table public.trade_documents add document_purpose text not null default 'bulk' check(document_purpose in ('bulk','sample')),
 add sample_id uuid references public.customer_samples;
alter table public.orders
 add fulfillment_mode text not null default 'spot' check(fulfillment_mode in ('spot','production')),
 add promised_delivery_date date, add original_promised_date date,
 add delivery_milestone text not null default '交国内货代仓' check(delivery_milestone in ('交国内货代仓','装船(FOB)','工厂交货(EXW)','国际快递发出')),
 add actual_delivered_date date, add delivery_confirmed_at timestamptz,
 add source_sample_id uuid, add source_sample_revision int,
 add foreign key(source_sample_id,source_sample_revision) references public.sample_revisions(sample_id,revision_no) match full,
 add customization_notes text, add sample_confirmation text, add owner_email text,
 add sample_credit_applied_rmb numeric(14,2) not null default 0 check(sample_credit_applied_rmb>=0);
create index open_delivery_dates on public.orders(promised_delivery_date) where actual_delivered_date is null and not is_refund_or_cancelled;

alter table public.customer_samples add unique(id,customer_id);
create table public.sample_credits (
 id uuid primary key default gen_random_uuid(), sample_id uuid not null, customer_id uuid not null,
 foreign key(sample_id,customer_id) references public.customer_samples(id,customer_id) on update cascade,
 entry_type text not null check(entry_type in ('receipt','refund','order_offset','quote_discount','reversal')),
 currency text not null default 'RMB', foreign_amount numeric(14,2) check(foreign_amount>0),
 amount_rmb numeric(14,2) not null check(amount_rmb>0 and amount_rmb<'Infinity'),
 target_order_id uuid references public.orders, reversal_of uuid unique references public.sample_credits,
 recorded_by text not null, remark text, created_at timestamptz not null default now(),
 check((entry_type in ('order_offset','quote_discount','reversal'))=(target_order_id is not null)),
 check((entry_type='reversal')=(reversal_of is not null))
);
create index sample_credits_history on public.sample_credits(sample_id,created_at);
create index sample_order_offsets on public.sample_credits(target_order_id);
alter table public.staff_roles enable row level security;
alter table public.sample_revisions enable row level security;
alter table public.sample_credits enable row level security;
revoke all on public.staff_roles,public.sample_revisions,public.sample_credits from public,anon,authenticated,service_role;
grant select,insert,update on public.staff_roles,public.sample_revisions to service_role;
grant select,insert on public.sample_credits to service_role;

create view public.sample_funds with (security_invoker=true) as
with totals as (
 select sample_id,
 sum(case entry_type when 'receipt' then amount_rmb when 'refund' then -amount_rmb else 0 end) as net,
 sum(case when entry_type in ('order_offset','quote_discount') then amount_rmb when entry_type='reversal' then -amount_rmb else 0 end) as used
 from public.sample_credits group by sample_id
)
select s.id,coalesce(net,0) as net,coalesce(used,0) as used,
 least(coalesce(net,0),case when deductible_policy='可抵扣' then deductible_limit_rmb else 0 end)-coalesce(used,0) as available
from public.customer_samples s left join totals on sample_id=s.id;
revoke all on public.sample_funds from public,anon,authenticated;
grant select on public.sample_funds to service_role;

create function public.post_sample_credit() returns trigger language plpgsql set search_path='' as $$
declare
 s public.customer_samples;
 o public.orders;
 original public.sample_credits;
 cash numeric;
begin
 select * into strict s from public.customer_samples where id=new.sample_id for update;
 if new.entry_type='reversal' then
   select * into strict original from public.sample_credits where id=new.reversal_of and sample_id=s.id
     and target_order_id=new.target_order_id and amount_rmb=new.amount_rmb and entry_type in ('order_offset','quote_discount');
 end if;
 if new.target_order_id is not null then
   select * into strict o from public.orders where id=new.target_order_id for update;
   if new.entry_type='reversal' then
     if not o.is_refund_or_cancelled then raise exception '仅取消或退款订单可释放'; end if;
   elsif o.customer_id is distinct from s.customer_id or o.is_refund_or_cancelled or s.status<>'确认满意' then
     raise exception '请核对样品确认状态、客户及目标订单';
   end if;
   if new.entry_type='order_offset' then
     cash:=coalesce(o.received_amount_rmb,case when o.payment_status='定金' then coalesce(o.deposit_amount_rmb,0) else o.sales_amount_rmb end);
     if new.amount_rmb>o.sales_amount_rmb-cash-coalesce(o.waived_amount_rmb,0)-o.sample_credit_applied_rmb then
       raise exception '抵扣超过订单应收余额';
     end if;
     if not o.payments_tracked and cash>0 then
       insert into public.order_payments(order_id,payment_date,payment_type,payment_currency,amount_rmb,rmb_payment_method,remark)
       values(o.id,o.order_date,'定金',coalesce(o.payment_currency,'RMB'),cash,o.rmb_payment_method,'原付款汇总转入');
     end if;
   end if;
   if coalesce(original.entry_type,new.entry_type)='order_offset' then
     update public.orders set payments_tracked=true,
       sample_credit_applied_rmb=sample_credit_applied_rmb+case when new.entry_type='reversal' then -new.amount_rmb else new.amount_rmb end
       where id=o.id;
   end if;
 end if;
 update public.customer_samples set fee_status=fee_status where id=s.id;
 return new;
end $$;
create trigger post_sample_credit after insert on public.sample_credits for each row execute function public.post_sample_credit();

create function public.check_sample_funds() returns trigger language plpgsql set search_path='' as $$
declare f public.sample_funds;
begin
 select * into f from public.sample_funds where id=new.id;
 if f.net<0 or f.net>new.sample_fee_rmb or f.used>least(f.net,case when new.deductible_policy='可抵扣' then new.deductible_limit_rmb else 0 end) then
   raise exception '请核对实收、退款和抵扣上限，快递费不能抵扣';
 end if;
 if exists(select from public.sample_credits where sample_id=new.id) or new.current_revision_no>0 then
   new.fee_status:=case when new.sample_fee_rmb=0 then '免费样' when f.net<new.sample_fee_rmb then '待收样费'
     when f.used>0 then '已抵扣货款' else '已收样费' end;
 end if;
 return new;
end $$;
create trigger check_sample_funds before update on public.customer_samples for each row execute function public.check_sample_funds();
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

  if entering_shipping and (outstanding > 0 or new.is_refund_or_cancelled) then
    raise exception '尾款结清后才可发货，已取消或退款订单不可发货';
  end if;
  return new;
end $$;
create or replace function public.record_order_payment(
  p_order_id uuid, p_payment_id uuid, p_payment_date date, p_type text, p_currency text,
  p_foreign numeric, p_amount numeric, p_method text, p_remark text,
  p_waived numeric, p_waiver_reason text, p_actor uuid
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  current_order public.orders;
  opening_balance numeric;
  remaining numeric;
begin
  select * into current_order from public.orders where id = p_order_id for update;
  if not found or current_order.is_refund_or_cancelled then
    raise exception '订单不存在，或已取消/退款';
  end if;
  if exists (select 1 from public.order_payments where id = p_payment_id and order_id = p_order_id) then
    return;
  end if;
  if p_amount is null or p_waived is null or p_amount < 0 or p_waived < 0
      or p_amount + p_waived <= 0 or p_amount <> round(p_amount, 2) or p_waived <> round(p_waived, 2) then
    raise exception '请填写实际到账金额或减免金额，最多两位小数';
  end if;

  if not current_order.payments_tracked then
    opening_balance := case when current_order.payment_status = '定金' then coalesce(current_order.deposit_amount_rmb, 0)
      else current_order.sales_amount_rmb end;
    if opening_balance > 0 then
      insert into public.order_payments (
        order_id, payment_date, payment_type, payment_currency, amount_rmb, rmb_payment_method, remark
      ) values (
        p_order_id, current_order.order_date, case when current_order.payment_status = '定金' then '定金' else '全款' end,
        coalesce(current_order.payment_currency, 'RMB'), opening_balance, current_order.rmb_payment_method,
        '原付款汇总转入' || coalesce('：' || current_order.payment_remark, '')
      );
    end if;
  end if;

  select current_order.sales_amount_rmb - current_order.sample_credit_applied_rmb - coalesce(sum(amount_rmb + waived_rmb), 0) - p_amount
    into remaining from public.order_payments where order_id = p_order_id;
  if p_waived > 0 and (p_waived > remaining or nullif(btrim(p_waiver_reason), '') is null or p_actor is null) then
    raise exception '减免须填写原因，金额不得超过本次收款后的应收余额';
  end if;

  insert into public.order_payments (
    id, order_id, payment_date, payment_type, payment_currency, foreign_amount,
    amount_rmb, rmb_payment_method, remark, waived_rmb, waiver_reason, recorded_by
  ) values (
    p_payment_id, p_order_id, p_payment_date, p_type, p_currency, p_foreign, p_amount,
    p_method, p_remark, p_waived, nullif(btrim(p_waiver_reason), ''), p_actor
  );
  update public.orders set payments_tracked = true where id = p_order_id;
end $$;
create or replace function public.business_dashboard_summary(p_from date, p_to date, p_grain text, p_today date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with valid_orders as (
    select order_date, country, quantity, sales_amount_effective_rmb as sales, shipping_status,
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
      count(*) filter (where paid + deductions >= sales) as ready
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
    o.sales_amount_effective_rmb as sales,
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
    round(coalesce(sum(greatest(0, ao.sales - ao.paid - ao.deductions)), 0)::numeric, 2) as unpaid_balance_rmb,
    round(
      coalesce(
        sum(
          case
            when ao.shipping_status in ('已发货', '部分发货')
              then greatest(0, ao.sales - ao.paid - ao.deductions)
            else 0
          end
        ),
        0
      )::numeric,
      2
    ) as shipped_unpaid_rmb,
    count(*) filter (
      where ao.sales > ao.paid + ao.deductions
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
  return saved;
end $$;

-- Legacy DELETE still works for records without a revision; archives retain private evidence.
create function public.protect_sample_history() returns trigger language plpgsql set search_path='' as $$
begin
 if old.current_revision_no>0 then raise exception '样品已有改版历史，请改为归档'; end if;
 return old;
end $$;
create trigger protect_sample_history before delete on public.customer_samples for each row execute function public.protect_sample_history();
revoke all on function public.protect_sample_history() from public,anon,authenticated;

create function public.guard_delivery() returns trigger language plpgsql set search_path='' as $$
begin
 if new.sample_credit_applied_rmb is distinct from coalesce(old.sample_credit_applied_rmb,0)
    and new.sample_credit_applied_rmb is distinct from (
      select coalesce(sum(e.amount_rmb),0) from public.sample_credits e
      where e.target_order_id=new.id and e.entry_type='order_offset'
      and not exists(select from public.sample_credits rev where rev.reversal_of=e.id)
    ) then raise exception '样费抵扣必须与流水一致'; end if;
 if new.source_pi_id is not null and exists(select from public.trade_documents where id=new.source_pi_id and document_purpose='sample') then
   raise exception '样品 PI 不可转正式订单';
 end if;
 if new.source_sample_id is not null and new.source_sample_id is distinct from old.source_sample_id and not exists(
   select from public.customer_samples s join public.sample_revisions r on r.sample_id=s.id
   where s.id=new.source_sample_id and s.customer_id=new.customer_id and r.revision_no=new.source_sample_revision
     and r.status='确认满意' and r.confirmed_at is not null
 ) then raise exception '来源样品未确认或客户不匹配'; end if;
 new.original_promised_date:=coalesce(old.original_promised_date,new.promised_delivery_date);
 if new.shipping_status is distinct from '已发货' then
   new.actual_delivered_date:=null;
 elsif new.delivery_milestone in ('工厂交货(EXW)','国际快递发出') then
   new.actual_delivered_date:=new.shipping_date;
 elsif new.delivery_milestone is distinct from old.delivery_milestone then
   new.actual_delivered_date:=null;
 end if;
 if new.actual_delivered_date<new.shipping_date then raise exception '交付日不能早于发货日'; end if;
 new.delivery_confirmed_at:=case when new.actual_delivered_date is null then null
   when new.actual_delivered_date is distinct from old.actual_delivered_date then now() else old.delivery_confirmed_at end;
 return new;
end $$;
create trigger guard_delivery before insert or update on public.orders for each row execute function public.guard_delivery();

create function public.sync_pi_purpose() returns trigger language plpgsql set search_path='' as $$
begin
 if new.document_type='pi' then
   if old.document_purpose='sample' and coalesce(new.data->>'document_purpose','bulk')<>'sample' then
     raise exception '样品 PI 用途不可更改';
   end if;
   new.document_purpose:=coalesce(new.data->>'document_purpose',new.document_purpose);
   new.sample_id:=coalesce((new.data->>'source_sample_id')::uuid,new.sample_id);

   if new.document_purpose='sample' and (new.order_id is not null or exists(select from public.orders where source_pi_id=new.id)) then
     raise exception '样品 PI 不能关联正式订单';
   end if;
 end if;
 return new;
end $$;
create trigger sync_pi_purpose before insert or update on public.trade_documents for each row execute function public.sync_pi_purpose();

create function public.save_sample_revision(p jsonb) returns uuid language plpgsql set search_path='' as $$
declare
 s public.customer_samples:=jsonb_populate_record(null::public.customer_samples,p);
 prev public.customer_samples;
 result jsonb;
 n int;
begin
 perform 1 from public.customers where id=s.customer_id for update;
 if s.id is not null then
   select * into strict prev from public.customer_samples where id=s.id and customer_id=s.customer_id for update;
   if prev.updated_at is distinct from s.updated_at then raise exception '样品已更新，请刷新后再试'; end if;
 end if;
 n:=greatest(1,coalesce(prev.current_revision_no,0)+case when p->>'next'='on' then 1 else 0 end);
 if s.status='确认满意' and nullif(trim(p->>'confirmed_evidence'),'') is null then raise exception '请填写客户确认依据'; end if;
 if n=prev.current_revision_no and exists(select from public.sample_revisions where sample_id=s.id and revision_no=n and status='确认满意'
   and (s.status not in ('确认满意','已取消') or confirmed_evidence is distinct from p->>'confirmed_evidence' or changes_summary is distinct from p->>'changes_summary'
   or s.catalog_snapshot is distinct from prev.catalog_snapshot or s.sku_summary<>prev.sku_summary)) then
   raise exception '已确认版本的规格和依据需通过新增改版调整';
 end if;
 if s.deductible_policy='免费' and s.sample_fee_rmb>0 then raise exception '收费样请选择抵扣约定'; end if;
 if s.linked_pi_id is not null and not exists(select from public.trade_documents where id=s.linked_pi_id and customer_id=s.customer_id and document_type='pi') then
   raise exception '关联 PI 与客户不符';
 end if;
 result:=public.save_customer_sample(s.customer_id,s.id,s.sample_type,s.sku_summary,s.quantity,s.sample_fee_rmb,
   '免费样',s.status,s.courier,s.tracking_no,s.shipped_date,s.received_date,s.linked_pi_id,s.notes,(p->>'auto_reminder_days')::int);
 s.id:=(result#>>'{sample,id}')::uuid;
 update public.customer_samples set current_revision_no=n,fee_currency=s.fee_currency,foreign_amount=s.foreign_amount,
   express_fee_rmb=s.express_fee_rmb,deductible_policy=s.deductible_policy,deductible_limit_rmb=s.deductible_limit_rmb,
   promised_ship_date=s.promised_ship_date,owner_email=s.owner_email,catalog_snapshot=s.catalog_snapshot,
   sample_no=coalesce(sample_no,'S-'||left(s.id::text,8)) where id=s.id;
 insert into public.sample_revisions as r(sample_id,revision_no,changes_summary,factory_name,completed_date,courier,tracking_no,
    shipped_date,received_date,customer_feedback,status,confirmed_at,confirmed_evidence)
 values(s.id,n,p->>'changes_summary',p->>'factory_name',(p->>'completed_date')::date,s.courier,s.tracking_no,
    (result#>>'{sample,shipped_date}')::date,(result#>>'{sample,received_date}')::date,p->>'customer_feedback',s.status,
    case when s.status='确认满意' then now() end,p->>'confirmed_evidence')
 on conflict(sample_id,revision_no) do update set changes_summary=excluded.changes_summary,factory_name=excluded.factory_name,
   completed_date=excluded.completed_date,courier=excluded.courier,tracking_no=excluded.tracking_no,
   shipped_date=excluded.shipped_date,received_date=excluded.received_date,customer_feedback=excluded.customer_feedback,
   status=excluded.status,confirmed_at=case when excluded.confirmed_at is not null then coalesce(r.confirmed_at,now()) end,
   confirmed_evidence=excluded.confirmed_evidence;
 return s.id;
end $$;

revoke all on function public.save_sample_revision(jsonb),public.guard_delivery(),public.sync_pi_purpose(),public.post_sample_credit(),public.check_sample_funds() from public,anon,authenticated;
grant execute on function public.save_sample_revision(jsonb),public.guard_delivery(),public.sync_pi_purpose(),public.post_sample_credit(),public.check_sample_funds() to service_role;

create view public.sample_workspace with (security_invoker=true) as
 select s.*,c.name as customer_name,c.country,f.net,f.used,f.available,
 coalesce((select jsonb_agg(r order by revision_no desc) from public.sample_revisions r where r.sample_id=s.id),'[]') revisions,
 coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('order_no',o.order_no,'cancelled',o.is_refund_or_cancelled) order by e.created_at desc)
   from public.sample_credits e left join public.orders o on o.id=e.target_order_id where e.sample_id=s.id),'[]') credits
 from public.customer_samples s join public.customers c on c.id=s.customer_id join public.sample_funds f on f.id=s.id;
revoke all on public.sample_workspace from public,anon,authenticated;
grant select on public.sample_workspace to service_role;

create function public.fulfillment_queue(today date) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'making',count(*) filter(where status='需修改' or (status='准备中' and r.completed_date is null)),
 'sending',count(*) filter(where status='准备中' and r.completed_date is not null),
 'feedback',count(*) filter(where status in ('已寄出','客户已收') and s.shipped_date<=today-7 and r.customer_feedback is null),
 'fees',count(*) filter(where fee_status='待收样费'),
 'orders',coalesce((select jsonb_agg(o) from (
   select id,order_no,promised_delivery_date,shipping_status,fulfillment_mode,delivery_milestone from public.orders
    where not is_refund_or_cancelled and actual_delivered_date is null and
      (promised_delivery_date is not null or (shipping_status='已发货' and fulfillment_mode='production'))
    order by promised_delivery_date,id
 ) o),'[]'))
 from public.customer_samples s left join lateral (
   select completed_date,customer_feedback from public.sample_revisions where sample_id=s.id and revision_no=s.current_revision_no
 ) r on true
$$;
revoke all on function public.fulfillment_queue(date) from public,anon,authenticated;
grant execute on function public.fulfillment_queue(date) to service_role;
