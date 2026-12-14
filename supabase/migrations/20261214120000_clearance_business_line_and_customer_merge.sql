-- Additive migration:
-- 1. Unify clearance (尾货) items into factory_products via business_line = 'clearance'
--    without polluting factory SKU ledger or factory taxonomy constraints.
-- 2. Idempotently copy active legacy rows from public.products (keeps public.products intact).
-- 3. Add transactional public.merge_customers(p_source_id, p_target_id) RPC for service_role.

alter table public.factory_products
  add column if not exists business_line text not null default 'factory'
  check (business_line in ('factory', 'clearance'));

create index if not exists factory_products_business_line_idx
  on public.factory_products (business_line, listed, category);

-- Factory taxonomy rules only constrain business_line = 'factory' rows.
create or replace function public.validate_factory_product_taxonomy()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare registry jsonb; previous_category text; previous_material text;
begin
  if new.business_line = 'clearance' then
    return new;
  end if;
  perform pg_advisory_xact_lock(71007, 1);
  select settings->'registry' into registry from public.catalog_settings where id = 'factory:taxonomy';
  if tg_op = 'UPDATE' then previous_category := old.category; previous_material := old.material; end if;
  if registry is null then
    if new.category not in ('travel','shoulder','chest_waist') or new.material not in ('pu','coated_oxford','oxford','nylon') then
      raise exception 'Factory classification has not been configured';
    end if;
  else
    if not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = new.category and (item->>'active' = 'true' or new.category = previous_category)) then
      raise exception 'Factory category is missing or inactive';
    end if;
    if not exists (select 1 from jsonb_array_elements(registry->'materials') item where item->>'key' = new.material and (item->>'active' = 'true' or new.material = previous_material)) then
      raise exception 'Factory material is missing or inactive';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists validate_factory_product_taxonomy on public.factory_products;
create trigger validate_factory_product_taxonomy
  before insert or update of business_line,category,material on public.factory_products
  for each row execute function public.validate_factory_product_taxonomy();

create or replace function public.guard_factory_taxonomy_references()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare registry jsonb; templates jsonb;
begin
  if tg_op <> 'DELETE' and new.id = 'factory:global' then
    perform pg_advisory_xact_lock(71007, 1);
    select settings->'registry' into registry from public.catalog_settings where id = 'factory:taxonomy';
    if registry is not null and exists (select 1 from jsonb_each(coalesce(new.settings->'templates','{}'::jsonb)) t where exists (select 1 from jsonb_each_text(t.value) slot where nullif(slot.value,'') is not null)
         and not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = t.key)) then
      raise exception 'Factory template category has been removed';
    end if;
    return new;
  end if;
  if coalesce(new.id, old.id) <> 'factory:taxonomy' then return coalesce(new, old); end if;
  perform pg_advisory_xact_lock(71007, 1);
  if tg_op = 'DELETE' then raise exception 'Factory taxonomy cannot be deleted; disable unused entries instead'; end if;
  registry := new.settings->'registry';
  if jsonb_typeof(registry->'categories') is distinct from 'array' or jsonb_typeof(registry->'materials') is distinct from 'array' then raise exception 'Invalid factory taxonomy'; end if;
  if exists (select 1 from public.factory_products p where p.business_line = 'factory'
       and (not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = p.category)
         or not exists (select 1 from jsonb_array_elements(registry->'materials') item where item->>'key' = p.material))) then
    raise exception 'Factory classification is referenced by a product; disable it instead';
  end if;
  select settings->'templates' into templates from public.catalog_settings where id = 'factory:global';
  if exists (select 1 from jsonb_each(coalesce(templates,'{}'::jsonb)) t where exists (select 1 from jsonb_each_text(t.value) slot where nullif(slot.value,'') is not null)
       and not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = t.key)) then
    raise exception 'Factory category is referenced by a template';
  end if;
  return new;
end $$;

-- Factory SKU numbering trigger skips clearance rows (lightweight ROVON-NNN codes),
-- while still protecting numbered factory items from being converted to clearance.
create or replace function public.guard_and_issue_factory_sku()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  categories jsonb; c jsonb; digit int; old_sku text; alias_sku text;
  was_numbered boolean := false; was_locked boolean := false; lock_specs boolean;
  variants jsonb; spec_type text; labels text[];
begin
  if new.business_line = 'clearance' then
    if tg_op = 'UPDATE' and old.business_line = 'factory' and (old.data->'numbered' is not distinct from 'true'::jsonb) then
      raise exception '已发号工厂产品不可转为尾货。';
    end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(71007, 1);
  select settings #> '{registry,categories}' into categories from public.catalog_settings where id = 'factory:taxonomy';
  if tg_op = 'UPDATE' then
    old_sku := old.sku;
    was_numbered := (old.data->'numbered' is not distinct from 'true'::jsonb);
    was_locked := was_numbered and (old.data->'specsLocked' is distinct from 'false'::jsonb);
    alias_sku := nullif(old.data->>'legacySku','');
  end if;
  if new.data->'numbered' is distinct from 'true'::jsonb then
    if was_numbered then raise exception '已发号产品的正式货号不能移除。'; end if;
    if new.sku is distinct from old_sku and exists (select 1 from jsonb_array_elements(categories) row where row ? 'skuPrefix') then
      raise exception '正式货号由系统分配，请使用「确认发号」。';
    end if;
    return new;
  end if;
  if was_numbered and (new.sku is distinct from old_sku or new.category is distinct from old.category) then
    raise exception '该产品的正式货号和品类已锁定。';
  end if;
  if was_locked and (new.data->>'variantType' is distinct from old.data->>'variantType'
     or jsonb_array_length(new.data->'variants') <> jsonb_array_length(old.data->'variants')) then
    raise exception '已上架或已确认的规格类型和数量已锁定。';
  end if;
  select item into c from jsonb_array_elements(categories) item where item->>'key' = new.category;
  if c->>'skuPrefix' is null or (not was_numbered and c->>'active' is distinct from 'true') then
    raise exception '请为启用的品类配置发号段。';
  end if;
  variants := new.data->'variants';
  if jsonb_typeof(variants) is distinct from 'array' or jsonb_array_length(variants) not between 1 and 2 then
    raise exception '每款必须有一到两个规格。';
  end if;
  spec_type := new.data->>'variantType';
  lock_specs := was_locked or new.listed or (not was_numbered and new.data->'specsLocked' is distinct from 'false'::jsonb);
  if jsonb_array_length(variants) = 2 then
    labels := case spec_type when 'size' then array['Small','Large'] when 'orientation' then array['Horizontal','Vertical'] end;
    if spec_type is not null and labels is null then raise exception '请选择有效的规格类型。'; end if;
    if labels is not null and variants @> '[{"suffix":1},{"suffix":2}]'::jsonb then
      select jsonb_agg(v || jsonb_build_object('name',labels[(v->>'suffix')::int]) order by n)
      into variants from jsonb_array_elements(variants) with ordinality items(v,n);
    elsif lock_specs or exists (select 1 from jsonb_array_elements(variants) v where v ? 'suffix') then
      raise exception '请确认规格类型，并将两条规格分别绑定 -1 和 -2。';
    end if;
  elsif spec_type is not null or variants->0 ? 'suffix' then
    raise exception '单规格使用四位正式货号。';
  end if;
  if not was_numbered then
    if new.sku is null then
      digit := (c->>'skuActiveRange')::int;
      select candidate::text into new.sku from generate_series(digit * 1000 + 1, digit * 1000 + 999) candidate
      where not exists (select 1 from public.factory_sku_ledger l where l.sku = candidate::text and l.released_at is null)
      order by candidate limit 1;
      if new.sku is null then raise exception '% 号段已用满，请在品类管理启用该品类的新号段。', digit; end if;
    end if;
    if new.sku !~ '^[1-9][0-9]{3}$' or right(new.sku,3) = '000'
       or not (c->'skuRanges' @> jsonb_build_array(left(new.sku,1)::int)) then
      raise exception '正式货号与品类号段不符。';
    end if;
    if exists (select 1 from public.factory_sku_ledger where sku = new.sku and released_at is null) then
      raise unique_violation using message = '该正式货号已使用。';
    end if;
    insert into public.factory_sku_ledger (sku,product_id,category,prefix) values (new.sku,new.id,new.category,c->>'skuPrefix');
    alias_sku := coalesce(alias_sku,old_sku);
  end if;
  new.data := (new.data - 'legacySku') || jsonb_build_object('sku',new.sku,'variants',variants,'specsLocked',lock_specs);
  if alias_sku is not null then new.data := new.data || jsonb_build_object('legacySku',alias_sku); end if;
  return new;
end $$;

-- Idempotently copy active legacy clearance products from public.products into factory_products.
-- Existing public.products rows are preserved untouched for safe rollback.
insert into public.factory_products (id, business_line, sku, category, material, listed, data, created_at, updated_at)
select
  p.id,
  'clearance',
  case
    when upper(btrim(p.product_code)) ~ '^[A-Z0-9][A-Z0-9._/-]{0,31}$'
      and not exists (
        select 1 from public.factory_products fp
        where fp.id <> p.id and upper(fp.sku) = upper(btrim(p.product_code))
      )
      then upper(btrim(p.product_code))
    else null
  end as sku,
  'clearance',
  'clearance',
  true,
  jsonb_build_object(
    'id', p.id,
    'businessLine', 'clearance',
    'sku', upper(btrim(p.product_code)),
    'title', coalesce(p.title, ''),
    'category', 'clearance',
    'material', 'clearance',
    'gender', 'female',
    'images', case when coalesce(p.image_url, '') <> '' then jsonb_build_array(p.image_url) else '[]'::jsonb end,
    'mainImage', coalesce(p.image_url, ''),
    'imageScale', 1,
    'variants', jsonb_build_array(
      jsonb_build_object(
        'name', '',
        'l', null,
        'h', null,
        'w', null,
        'priceCny', p.price_rmb,
        'weightKg', null,
        'image', ''
      )
    ),
    'colors', '[]'::jsonb,
    'feature', jsonb_build_object('text', '', 'icon', 'generic'),
    'listed', true,
    'isBestSeller', false,
    'stockQty', null,
    'manualOrder', p.manual_order,
    'legacyImagePath', p.image_path,
    'createdAt', p.created_at,
    'updatedAt', p.updated_at
  ),
  p.created_at,
  p.updated_at
from public.products p
where p.deleted_at is null
on conflict (id) do nothing;

-- Transactional customer deduplication / merge RPC (service_role only).
create or replace function public.merge_customers(
  p_source_id uuid,
  p_target_id uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_source public.customers;
  v_target public.customers;
  v_orders integer := 0;
  v_docs integer := 0;
  v_followups integer := 0;
  v_shares integer := 0;
  v_merged_remark text;
  v_source_note text;
begin
  if p_source_id is null or p_target_id is null then
    raise exception '请选择待合并的源客户与目标客户';
  end if;
  if p_source_id = p_target_id then
    raise exception '不能将客户合并到自身';
  end if;

  -- Lock in deterministic order to avoid deadlocks.
  perform 1 from public.customers
  where id in (p_source_id, p_target_id)
  order by id
  for update;

  select * into v_source from public.customers where id = p_source_id;
  if not found then
    raise exception '源客户不存在或已被合并';
  end if;
  select * into v_target from public.customers where id = p_target_id;
  if not found then
    raise exception '目标客户不存在';
  end if;

  -- 1. Rebind orders explicitly linked to source OR unlinked orders matching source's match key.
  update public.orders o
  set customer_id = p_target_id
  where o.customer_id = p_source_id
     or (
       o.customer_id is null
       and v_source.customer_key is not null
       and public.customer_match_key(o.contact, o.customer_name, o.country) = v_source.customer_key
     );
  get diagnostics v_orders = row_count;

  -- 2. Rebind trade documents, followups, and share links.
  update public.trade_documents set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_docs = row_count;

  update public.customer_followups set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_followups = row_count;

  update public.catalog_share_links set customer_id = p_target_id where customer_id = p_source_id;
  get diagnostics v_shares = row_count;

  -- 3. Preserve non-empty source metadata & remark onto target.
  v_source_note := concat_ws(' / ',
    nullif(btrim(v_source.name), ''),
    nullif(btrim(v_source.contact), ''),
    nullif(btrim(v_source.remark), '')
  );
  if nullif(btrim(v_source_note), '') is not null then
    v_merged_remark := case
      when nullif(btrim(v_target.remark), '') is not null
        then btrim(v_target.remark) || E'\n[已合并记录] ' || v_source_note
      else '[已合并记录] ' || v_source_note
    end;
  else
    v_merged_remark := v_target.remark;
  end if;

  update public.customers
  set
    contact = coalesce(nullif(btrim(contact), ''), v_source.contact),
    country = coalesce(nullif(btrim(country), ''), v_source.country),
    remark = v_merged_remark,
    next_follow_date = case
      when next_follow_date is null then v_source.next_follow_date
      when v_source.next_follow_date is null then next_follow_date
      else least(next_follow_date, v_source.next_follow_date)
    end,
    last_follow_date = case
      when last_follow_date is null then v_source.last_follow_date
      when v_source.last_follow_date is null then last_follow_date
      else greatest(last_follow_date, v_source.last_follow_date)
    end,
    last_follow_result = case
      when last_follow_date is null then coalesce(last_follow_result, v_source.last_follow_result)
      when v_source.last_follow_date is not null and v_source.last_follow_date > last_follow_date
        then coalesce(v_source.last_follow_result, last_follow_result)
      else last_follow_result
    end,
    default_buyer_name = coalesce(nullif(btrim(default_buyer_name), ''), v_source.default_buyer_name),
    default_buyer_address = coalesce(nullif(btrim(default_buyer_address), ''), v_source.default_buyer_address),
    default_currency = coalesce(nullif(btrim(default_currency), ''), v_source.default_currency),
    default_incoterm = coalesce(nullif(btrim(default_incoterm), ''), v_source.default_incoterm),
    default_payment_terms = coalesce(nullif(btrim(default_payment_terms), ''), v_source.default_payment_terms)
  where id = p_target_id;

  -- 4. Remove duplicate source customer row and recompute target stats atomically.
  delete from public.customers where id = p_source_id;

  perform public.refresh_customer_stats_for_keys(
    array_remove(array[v_target.customer_key, v_source.customer_key], null),
    array[p_target_id]
  );

  return jsonb_build_object(
    'sourceId', p_source_id,
    'targetId', p_target_id,
    'mergedOrders', v_orders,
    'mergedDocs', v_docs,
    'mergedFollowups', v_followups,
    'mergedShares', v_shares
  );
end $$;

revoke all on function public.merge_customers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_customers(uuid, uuid) to service_role;
