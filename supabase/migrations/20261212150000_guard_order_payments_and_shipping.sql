-- Existing orders without a ledger keep their legacy payment summary.
alter table public.orders
  add column payments_tracked boolean not null default false,
  add column received_amount_rmb numeric(14,2),
  add column waived_amount_rmb numeric(14,2);

alter table public.order_payments
  add column waived_rmb numeric(12,2) not null default 0 check (waived_rmb >= 0),
  add column waiver_reason text check (waiver_reason is null or char_length(waiver_reason) <= 300),
  add column recorded_by uuid,
  add constraint order_payments_waiver_audit check (
    waived_rmb = 0 or (nullif(btrim(waiver_reason), '') is not null and recorded_by is not null)
  );

create function public.sync_order_payment_and_shipping() returns trigger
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
    outstanding := greatest(0, new.sales_amount_rmb - paid - waived);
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

revoke all on function public.sync_order_payment_and_shipping() from public, anon, authenticated;
grant execute on function public.sync_order_payment_and_shipping() to service_role;
create trigger sync_order_payment_and_shipping before insert or update on public.orders
for each row execute function public.sync_order_payment_and_shipping();

-- Reconcile existing tracked orders against their recorded receipts, including
-- legacy entries seeded when the first installment was entered.
update public.orders o set payments_tracked = true
where exists (select 1 from public.order_payments p where p.order_id = o.id);

create function public.record_order_payment(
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

  select current_order.sales_amount_rmb - coalesce(sum(amount_rmb + waived_rmb), 0) - p_amount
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

create function public.delete_order_payment(p_order_id uuid, p_payment_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.orders where id = p_order_id for update;
  if not found then raise exception '订单不存在'; end if;
  delete from public.order_payments where order_id = p_order_id and id = p_payment_id;
  if found then
    update public.orders set payments_tracked = true where id = p_order_id;
  end if;
end $$;

revoke all on function public.record_order_payment(uuid, uuid, date, text, text, numeric, numeric, text, text, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.record_order_payment(uuid, uuid, date, text, text, numeric, numeric, text, text, numeric, text, uuid) to service_role;
revoke all on function public.delete_order_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_order_payment(uuid, uuid) to service_role;
revoke insert, update, delete on public.order_payments from anon, authenticated;
