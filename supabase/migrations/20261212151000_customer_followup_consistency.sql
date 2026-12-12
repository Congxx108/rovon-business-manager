-- Keep historical communication, the current reminder and the customer note independent.
create function public.save_customer_followup(
  p_customer_id uuid, p_date date, p_channel text, p_action text, p_result text,
  p_summary text, p_next_date date, p_clear_reminder boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  customer public.customers;
begin
  select * into customer from public.customers where id = p_customer_id for update;
  if not found then raise exception '客户不存在'; end if;
  if p_next_date < p_date or (p_next_date is not null and p_clear_reminder) then
    raise exception '请核对下次联系日期和取消提醒选项';
  end if;

  insert into public.customer_followups (
    customer_id, follow_date, channel, action_type, result, summary, next_follow_date
  ) values (p_customer_id, p_date, p_channel, p_action, p_result, p_summary, p_next_date);

  if customer.last_follow_date is null or p_date >= customer.last_follow_date then
    update public.customers set
      last_follow_date = p_date,
      last_follow_result = coalesce(nullif(p_result, ''), p_action),
      next_follow_date = case when p_clear_reminder then null else coalesce(p_next_date, customer.next_follow_date) end
    where id = p_customer_id;
  end if;
end $$;

create function public.remove_customer_followup(p_customer_id uuid, p_followup_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  customer public.customers;
  newest public.customer_followups;
begin
  select * into customer from public.customers where id = p_customer_id for update;
  if not found then raise exception '客户不存在'; end if;
  select * into newest from public.customer_followups where customer_id = p_customer_id
    order by follow_date desc, created_at desc, id desc limit 1;
  delete from public.customer_followups where customer_id = p_customer_id and id = p_followup_id;
  if found and newest.id = p_followup_id and customer.last_follow_date = newest.follow_date
    and customer.last_follow_result = coalesce(nullif(newest.result, ''), newest.action_type) then
    select * into newest from public.customer_followups where customer_id = p_customer_id
      order by follow_date desc, created_at desc, id desc limit 1;
    update public.customers set
      last_follow_date = newest.follow_date,
      last_follow_result = coalesce(nullif(newest.result, ''), newest.action_type)
    where id = p_customer_id;
  end if;
end $$;

revoke all on function public.save_customer_followup(uuid,date,text,text,text,text,date,boolean) from public, anon, authenticated;
grant execute on function public.save_customer_followup(uuid,date,text,text,text,text,date,boolean) to service_role;
revoke all on function public.remove_customer_followup(uuid,uuid) from public, anon, authenticated;
grant execute on function public.remove_customer_followup(uuid,uuid) to service_role;
