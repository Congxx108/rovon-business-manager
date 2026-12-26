-- System unification migration: FX bank-fee waivers, flat 2-person ship override,
-- sample refund/cancel & FX credit fixes, OEM brand logo support on production sheets,
-- partial-allocation production visibility, non-demoting send logs, and safe cleanup RPCs.
-- Purely incremental; preserves all historical sales, orders, payments, and issued versions.

-- 1. FX contract bank-fee / foreign waiver & contract_amount adjustment
alter table public.order_payments
  add column if not exists contract_waived numeric(16,2) not null default 0
  check (contract_waived >= 0 and contract_waived < 'Infinity'::numeric);

create or replace function public.apply_contract_payment() returns trigger
language plpgsql set search_path = '' as $$
declare
  o public.orders;
  paid_fx numeric;
  sample_fx numeric;
  remaining_fx numeric;
  norm_cur text;
begin
  select * into o from public.orders where id = new.order_id for update;
  if o.contract_currency is null then
    if new.contract_applied is not null or coalesce(new.contract_waived, 0) <> 0 then
      raise exception '请刷新并核对合同币种';
    end if;
    return new;
  end if;

  if new.waived_rmb <> 0 then
    raise exception '外币合同请使用原币减免/银行扣费核销，不可直接用人民币减免';
  end if;

  new.contract_waived := coalesce(new.contract_waived, 0);
  if new.contract_waived <> round(new.contract_waived, 2) then
    raise exception '原币减免金额最多两位小数';
  end if;

  -- Pure foreign-currency waiver / bank-fee write-off (no cash arrival)
  if new.amount_rmb = 0 and new.contract_waived > 0 then
    new.contract_applied := 0;
    if nullif(btrim(new.waiver_reason), '') is null then
      raise exception '登记原币减免或银行扣费核销须填写原因';
    end if;
  else
    if new.payment_currency <> 'RMB' and (new.foreign_amount is null or new.foreign_amount <= 0) then
      raise exception '请填写外币实收金额';
    end if;
    norm_cur := case new.payment_currency when 'Naira' then 'NGN' when 'Cedis' then 'GHS' else new.payment_currency end;
    if norm_cur = o.contract_currency then
      new.contract_applied := new.foreign_amount;
    end if;
    if new.contract_applied is null or new.contract_applied <= 0 or new.contract_applied >= 'Infinity'::numeric
       or new.amount_rmb <= 0 then
      raise exception '外币合同请核对折抵原币金额与实际到账人民币';
    end if;
    if new.contract_waived > 0 and nullif(btrim(new.waiver_reason), '') is null then
      raise exception '登记原币减免或银行扣费核销须填写原因';
    end if;
  end if;

  if new.contract_waived > 0 then
    select coalesce(sum(coalesce(contract_applied, 0) + coalesce(contract_waived, 0)), 0)
      into paid_fx from public.order_payments
      where order_id = new.order_id and id is distinct from new.id;
    sample_fx := round(coalesce(o.sample_credit_applied_rmb, 0) * o.contract_amount / nullif(o.sales_amount_rmb, 0), 2);
    remaining_fx := greatest(0, o.contract_amount - paid_fx - coalesce(sample_fx, 0) - coalesce(new.contract_applied, 0));
    if new.contract_waived > remaining_fx then
      raise exception '原币减免不得超过本次收款后的合同应收余额';
    end if;
  end if;

  return new;
end $$;

create or replace function public.record_fx_contract_adjustment(
  p_order_id uuid, p_payment_id uuid, p_payment_date date, p_type text, p_currency text,
  p_foreign numeric, p_amount numeric, p_method text, p_remark text,
  p_applied numeric, p_contract_waived numeric, p_waiver_reason text, p_actor uuid
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  o public.orders;
  v_amount numeric := coalesce(p_amount, 0);
  v_waived numeric := coalesce(p_contract_waived, 0);
  v_applied numeric := p_applied;
begin
  select * into o from public.orders where id = p_order_id and contract_currency is not null and not is_refund_or_cancelled for update;
  if not found then raise exception '未找到有效外币合同'; end if;
  if exists (select 1 from public.order_payments where id = p_payment_id and order_id = p_order_id) then return; end if;
  if v_amount < 0 or v_waived < 0 or (v_amount = 0 and v_waived = 0)
     or v_amount <> round(v_amount, 2) or v_waived <> round(v_waived, 2)
     or (v_applied is not null and v_applied <> round(v_applied, 2))
     or (p_foreign is not null and p_foreign <> round(p_foreign, 2)) then
    raise exception '金额须为非负且最多两位小数';
  end if;
  insert into public.order_payments(
    id, order_id, payment_date, payment_type, payment_currency, foreign_amount,
    amount_rmb, rmb_payment_method, remark, waived_rmb, waiver_reason, recorded_by,
    contract_applied, contract_waived
  ) values (
    p_payment_id, p_order_id, p_payment_date, coalesce(nullif(btrim(p_type), ''), '尾款'),
    coalesce(nullif(btrim(p_currency), ''), o.contract_currency), p_foreign,
    v_amount, p_method, p_remark, 0, nullif(btrim(p_waiver_reason), ''), p_actor,
    case when v_amount = 0 then 0 else v_applied end, v_waived
  );
  update public.orders set payments_tracked = true where id = p_order_id;
end $$;

revoke all on function public.record_fx_contract_adjustment(uuid,uuid,date,text,text,numeric,numeric,text,text,numeric,numeric,text,uuid) from public,anon,authenticated;
grant execute on function public.record_fx_contract_adjustment(uuid,uuid,date,text,text,numeric,numeric,text,text,numeric,numeric,text,uuid) to service_role;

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
      select greatest(0, new.contract_amount - coalesce(sum(coalesce(contract_applied, 0) + coalesce(contract_waived, 0)), 0)
        - round(new.sample_credit_applied_rmb * new.contract_amount / nullif(new.sales_amount_rmb, 0), 2))
        into outstanding from public.order_payments where order_id = new.id;
      new.contract_due := outstanding;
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

  if entering_shipping and current_setting('rovon.shipment_sync', true) is distinct from new.id::text and (outstanding > 0 or new.is_refund_or_cancelled) then
    raise exception '尾款结清后才可发货，已取消或退款订单不可发货';
  end if;
  return new;
end $$;

-- 2. Flat 2-person team permission: any authenticated team member can confirm unpaid override with reason
create or replace function public.confirm_order_shipment(
  p_order uuid, p_request uuid, p_actor text, p_data jsonb, p_lines jsonb, p_expected timestamptz default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  s public.order_shipments;
  i public.order_items;
  qty int;
  available int;
  sent int := 0;
  outstanding numeric;
  opening boolean := coalesce((p_data->>'opening')::boolean, false);
  approve boolean := coalesce((p_data->>'approve')::boolean, false);
  reason text := nullif(btrim(p_data->>'override_reason'), '');
  actor text := nullif(lower(btrim(p_actor)), '');
  result uuid;
  fallback boolean;
begin
  select * into strict o from public.orders where id = p_order for update;
  select id into result from public.order_shipments where order_id = p_order and request_id = p_request;
  if found then return result; end if;
  if p_expected is not null and p_expected <> o.updated_at then raise exception '订单已变化，请刷新核对后再发货'; end if;
  if actor is null or o.is_refund_or_cancelled or o.shipping_status not in ('未发货', '备货中', '部分发货')
    then raise exception '订单不可发货'; end if;
  if not opening and o.shipping_status = '部分发货' and not o.legacy_partial_needs_reconcile
    and not exists(select from public.order_shipments where order_id = p_order and status = 'confirmed') then
    raise exception '无法确认历史批次，请先核对';
  end if;
  if opening is distinct from o.legacy_partial_needs_reconcile or (opening and p_lines is null)
    then raise exception '历史已发数量待核对，必须逐款填写期初数量，不能直接发货'; end if;
  if p_lines is not null and jsonb_typeof(p_lines) <> 'object' then raise exception '请按款填写实发数量'; end if;
  outstanding := coalesce(o.contract_due, greatest(0, o.sales_amount_rmb - coalesce(o.received_amount_rmb,
    case when o.payment_status = '定金' then coalesce(o.deposit_amount_rmb, 0) else o.sales_amount_rmb end)
    - coalesce(o.waived_amount_rmb, 0) - o.sample_credit_applied_rmb));
  if not opening and outstanding > 0 then
    if not approve or reason is null then
      raise exception '尾款结清后才可发货，例外请勾选本批放行并填写原因';
    end if;
  elsif approve then
    raise exception '本批无需特批，请核对订单余额';
  end if;
  select not exists(select from public.order_items where order_id = p_order) into fallback;
  if fallback then
    if o.fulfillment_mode = 'production' or o.quantity <= 0 then raise exception '请先补齐生产明细'; end if;
    insert into public.order_items(order_id, product_line, quantity, sales_amount_rmb, sort_order)
      values(p_order, coalesce(o.product_line, '女包'), o.quantity, o.sales_amount_rmb, 0) returning * into i;
    if p_lines is not null and p_lines ? 'legacy' then
      p_lines := (p_lines - 'legacy') || jsonb_build_object(i.id::text, p_lines->'legacy');
    end if;
  end if;
  if not opening and o.fulfillment_mode = 'production' and not exists(
    select from public.order_items where order_id = p_order and supply_mode <> 'spot')
    then raise exception '请先核对生产款及供货方式'; end if;
  s := jsonb_populate_record(null::public.order_shipments, p_data);
  if s.attachment_id is not null and not exists(select from public.order_attachments
      where order_id = p_order and id = s.attachment_id and category = '物流底单') then raise exception '请选本订单物流底单'; end if;
  if (not opening and s.shipped_date is null) or s.shipped_date > (now() at time zone 'Asia/Shanghai')::date
    then raise exception '请填写真实发货日期'; end if;
  if not opening and exists(select from public.order_shipments where order_id = p_order and status = 'confirmed'
    and shipped_date > s.shipped_date) then raise exception '发货日期不能早于上一有效批次'; end if;
  insert into public.order_shipments(order_id, batch_no, request_id, is_legacy_opening, prior_status,
    shipped_date, shipping_method, shipping_company, tracking_no, container_no, cartons, cbm, gross_weight_kg,
    warehouse_snapshot, shipping_remark, attachment_id, confirmed_by, override_by, override_reason, override_at)
  values(p_order, o.order_no || '-F' || (select count(*) + 1 from public.order_shipments where order_id = p_order),
    p_request, opening, o.shipping_status, s.shipped_date, s.shipping_method, s.shipping_company, s.tracking_no,
    s.container_no, s.cartons, s.cbm, s.gross_weight_kg, s.warehouse_snapshot, s.shipping_remark, s.attachment_id,
    actor, case when approve then actor end, case when approve then reason end, case when approve then now() end)
  returning id into result;
  for i in select * from public.order_items where order_id = p_order order by id for update loop
    if opening and (p_lines->>i.id::text) is null then raise exception '请逐款核对已发数量，未发请填 0'; end if;
    available := i.quantity - public.shipped_total(i.id);
    qty := case when p_lines is null then available else coalesce((p_lines->>i.id::text)::integer, 0) end;
    p_lines := p_lines - i.id::text;
    if qty < 0 or qty > available then raise exception '实发超过欠发量或数量无效'; end if;
    if qty = 0 then continue; end if;
    if i.supply_mode <> 'spot' and qty > coalesce(i.ready_qty, 0) - i.shipped_qty
      then raise exception '生产未完工，本批不能超过剩余合格数量'; end if;
    insert into public.shipment_items(shipment_id, order_item_id, style_code, shipped_qty)
      values(result, i.id, coalesce(i.catalog_snapshot->>'orderCode', i.manual_code, i.product_line), qty);
    sent := sent + qty;
  end loop;
  if sent = 0 or (p_lines is not null and p_lines <> '{}') then raise exception '请核对本订单款号及实发数量'; end if;
  if opening and sent >= o.quantity then raise exception '历史部分发货的期初数量必须小于订单总数'; end if;
  perform public.refresh_shipment_totals(p_order);
  return result;
end $$;

-- Allow adjusting contract_amount on existing FX orders in save_order_workspace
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
  currency text := nullif(upper(trim(p_order->>'contract_currency')), '');
  opening numeric := coalesce((p_order->>'opening_foreign')::numeric, 0);
  proceeds numeric := coalesce((p_order->>'opening_rmb')::numeric, 0);
  next_contract_amount numeric := nullif(trim(coalesce(p_order->>'contract_amount', '')), '')::numeric;
begin
  if p_order_id is null and p_submission_id is not null then
    perform pg_advisory_xact_lock(71007, hashtext(p_submission_id::text));
    select * into current_row from public.orders where submission_id = p_submission_id;
    if found then
      return jsonb_build_object('id', current_row.id, 'order_no', current_row.order_no, 'alreadyConverted', true);
    end if;
  end if;
  if p_order_id is null and (p_inquiry_id is not null or p_source_pi_id is not null) then
    for inquiry in select * from public.catalog_inquiries
      where id = p_inquiry_id or linked_pi_id = p_source_pi_id order by id for update
    loop
      if inquiry.linked_order_id is not null and not exists (
        select from public.orders where id = inquiry.linked_order_id and source_pi_id = p_source_pi_id
      ) then raise exception '该询盘已有订单，请刷新后查看原订单'; end if;
    end loop;
  end if;
  if p_order_id is not null then
    select * into prior from public.orders where id = p_order_id for update;
  end if;
  dispatch := p_order->>'shipping_status' = '已发货' and coalesce(prior.shipping_status, '未发货') in ('未发货', '备货中');
  if dispatch then
    p_order := p_order || jsonb_build_object('shipping_status', coalesce(prior.shipping_status, '未发货'));
  end if;
  if p_set_links then
    saved := public.save_order_with_business_links(p_order_id, p_expected_at, p_order, p_items, p_customer_id, p_source_pi_id, p_source_pi_revision);
  else
    saved := public.save_order_with_catalog_items(p_order_id, p_expected_at, p_order, p_items);
  end if;
  if saved->>'alreadyConverted' = 'true' then return saved; end if;
  if p_order_id is null and p_submission_id is not null then
    update public.orders set submission_id = p_submission_id where id = (saved->>'id')::uuid;
  end if;
  if p_order ? 'fulfillment_mode' then
    update public.orders set
      promised_delivery_date = (p_order->>'promised_delivery_date')::date,
      delivery_milestone = p_order->>'delivery_milestone', fulfillment_mode = p_order->>'fulfillment_mode',
      owner_email = p_order->>'owner_email', customization_notes = p_order->>'customization_notes',
      sample_confirmation = p_order->>'sample_confirmation',
      source_sample_id = coalesce(prior.source_sample_id, (p_order->>'source_sample_id')::uuid),
      source_sample_revision = coalesce(prior.source_sample_revision, (p_order->>'source_sample_revision')::int)
    where id = (saved->>'id')::uuid;
  end if;
  if p_order_id is null and currency is not null then
    if opening < 0 or proceeds < 0 or (opening > 0) <> (proceeds > 0) or opening <> round(opening, 2)
       or proceeds <> round(proceeds, 2) or next_contract_amount is null or next_contract_amount <= 0
       or next_contract_amount <> round(next_contract_amount, 2)
       or coalesce((p_order->>'deposit_amount_rmb')::numeric, 0) > 0 then
      raise exception '请同时填写合同原币实收和人民币到账，最多两位小数';
    end if;
    update public.orders set contract_currency = currency, contract_amount = next_contract_amount,
      payments_tracked = true where id = (saved->>'id')::uuid;
    if opening > 0 then
      perform public.record_order_payment((saved->>'id')::uuid, gen_random_uuid(), (p_order->>'order_date')::date,
        case when opening >= next_contract_amount then '全款' else '定金' end,
        currency, opening, proceeds, null, p_order->>'payment_remark', 0, null, null);
    end if;
  elsif p_order_id is not null and prior.contract_currency is not null and next_contract_amount is not null
        and next_contract_amount is distinct from prior.contract_amount then
    if next_contract_amount <= 0 or next_contract_amount <> round(next_contract_amount, 2) then
      raise exception '外币合同总额须大于 0 且最多两位小数';
    end if;
    update public.orders set contract_amount = next_contract_amount, payments_tracked = true
      where id = p_order_id;
  end if;
  select * into strict current_row from public.orders where id = (saved->>'id')::uuid;
  perform public.refresh_customer_stats_for_keys(
    array[public.customer_match_key(prior.contact, prior.customer_name, prior.country),
          public.customer_match_key(current_row.contact, current_row.customer_name, current_row.country)],
    array[prior.customer_id, current_row.customer_id]);
  if p_inquiry_id is not null and p_order_id is null then
    update public.catalog_inquiries set linked_order_id = current_row.id, status = 'ordered', updated_at = now()
      where id = p_inquiry_id;
    if not found then raise exception '来源询盘已删除，请重新核对'; end if;
  end if;
  if p_order_id is null and p_source_pi_id is not null then
    update public.catalog_inquiries set linked_order_id = current_row.id, status = 'ordered', updated_at = now()
      where linked_pi_id = p_source_pi_id;
  end if;
  if dispatch then
    perform public.confirm_order_shipment(current_row.id, gen_random_uuid(), p_order->>'shipment_actor',
      p_order || jsonb_build_object('shipped_date', coalesce(current_row.shipping_date, (now() at time zone 'Asia/Shanghai')::date)), null);
  end if;
  return saved;
end $$;

-- 3. Sample refund/cancel fee status, active-order reversal, FX balance check & contact column
do $$
declare
  cname text;
begin
  select conname into cname
  from pg_constraint
  where conrelid = 'public.customer_samples'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%fee_status%';
  if cname is not null then
    execute format('alter table public.customer_samples drop constraint %I', cname);
  end if;
  alter table public.customer_samples
    add constraint customer_samples_fee_status_check
    check (fee_status in ('免费样', '待收样费', '已收样费', '已抵扣货款', '已退样费'));
end $$;

create or replace function public.check_sample_funds() returns trigger
language plpgsql set search_path = '' as $$
declare
  f public.sample_funds;
  has_refund boolean;
begin
  select * into f from public.sample_funds where id = new.id;
  if f.net < 0 or f.net > new.sample_fee_rmb or f.used > least(f.net, case when new.deductible_policy = '可抵扣' then new.deductible_limit_rmb else 0 end) then
    raise exception '请核对实收、退款和抵扣上限，快递费不能抵扣';
  end if;
  select exists(select 1 from public.sample_credits where sample_id = new.id and entry_type = 'refund') into has_refund;
  if exists(select from public.sample_credits where sample_id = new.id) or new.current_revision_no > 0 then
    new.fee_status := case
      when new.sample_fee_rmb = 0 then '免费样'
      when has_refund and f.net = 0 then '已退样费'
      when new.status = '已取消' and f.net = 0 then '免费样'
      when f.net < new.sample_fee_rmb and not has_refund then '待收样费'
      when f.net < new.sample_fee_rmb and has_refund then '已退样费'
      when f.used > 0 then '已抵扣货款'
      else '已收样费'
    end;
  end if;
  return new;
end $$;

create or replace function public.post_sample_credit() returns trigger
language plpgsql set search_path = '' as $$
declare
  s public.customer_samples;
  o public.orders;
  original public.sample_credits;
  cash numeric;
  max_offset numeric;
begin
  select * into strict s from public.customer_samples where id = new.sample_id for update;
  if new.entry_type = 'reversal' then
    select * into strict original from public.sample_credits where id = new.reversal_of and sample_id = s.id
      and target_order_id = new.target_order_id and amount_rmb = new.amount_rmb and entry_type in ('order_offset', 'quote_discount');
  end if;
  if new.target_order_id is not null then
    select * into strict o from public.orders where id = new.target_order_id for update;
    if new.entry_type = 'reversal' then
      if not o.is_refund_or_cancelled and o.shipping_status in ('已发货', '部分发货') then
        raise exception '仅未发货或已取消/退款订单可释放样费抵扣';
      end if;
    elsif o.customer_id is distinct from s.customer_id or o.is_refund_or_cancelled or s.status <> '确认满意' then
      raise exception '请核对样品确认状态、客户及目标订单';
    end if;
    if new.entry_type = 'order_offset' then
      if o.contract_currency is not null then
        max_offset := public.contract_due_rmb(o.contract_due, o.contract_amount, o.sales_amount_rmb);
      else
        cash := coalesce(o.received_amount_rmb, case when o.payment_status = '定金' then coalesce(o.deposit_amount_rmb, 0) else o.sales_amount_rmb end);
        max_offset := o.sales_amount_rmb - cash - coalesce(o.waived_amount_rmb, 0) - o.sample_credit_applied_rmb;
      end if;
      if new.amount_rmb > max_offset then
        raise exception '抵扣超过订单应收余额';
      end if;
      if o.contract_currency is null and not o.payments_tracked and coalesce(cash, 0) > 0 then
        insert into public.order_payments(order_id, payment_date, payment_type, payment_currency, amount_rmb, rmb_payment_method, remark)
        values(o.id, o.order_date, '定金', coalesce(o.payment_currency, 'RMB'), cash, o.rmb_payment_method, '原付款汇总转入');
      end if;
    end if;
    if coalesce(original.entry_type, new.entry_type) = 'order_offset' then
      update public.orders set payments_tracked = true,
        sample_credit_applied_rmb = sample_credit_applied_rmb + case when new.entry_type = 'reversal' then -new.amount_rmb else new.amount_rmb end
        where id = o.id;
    end if;
  end if;
  update public.customer_samples set fee_status = fee_status where id = s.id;
  return new;
end $$;

create or replace view public.sample_workspace with (security_invoker = true) as
select s.*, c.name as customer_name, c.country, f.net, f.used, f.available,
  coalesce((select jsonb_agg(r order by revision_no desc) from public.sample_revisions r where r.sample_id = s.id), '[]') as revisions,
  coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('order_no', o.order_no, 'cancelled', o.is_refund_or_cancelled, 'shipping_status', o.shipping_status) order by e.created_at desc)
    from public.sample_credits e left join public.orders o on o.id = e.target_order_id where e.sample_id = s.id), '[]') as credits,
  c.contact as customer_contact
from public.customer_samples s
join public.customers c on c.id = s.customer_id
join public.sample_funds f on f.id = s.id;

create or replace function public.fulfillment_queue(today date) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'making', count(*) filter(where status = '需修改' or (status = '准备中' and r.completed_date is null)),
    'sending', count(*) filter(where status = '准备中' and r.completed_date is not null),
    'feedback', count(*) filter(where status in ('已寄出', '客户已收') and s.shipped_date <= today - 7 and r.customer_feedback is null),
    'fees', count(*) filter(where fee_status = '待收样费' and status <> '已取消'),
    'production_blocked', (
      select count(*) from public.production_tasks t
      join public.orders o on o.id = t.order_id
      where not o.is_refund_or_cancelled and o.shipping_status in ('未发货', '备货中', '部分发货')
        and (t.stage = '暂停' or t.material_checks <> '{}' or nullif(trim(t.blocker_note), '') is not null)
    ),
    'production_ready', (
      select count(*) from public.orders o
      where not o.is_refund_or_cancelled and o.fulfillment_mode = 'production'
        and o.shipping_status in ('未发货', '备货中', '部分发货')
        and (o.production_stage = '已完工' or o.partial_ready)
    ),
    'orders', coalesce((select jsonb_agg(o) from (
      select id, order_no, promised_delivery_date, shipping_status, fulfillment_mode, delivery_milestone
      from public.orders
      where not is_refund_or_cancelled and actual_delivered_date is null
        and (promised_delivery_date is not null or (shipping_status = '已发货' and fulfillment_mode = 'production'))
      order by promised_delivery_date nulls last, id
    ) o), '[]')
  )
  from public.customer_samples s left join lateral (
    select completed_date, customer_feedback from public.sample_revisions where sample_id = s.id and revision_no = s.current_revision_no
  ) r on true
$$;

-- 4. Production: OEM brand logo support, transparent desensitization inspection, task delete & partial allocation board
alter table public.production_tasks
  add column if not exists oem_brand_logo text;

create or replace function public.save_production_task(p_order uuid, p_task uuid, p_expected timestamptz, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  parent public.orders;
  prior public.production_tasks;
  t public.production_tasks;
  l public.production_task_items;
  line public.order_items;
  seen uuid[] := '{}';
  planned int;
begin
  select * into strict parent from public.orders where id = p_order for update;
  if parent.fulfillment_mode <> 'production' or parent.is_refund_or_cancelled or parent.legacy_partial_needs_reconcile or parent.shipping_status not in ('未发货', '备货中', '部分发货')
    then raise exception '只能安排未发齐且已核对的有效生产订单'; end if;
  if p_task is not null then
    select * into strict prior from public.production_tasks where id = p_task and order_id = p_order for update;
    if prior.updated_at is distinct from p_expected then raise exception '任务已变化，请刷新后再编辑'; end if;
  end if;
  t := jsonb_populate_record(null::public.production_tasks, p_data);
  if t.stage = '暂停' and nullif(trim(t.blocker_note), '') is null then raise exception '暂停时请填写阻塞原因'; end if;
  if t.stage = '已完工' and t.material_checks <> '{}' then raise exception '请先核对缺料清单'; end if;
  if t.stage = '已完工' and nullif(trim(t.blocker_note), '') is not null then raise exception '请先清除阻塞原因'; end if;
  if exists(select from unnest(t.drawing_ids) d where not exists(
    select from public.order_attachments a where a.id = d and a.order_id = p_order and a.category = '生产工艺图' and a.mime_type like 'image/%'
  )) then raise exception '只能选择本订单的生产工艺图'; end if;
  insert into public.production_tasks(id, task_no, order_id, factory_name, factory_type, owner_email, planned_finish_date,
    actual_finish_date, stage, blocker_note, material_checks, packaging, craft, confirmation, oem_brand_logo, drawing_ids)
  values(coalesce(p_task, gen_random_uuid()), coalesce(prior.task_no, 'P' || upper(left(replace(p_order::text, '-', ''), 12)) || '-' ||
    (select count(*) + 1 from public.production_tasks where order_id = p_order)), p_order, t.factory_name, t.factory_type,
    t.owner_email, t.planned_finish_date, case when t.stage = '已完工' then coalesce(prior.actual_finish_date, (now() at time zone 'Asia/Shanghai')::date) end,
    t.stage, t.blocker_note, coalesce(t.material_checks, '{}'), t.packaging, t.craft, t.confirmation, nullif(trim(t.oem_brand_logo), ''), coalesce(t.drawing_ids, '{}'))
  on conflict(id) do update set factory_name = excluded.factory_name, factory_type = excluded.factory_type,
    owner_email = excluded.owner_email, planned_finish_date = excluded.planned_finish_date, actual_finish_date = excluded.actual_finish_date,
    stage = excluded.stage, blocker_note = excluded.blocker_note, material_checks = excluded.material_checks,
    packaging = excluded.packaging, craft = excluded.craft, confirmation = excluded.confirmation,
    oem_brand_logo = excluded.oem_brand_logo, drawing_ids = excluded.drawing_ids, updated_at = clock_timestamp()
  returning id into p_task;
  for l in select * from jsonb_populate_recordset(null::public.production_task_items, p_data->'items') loop
    select * into strict line from public.order_items where id = l.order_item_id and order_id = p_order for update;
    if line.supply_mode = 'spot' or line.id = any(seen) then raise exception '请勿分配现货或重复款式'; end if;
    seen := array_append(seen, line.id);
    select coalesce(sum(allocated_qty), 0) into planned from public.production_task_items
      where order_item_id = line.id and task_id <> p_task;
    if planned + l.allocated_qty > line.quantity then raise exception '超出本款可分配数量，剩余 % 件', line.quantity - planned; end if;
    if exists(select from public.production_task_items where task_id = p_task and order_item_id = line.id
        and passed_qty + rework_qty > l.allocated_qty)
      then raise exception '不能将分配数量减至已验货数量以下'; end if;
    if l.passed_qty + l.rework_qty > l.allocated_qty then raise exception '合格与返工合计超过分配数量'; end if;
    if t.stage = '已完工' and (l.passed_qty <> l.allocated_qty or l.qc_status not in ('合格', '免验'))
      then raise exception '请先完成验货并核对合格数量'; end if;
    if (l.qc_status = '需返工') <> (l.rework_qty > 0) or (l.qc_status = '合格' and l.passed_qty <> l.allocated_qty)
      then raise exception '验货状态与合格、返工数量不一致'; end if;
    insert into public.production_task_items(task_id, order_item_id, allocated_qty, task_color_breakdown, passed_qty, rework_qty, qc_status, qc_note)
    values(p_task, line.id, l.allocated_qty, nullif(trim(l.task_color_breakdown), ''), l.passed_qty, l.rework_qty, l.qc_status, l.qc_note)
    on conflict(task_id, order_item_id) do update set allocated_qty = excluded.allocated_qty, task_color_breakdown = excluded.task_color_breakdown,
      passed_qty = excluded.passed_qty, rework_qty = excluded.rework_qty, qc_status = excluded.qc_status, qc_note = excluded.qc_note;
  end loop;
  if cardinality(seen) = 0 then raise exception '请至少分配一款'; end if;
  if exists(select from public.production_task_items where task_id = p_task and not (order_item_id = any(seen)) and passed_qty + rework_qty > 0)
    then raise exception '不能移除已有验货数量的款式'; end if;
  select array_agg(distinct order_item_id) into seen from public.production_task_items where task_id = p_task;
  delete from public.production_task_items where task_id = p_task and order_item_id not in
    (select (v->>'order_item_id')::uuid from jsonb_array_elements(p_data->'items') v);
  update public.order_items set ready_qty = null where id = any(seen);
  return p_task;
end $$;

create or replace function public.delete_production_task(p_order uuid, p_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.production_tasks;
  affected uuid[];
begin
  perform 1 from public.orders where id = p_order for update;
  select * into strict t from public.production_tasks where id = p_task and order_id = p_order for update;
  if t.current_sheet_version > 0 then
    raise exception '已下发生产通知单的任务不可删除';
  end if;
  if exists(select 1 from public.production_task_items where task_id = p_task and (passed_qty > 0 or rework_qty > 0)) then
    raise exception '已有验货或返工记录的任务不可删除';
  end if;
  select coalesce(array_agg(order_item_id), '{}') into affected from public.production_task_items where task_id = p_task;
  delete from public.production_tasks where id = p_task;
  if cardinality(affected) > 0 then
    update public.order_items set ready_qty = null where id = any(affected);
  end if;
  update public.orders set production_stage = null where id = p_order and fulfillment_mode = 'production';
end $$;
revoke all on function public.delete_production_task(uuid,uuid) from public,anon,authenticated;
grant execute on function public.delete_production_task(uuid,uuid) to service_role;

-- Transparent production sheet inspection: separates hard price/contact blocks from OEM brand name matches
create or replace view public.production_sheet_inspection with (security_invoker = true) as
with source as (
  select t.id, o.customer_name, o.contact, o.country, t.oem_brand_logo, jsonb_build_object(
    'task', t.task_no,
    'version', t.current_sheet_version + 1,
    'order', case when o.order_no ~ '^[A-Za-z]{0,4}[0-9-]+$'
      then right(o.order_no, 12) else upper(left(o.id::text, 8)) end,
    'factory', t.factory_name,
    'finish', t.planned_finish_date,
    'delivery', o.promised_delivery_date,
    'craft', t.craft,
    'confirmation', t.confirmation,
    'packaging', t.packaging,
    'oem_brand_logo', t.oem_brand_logo,
    'drawings', coalesce((select jsonb_agg(a.storage_path order by a.id) from public.order_attachments a
      where a.order_id = o.id and a.id = any(t.drawing_ids) and a.category = '生产工艺图'), '[]'::jsonb),
    'items', (select jsonb_agg(jsonb_build_object(
      'code', coalesce(i.catalog_snapshot->>'orderCode', i.manual_code, i.product_line),
      'image', i.catalog_snapshot->>'imageUrl',
      'spec', coalesce(i.catalog_snapshot->>'specification', i.item_description),
      'colors', coalesce(l.task_color_breakdown, i.color_breakdown),
      'qty', l.allocated_qty,
      'craft', i.item_customization)
      order by i.sort_order, i.id) from public.production_task_items l join public.order_items i on i.id = l.order_item_id
      where l.task_id = t.id)
  ) as raw_sheet
  from public.production_tasks t join public.orders o on o.id = t.order_id
), inspected as (
  select *,
    lower(concat_ws(' ', raw_sheet->>'factory', raw_sheet->>'confirmation', raw_sheet->>'craft', raw_sheet->>'packaging',
      (select string_agg(concat_ws(' ', i->>'code', i->>'spec', i->>'colors', i->>'craft'), ' ')
        from jsonb_array_elements(raw_sheet->'items') i))) as printed,
    lower(coalesce(oem_brand_logo, '')) as logo_text
  from source
)
select
  id,
  raw_sheet,
  coalesce((
    select array_agg(distinct m[1])
    from regexp_matches(
      printed || ' ' || logo_text,
      '(whatsapp|@|[¥￥$€]|单价|成交价|尾款|定金|付款|收款|[0-9][ ]*元|usd|rmb|cny|[+][0-9 -]{8,})',
      'g'
    ) m
  ), '{}'::text[]) || case
    when length(trim(coalesce(contact, ''))) >= 5 and strpos(printed || ' ' || logo_text, lower(trim(contact))) > 0
      then array['客户联系方式(' || trim(contact) || ')']
    else '{}'::text[]
  end as hard_blocks,
  coalesce((
    select array_agg(distinct trim(token))
    from unnest(array[customer_name, country]) token
    where length(trim(coalesce(token, ''))) >= 3
      and strpos(printed, lower(trim(token))) > 0
      and (logo_text = '' or strpos(logo_text, lower(trim(token))) = 0)
  ), '{}'::text[]) as soft_matches
from inspected;

revoke all on public.production_sheet_inspection from public,anon,authenticated;
grant select on public.production_sheet_inspection to service_role;

-- Keep production_sheets view backward-compatible while allowing explicit oem_brand_logo field
create or replace view public.production_sheets with (security_invoker = true) as
select
  id,
  case when cardinality(hard_blocks) > 0 or cardinality(soft_matches) > 0 then null else raw_sheet end as sheet
from public.production_sheet_inspection;

create or replace function public.issue_production_sheet_v2(
  p_task uuid, p_sheet jsonb, p_actor text, p_allow_oem_override boolean default false
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  insp record;
  previous jsonb;
  changes text;
  parent public.orders;
begin
  select o.* into strict parent from public.orders o join public.production_tasks t on o.id = t.order_id
    where t.id = p_task for update of o;
  if parent.is_refund_or_cancelled then raise exception '已取消订单不能下发'; end if;
  select * into strict insp from public.production_sheet_inspection where id = p_task;
  if cardinality(insp.hard_blocks) > 0 then
    raise exception '生产资料含疑似价格或联系方式（%），禁止下发给工厂', array_to_string(insp.hard_blocks, '、');
  end if;
  if cardinality(insp.soft_matches) > 0 and not p_allow_oem_override then
    raise exception '生产资料包含与客户名/国家相同的词条（%），若为客户自有 OEM Logo 印制，请勾选「确认允许 OEM 品牌标」后下发', array_to_string(insp.soft_matches, '、');
  end if;
  if insp.raw_sheet is distinct from p_sheet then
    raise exception '生产资料已变化，请刷新后重新核对';
  end if;
  select snapshot into previous from public.production_task_versions where task_id = p_task order by version desc limit 1;
  select string_agg(label, '、') into changes from (values
    ('items', '款式与工艺'), ('craft', '整单工艺'), ('oem_brand_logo', 'OEM 品牌标'), ('factory', '生产单位'),
    ('finish', '完工日'), ('confirmation', '确认依据'), ('drawings', '工艺图'),
    ('delivery', '交期'), ('packaging', '包装'), ('order', '订单短号')
  ) as fields(k, label) where previous->k is distinct from insp.raw_sheet->k;
  insert into public.production_task_versions(task_id, version, snapshot, change_summary, issued_by)
    values(p_task, (insp.raw_sheet->>'version')::int, insp.raw_sheet,
      case when previous is null then '首次下发' else coalesce(changes, '原样重发') end, p_actor);
  update public.production_tasks set current_sheet_version = current_sheet_version + 1 where id = p_task;
  return (insp.raw_sheet->>'version')::int;
end $$;
revoke all on function public.issue_production_sheet_v2(uuid,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.issue_production_sheet_v2(uuid,jsonb,text,boolean) to service_role;

-- Production board: surface partially unallocated production orders + payment/shipping readiness
create or replace view public.production_board with (security_invoker = true) as
select o.id as order_id, o.order_no, o.promised_delivery_date, t.id as task_id, t.task_no, t.factory_type, t.factory_name,
  coalesce(t.owner_email, o.owner_email) as owner_email, coalesce(t.stage, '待排产') as stage, t.planned_finish_date,
  t.blocker_note, t.material_checks, t.current_sheet_version,
  (t.stage = '暂停' or t.material_checks <> '{}' or nullif(trim(t.blocker_note), '') is not null) as blocked,
  (select jsonb_agg(jsonb_build_object('code', coalesce(i.catalog_snapshot->>'orderCode', i.manual_code, i.product_line),
    'allocated', l.allocated_qty, 'passed', l.passed_qty, 'repair', l.rework_qty, 'colors', coalesce(l.task_color_breakdown, i.color_breakdown))
    order by i.sort_order) from public.production_task_items l join public.order_items i on l.order_item_id = i.id
    where l.task_id = t.id) as lines,
  o.payment_status, o.shipping_status, o.production_stage, o.partial_ready
from public.orders o left join public.production_tasks t on t.order_id = o.id
where o.fulfillment_mode = 'production' and not o.is_refund_or_cancelled and o.shipping_status in ('未发货', '备货中', '部分发货')
union all
select o.id as order_id, o.order_no, o.promised_delivery_date, null::uuid as task_id, null::text as task_no, null::text as factory_type,
  '待补排产（部分款式未分配）'::text as factory_name, o.owner_email, '待排产'::text as stage, null::date as planned_finish_date,
  null::text as blocker_note, '{}'::jsonb as material_checks, 0 as current_sheet_version, false as blocked,
  (select jsonb_agg(jsonb_build_object('code', coalesce(i.catalog_snapshot->>'orderCode', i.manual_code, i.product_line),
    'allocated', greatest(0, i.quantity - coalesce((select sum(l.allocated_qty) from public.production_task_items l where l.order_item_id = i.id), 0)),
    'passed', 0, 'repair', 0, 'colors', i.color_breakdown)
    order by i.sort_order)
   from public.order_items i
   where i.order_id = o.id and i.supply_mode <> 'spot'
     and i.quantity > coalesce((select sum(l.allocated_qty) from public.production_task_items l where l.order_item_id = i.id), 0)
  ) as lines,
  o.payment_status, o.shipping_status, o.production_stage, o.partial_ready
from public.orders o
where o.fulfillment_mode = 'production' and not o.is_refund_or_cancelled and o.shipping_status in ('未发货', '备货中', '部分发货')
  and exists(select 1 from public.production_tasks t where t.order_id = o.id)
  and exists(
    select 1 from public.order_items i
    where i.order_id = o.id and i.supply_mode <> 'spot'
      and i.quantity > coalesce((select sum(l.allocated_qty) from public.production_task_items l where l.order_item_id = i.id), 0)
  );

-- 5. Trade document send-log RPC (never demotes issued docs to draft) + safe blank draft deletion
create or replace function public.append_trade_document_send_log(p_id uuid, p_entry jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  doc public.trade_documents;
  logs jsonb;
  next_data jsonb;
begin
  select * into strict doc from public.trade_documents where id = p_id for update;
  logs := coalesce(doc.data->'send_logs', '[]'::jsonb);
  if jsonb_typeof(logs) <> 'array' then logs := '[]'::jsonb; end if;
  logs := jsonb_build_array(p_entry) || logs;
  if jsonb_array_length(logs) > 50 then
    select coalesce(jsonb_agg(v), '[]'::jsonb) into logs
    from (select value as v from jsonb_array_elements(logs) with ordinality t(value, idx) where idx <= 50 order by idx) s;
  end if;
  next_data := jsonb_set(coalesce(doc.data, '{}'::jsonb), '{send_logs}', logs, true);
  update public.trade_documents set data = next_data, updated_at = now() where id = p_id returning * into doc;
  return jsonb_build_object('id', doc.id, 'status', doc.status, 'send_logs', logs, 'updated_at', doc.updated_at);
end $$;
revoke all on function public.append_trade_document_send_log(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.append_trade_document_send_log(uuid,jsonb) to service_role;

create or replace function public.delete_draft_trade_document(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  doc public.trade_documents;
begin
  select * into strict doc from public.trade_documents where id = p_id for update;
  if doc.status <> 'draft' or doc.current_version > 0 then
    raise exception '仅未出具过的草稿单据可删除，已出具单据请使用作废';
  end if;
  if exists(select 1 from public.orders where source_pi_id = p_id) then
    raise exception '该 PI 已转正式订单，不可删除';
  end if;
  update public.catalog_inquiries set linked_pi_id = null where linked_pi_id = p_id;
  update public.customer_samples set linked_pi_id = null where linked_pi_id = p_id;
  delete from public.trade_documents where id = p_id;
end $$;
revoke all on function public.delete_draft_trade_document(uuid) from public,anon,authenticated;
grant execute on function public.delete_draft_trade_document(uuid) to service_role;

-- 6. Extend order_list_page search to include shipment batch_no / tracking_no / container_no / warehouse
create or replace function public.order_list_page(p_filters jsonb, p_offset integer, p_limit integer, p_pending text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched as materialized (
    select id, order_date, created_at from public.orders o
    where (p_filters->>'country' is null or country = p_filters->>'country')
      and (p_filters->>'productLine' is null or product_line = p_filters->>'productLine')
      and (p_filters->>'shippingStatus' is null or shipping_status = p_filters->>'shippingStatus')
      and (p_filters->>'month' is null or (order_date >= (p_filters->>'month')::date and order_date < (p_filters->>'until')::date))
      and (p_filters->>'pendingShipping' is distinct from '1' or (not is_refund_or_cancelled and shipping_status = any(p_pending)))
      and (p_filters->>'pendingBalance' is distinct from '1' or (not is_refund_or_cancelled and payment_status = '定金'))
      and (p_filters->>'ready' is distinct from '1' or (not is_refund_or_cancelled and not legacy_partial_needs_reconcile and (fulfillment_mode = 'spot' or production_stage = '已完工' or partial_ready) and payment_status = '已付全款' and shipping_status = any(p_pending)))
      and (p_filters->>'shippedUnpaid' is distinct from '1' or (not is_refund_or_cancelled and payment_status = '定金' and shipping_status in ('部分发货', '已发货')))
      and (p_filters->>'pattern' is null or customer_name ilike p_filters->>'pattern' or contact ilike p_filters->>'pattern'
        or order_no ilike p_filters->>'pattern' or legacy_order_no ilike p_filters->>'pattern' or tracking_no ilike p_filters->>'pattern'
        or exists (select 1 from public.order_number_aliases a where a.order_id = o.id and a.order_no ilike p_filters->>'pattern')
        or exists (select 1 from public.order_shipments s where s.order_id = o.id and s.status = 'confirmed'
          and (s.batch_no ilike p_filters->>'pattern' or s.tracking_no ilike p_filters->>'pattern'
            or s.container_no ilike p_filters->>'pattern' or s.warehouse_snapshot ilike p_filters->>'pattern')))
  ), page as (
    select * from matched order by order_date desc, created_at desc, id desc limit p_limit offset p_offset
  )
  select jsonb_build_object('rows', coalesce(jsonb_agg(o order by o.order_date desc, o.created_at desc, o.id desc), '[]'::jsonb),
    'total', (select count(*) from matched), 'repeatIds', public.get_repeat_order_ids(array_agg(o.id)))
  from page join public.orders o using(id)
$$;

-- 7. Allow service_role to delete staff_roles entries from Settings UI
grant delete on public.staff_roles to service_role;
