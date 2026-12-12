-- Normalize formatting for phone-like contacts and preserve opaque WeChat IDs.
create or replace function public.customer_match_key(p_contact text, p_name text, p_country text)
returns text language sql immutable set search_path = '' as $$
  with inputs as (
    select nullif(btrim(p_contact), '') as contact, nullif(btrim(p_name), '') as name,
      nullif(btrim(p_country), '') as country
  ), parts as (
    select *, regexp_replace(contact, '[^0-9]', '', 'g') as digits from inputs
  )
  select case
    when contact ~ '^\+?[0-9().[:space:]-]+$' and length(digits) between 7 and 18
      then 'contact:' || regexp_replace(digits, '^00', '')
    when contact is not null then 'contact:' || lower(contact)
    when name is not null and country is not null then 'name-country:' || lower(name) || '|' || lower(country)
  end from parts
$$;

-- Normalize only unambiguous existing keys. Conflicting records remain available
-- for manual review without deleting or combining notes and history.
with candidates as (
  select id, public.customer_match_key(contact, name, country) as key from public.customers
), unique_candidates as (
  select min(id::text)::uuid as id, key from candidates where key is not null group by key having count(*) = 1
)
update public.customers as customer set customer_key = candidate.key
from unique_candidates as candidate
where customer.id = candidate.id and customer.customer_key is distinct from candidate.key
  and not exists (select 1 from public.customers occupied where occupied.id <> customer.id and occupied.customer_key = candidate.key);

alter table public.orders
  add column customer_id uuid references public.customers(id) on delete set null,
  add column source_pi_id uuid references public.trade_documents(id) on delete set null,
  add column source_pi_revision integer,
  add column source_pi_version integer;
create unique index orders_source_pi_unique on public.orders(source_pi_id) where source_pi_id is not null;
create index orders_customer_id_idx on public.orders(customer_id) where customer_id is not null;

alter table public.trade_documents add column customer_id uuid references public.customers(id) on delete set null;
create index trade_documents_customer_id_idx on public.trade_documents(customer_id) where customer_id is not null;
alter table public.catalog_share_links
  add column customer_id uuid references public.customers(id) on delete set null,
  add column quote_snapshot jsonb;
create index catalog_share_links_customer_id_idx on public.catalog_share_links(customer_id) where customer_id is not null;

create or replace function public.refresh_customers_from_orders()
returns integer language sql set search_path = '' as $$
  with valid_orders as (
    select o.*, coalesce(c.customer_key, 'customer-id:' || c.id::text,
      public.customer_match_key(o.contact, o.customer_name, o.country)) as match_key
    from public.orders o left join public.customers c on c.id = o.customer_id
    where not o.is_refund_or_cancelled
  ), grouped as (
    select match_key,
      (array_agg(customer_name order by order_date desc, created_at desc) filter (where nullif(btrim(customer_name),'') is not null))[1] as name,
      (array_agg(contact order by order_date desc, created_at desc) filter (where nullif(btrim(contact),'') is not null))[1] as contact,
      (array_agg(country order by order_date desc, created_at desc) filter (where nullif(btrim(country),'') is not null))[1] as country,
      (array_agg(product_line order by order_date desc, created_at desc) filter (where nullif(btrim(product_line),'') is not null))[1] as product_line,
      min(order_date) as first_date, max(order_date) as last_date, count(*)::integer as order_count,
      sum(quantity)::integer as quantity_sum, sum(sales_amount_effective_rmb) as sales
    from valid_orders where match_key is not null group by match_key
  ), explicit_without_key as (
    update public.customers c set first_order_date = g.first_date, last_order_date = g.last_date,
      main_product_line = g.product_line, total_orders = g.order_count,
      total_quantity = g.quantity_sum, total_sales_rmb = g.sales
    from grouped g
    where c.customer_key is null and 'customer-id:' || c.id::text = g.match_key
    returning c.id
  ), ordinary as (
    insert into public.customers as c (
      customer_key, name, contact, country, first_order_date, last_order_date, main_product_line,
      total_orders, total_quantity, total_sales_rmb
    )
    select match_key, coalesce(name, contact, '未命名客户'), contact, country,
      first_date, last_date, product_line, order_count, quantity_sum, sales
    from grouped where match_key not like 'customer-id:%'
    on conflict (customer_key) where customer_key is not null do update set
      contact = coalesce(nullif(btrim(c.contact),''), excluded.contact),
      country = coalesce(nullif(btrim(c.country),''), excluded.country),
      first_order_date = excluded.first_order_date, last_order_date = excluded.last_order_date,
      main_product_line = excluded.main_product_line, total_orders = excluded.total_orders,
      total_quantity = excluded.total_quantity, total_sales_rmb = excluded.total_sales_rmb
    returning id
  ), zeroed as (
    update public.customers c set first_order_date = null, last_order_date = null, main_product_line = null,
      total_orders = 0, total_quantity = 0, total_sales_rmb = 0
    where (c.total_orders > 0 or c.last_order_date is not null or c.total_sales_rmb <> 0)
      and not exists (select 1 from grouped g
        where g.match_key = coalesce(c.customer_key, 'customer-id:' || c.id::text))
    returning c.id
  )
  select ((select count(*) from explicit_without_key) + (select count(*) from ordinary) +
    (select count(*) from zeroed))::integer
$$;

create function public.save_order_with_business_links(
  p_order_id uuid, p_expected_at timestamptz, p_order jsonb, p_items jsonb,
  p_customer_id uuid, p_source_pi_id uuid, p_source_pi_revision integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  source public.trade_documents;
  existing public.orders;
  saved jsonb;
  related_customer uuid := p_customer_id;
begin
  if p_source_pi_id is not null then
    if p_order_id is not null then raise exception '已有订单不可重新指定来源 PI'; end if;
    select * into source from public.trade_documents where id = p_source_pi_id for update;
    if not found or source.document_type <> 'pi' or source.status = 'void' then
      raise exception '该 PI 不可转单';
    end if;
    select * into existing from public.orders where source_pi_id = source.id or id = source.order_id
      order by (source_pi_id = source.id) desc nulls last limit 1;
    if found then
      return jsonb_build_object('id', existing.id, 'order_no', existing.order_no, 'alreadyConverted', true);
    end if;
    if p_source_pi_revision is distinct from source.revision then
      raise exception '来源 PI 已更新，请重新打开最新单据后转单';
    end if;
    related_customer := coalesce(related_customer, source.customer_id);
  end if;
  saved := public.save_order_with_catalog_items(p_order_id, p_expected_at, p_order, p_items);
  update public.orders set
    customer_id = related_customer,
    source_pi_id = coalesce(p_source_pi_id, source_pi_id),
    source_pi_revision = coalesce(source.revision, source_pi_revision),
    source_pi_version = coalesce(source.current_version, source_pi_version)
  where id = (saved->>'id')::uuid;
  return saved;
end $$;

create function public.save_trade_document_for_customer(
  p_id uuid, p_revision integer, p_type text, p_no text, p_date date,
  p_order_id uuid, p_source_id uuid, p_data jsonb, p_customer_id uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved jsonb;
  doc public.trade_documents;
begin
  saved := public.save_trade_document(p_id, p_revision, p_type, p_no, p_date, p_order_id, p_source_id, p_data);
  update public.trade_documents set customer_id = p_customer_id where id = (saved->>'id')::uuid returning * into doc;
  return to_jsonb(doc);
end $$;

create function public.find_customer_orders(p_customer_id uuid)
returns setof public.orders language sql stable security invoker set search_path = '' as $$
  select o.* from public.customers c join public.orders o
    on o.customer_id = c.id or (
      o.customer_id is null and c.customer_key = public.customer_match_key(o.contact,o.customer_name,o.country)
      and c.customer_key is not null
    )
  where c.id = p_customer_id
$$;

create function public.find_customer_trade_documents(p_customer_id uuid)
returns setof public.trade_documents language sql stable security invoker set search_path = '' as $$
  with linked_orders as (select id, source_pi_id from public.find_customer_orders(p_customer_id))
  select document.* from public.customers customer cross join public.trade_documents document
  where customer.id = p_customer_id and (
    document.customer_id = customer.id or (
      document.customer_id is null and (
        exists (select 1 from linked_orders where id = document.order_id or source_pi_id = document.id)
        or (
          document.order_id is null and customer.customer_key like 'contact:%'
          and customer.customer_key in (
            public.customer_match_key(document.data #>> '{buyer,phone}', null, null),
            public.customer_match_key(document.data #>> '{buyer,contact}', null, null)
          )
        )
      )
    )
  )
$$;

revoke all on function public.save_order_with_business_links(uuid,timestamptz,jsonb,jsonb,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.save_order_with_business_links(uuid,timestamptz,jsonb,jsonb,uuid,uuid,integer) to service_role;
revoke all on function public.save_trade_document_for_customer(uuid,integer,text,text,date,uuid,uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.save_trade_document_for_customer(uuid,integer,text,text,date,uuid,uuid,jsonb,uuid) to service_role;
revoke all on function public.find_customer_orders(uuid) from public, anon, authenticated;
grant execute on function public.find_customer_orders(uuid) to service_role;
revoke all on function public.find_customer_trade_documents(uuid) from public, anon, authenticated;
grant execute on function public.find_customer_trade_documents(uuid) to service_role;
