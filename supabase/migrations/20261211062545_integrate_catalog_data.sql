-- Install catalog tables alongside the operating system. Load the reviewed snapshot separately.
-- The source tables, numbering rules, and file keys must be preserved at cutover.

create table public.catalog_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source_profile_ids uuid[] not null check (cardinality(source_profile_ids) > 0),
  email text not null unique check (email = lower(btrim(email)) and email <> ''),
  role text not null check (role in ('owner','admin','assistant')),
  active boolean not null,
  full_name text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
alter table public.catalog_staff enable row level security;
revoke all on public.catalog_staff from public, anon, authenticated, service_role;
grant select on public.catalog_staff to service_role;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  catalog_key text not null default 'handbag' check (catalog_key = 'handbag'),
  category text not null default 'Handbags',
  title text not null default '',
  image_path text not null,
  image_url text not null,
  price_rmb numeric(10,2) not null check (price_rmb >= 0),
  manual_order integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index products_catalog_active_sort_idx on public.products (catalog_key, deleted_at, manual_order, price_rmb desc, product_code);
alter table public.products enable row level security;
revoke all on public.products from public, anon, authenticated, service_role;
grant select, insert, update on public.products to service_role;

create table public.catalog_settings (
  id text primary key default 'default' check (id not in ('catalog:schoolbag','catalog:men_bag','catalog:women_backpack')),
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.catalog_settings enable row level security;
revoke all on public.catalog_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.catalog_settings to service_role;

create function public.catalog_touch_updated_at() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;
revoke all on function public.catalog_touch_updated_at() from public, anon, authenticated;
grant execute on function public.catalog_touch_updated_at() to service_role;
create trigger products_touch_updated_at before update on public.products
for each row execute function public.catalog_touch_updated_at();
create trigger catalog_settings_touch_updated_at before update on public.catalog_settings
for each row execute function public.catalog_touch_updated_at();

-- Additive only: no UPDATE/DELETE of legacy products or images.
create table public.factory_products (
  id uuid primary key default gen_random_uuid(),
  sku text,
  category text not null check (category in ('travel','shoulder','chest_waist')),
  material text not null check (material in ('pu','coated_oxford','oxford','nylon')),
  listed boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint factory_sku_format check (sku is null or (sku = upper(btrim(sku)) and sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,31}$')),
  constraint factory_variants check (jsonb_typeof(data->'variants') = 'array' and jsonb_array_length(data->'variants') between 1 and 2)
);
create unique index factory_products_sku_unique on public.factory_products (upper(sku)) where sku is not null;
create index factory_products_catalog_idx on public.factory_products (category,listed,material);
alter table public.factory_products enable row level security;
-- New factory API is server-only and checks active internal profiles before using service_role.
-- No public or direct browser table API access is added.
revoke all on public.factory_products from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.factory_products to service_role;
comment on table public.factory_products is 'Factory styles; legacy products remain in products. data contains images, variants, colors and optional feature. listed is reversible catalog status.';

-- Extend fixed enums without rewriting any existing product or setting row.
alter table public.factory_products drop constraint if exists factory_products_category_check;
alter table public.factory_products drop constraint if exists factory_products_material_check;
alter table public.factory_products add constraint factory_products_category_check
  check (category ~ '^[a-z][a-z0-9_]{0,31}$' and category not in ('__proto__','prototype','constructor'));
alter table public.factory_products add constraint factory_products_material_check
  check (material ~ '^[a-z][a-z0-9_]{0,31}$' and material not in ('__proto__','prototype','constructor'));

-- The application saves an authenticated, validated registry in factory:taxonomy.
-- SQL guards also protect references across server instances and stale clients.
create or replace function public.validate_factory_product_taxonomy()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare registry jsonb; previous_category text; previous_material text;
begin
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
revoke all on function public.validate_factory_product_taxonomy() from public, anon, authenticated;
grant execute on function public.validate_factory_product_taxonomy() to service_role;
drop trigger if exists validate_factory_product_taxonomy on public.factory_products;
create trigger validate_factory_product_taxonomy before insert or update of category,material on public.factory_products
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
  if exists (select 1 from public.factory_products p where not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = p.category)
       or not exists (select 1 from jsonb_array_elements(registry->'materials') item where item->>'key' = p.material)) then
    raise exception 'Factory classification is referenced by a product; disable it instead';
  end if;
  select settings->'templates' into templates from public.catalog_settings where id = 'factory:global';
  if exists (select 1 from jsonb_each(coalesce(templates,'{}'::jsonb)) t where exists (select 1 from jsonb_each_text(t.value) slot where nullif(slot.value,'') is not null)
       and not exists (select 1 from jsonb_array_elements(registry->'categories') item where item->>'key' = t.key)) then
    raise exception 'Factory category is referenced by a template';
  end if;
  return new;
end $$;
revoke all on function public.guard_factory_taxonomy_references() from public, anon, authenticated;
grant execute on function public.guard_factory_taxonomy_references() to service_role;
drop trigger if exists guard_factory_taxonomy_references on public.catalog_settings;
create trigger guard_factory_taxonomy_references before insert or update or delete on public.catalog_settings
for each row execute function public.guard_factory_taxonomy_references();

-- Formal numbers remain occupied. Deleted reservations keep their request history.
create table public.factory_sku_ledger (
  entry_id uuid primary key default gen_random_uuid(),
  sku text not null check (sku ~ '^[1-9][0-9]{3}$' and right(sku, 3) <> '000'),
  product_id uuid unique,
  category text,
  prefix text,
  issued_at timestamptz not null default now(),
  released_at timestamptz,
  check ((category is null) = (prefix is null))
);
create unique index factory_sku_ledger_occupied_idx on public.factory_sku_ledger (sku) where released_at is null;
alter table public.factory_sku_ledger enable row level security;
revoke all on public.factory_sku_ledger from public, anon, authenticated, service_role;
grant select, insert on public.factory_sku_ledger to service_role;
grant update (released_at) on public.factory_sku_ledger to service_role;

create function public.guard_factory_numbering_taxonomy()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare categories jsonb; category_entry jsonb; ranges jsonb;
begin
  if new.id <> 'factory:taxonomy' then return new; end if;
  perform pg_advisory_xact_lock(71007, 1);
  categories := new.settings #> '{registry,categories}';
  for category_entry in select value from jsonb_array_elements(categories)
  loop
    if not (category_entry ?| array['skuPrefix','skuRanges','skuActiveRange']) then continue; end if;
    ranges := category_entry->'skuRanges';
    if coalesce(category_entry->>'skuPrefix','') !~ '^[A-Z]{2,6}$' or jsonb_typeof(ranges) is distinct from 'array'
       or not coalesce(ranges @> jsonb_build_array(category_entry->'skuActiveRange'),false)
       or coalesce(category_entry->'skuActiveRange','null'::jsonb)::text !~ '^[1-9]$' then
      raise exception '请填写有效的英文缩写、分配号段并选择当前发号段。';
    end if;
    if exists (select 1 from jsonb_array_elements(ranges) d where d::text !~ '^[1-9]$') then
      raise exception '号段首位必须为 1–9 的数字。';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(categories) c where c ? 'skuPrefix' group by c->>'skuPrefix' having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(categories) c cross join lateral jsonb_array_elements(c->'skuRanges') d group by d having count(*) > 1) then
    raise exception '英文缩写和每个首位数字只能分配给一个品类。';
  end if;
  if exists (
    select 1 from public.factory_sku_ledger l where l.released_at is null and l.prefix is not null and not exists (
      select 1 from jsonb_array_elements(categories) c where c->>'key' = l.category
        and c->>'skuPrefix' = l.prefix and c->'skuRanges' @> jsonb_build_array(left(l.sku,1)::int)
    )
  ) then raise exception '已发号的品类缩写及已使用号段不能移除或改配。'; end if;
  return new;
end $$;
revoke all on function public.guard_factory_numbering_taxonomy() from public, anon, authenticated;
grant execute on function public.guard_factory_numbering_taxonomy() to service_role;
create trigger guard_factory_numbering_taxonomy before insert or update on public.catalog_settings
for each row execute function public.guard_factory_numbering_taxonomy();

create function public.guard_and_issue_factory_sku()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  categories jsonb; c jsonb; digit int; old_sku text; alias_sku text;
  was_numbered boolean := false; was_locked boolean := false; lock_specs boolean;
  variants jsonb; spec_type text; labels text[];
begin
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
revoke all on function public.guard_and_issue_factory_sku() from public, anon, authenticated;
grant execute on function public.guard_and_issue_factory_sku() to service_role;
create trigger guard_and_issue_factory_sku before insert or update on public.factory_products
for each row execute function public.guard_and_issue_factory_sku();

create function public.release_factory_sku_reservation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not old.listed and old.data->'numbered' = 'true'::jsonb and old.data->'specsLocked' = 'false'::jsonb then
    perform pg_advisory_xact_lock(71007, 1);
    update public.factory_sku_ledger set released_at = clock_timestamp()
    where product_id = old.id and sku = old.sku and released_at is null;
  end if;
  return old;
end $$;
revoke all on function public.release_factory_sku_reservation() from public, anon, authenticated;
grant execute on function public.release_factory_sku_reservation() to service_role;
create trigger release_factory_sku_reservation after delete on public.factory_products
for each row execute function public.release_factory_sku_reservation();

-- Exact reviewed numbers only. The taxonomy/version checks and all updates share one transaction.
create function public.apply_factory_sku_plan(p_plan jsonb, p_taxonomy_version timestamptz)
returns int language plpgsql security invoker set search_path = '' as $$
declare item jsonb; p public.factory_products; v jsonb; next_version timestamptz; status_count int := 0;
begin
  if jsonb_typeof(p_plan) is distinct from 'array' or jsonb_array_length(p_plan) not between 1 and 1000 then
    raise exception '请选择 1–1000 个已核对的货号。';
  end if;
  lock table public.factory_products in share row exclusive mode;
  perform pg_advisory_xact_lock(71007, 1);
  if p_taxonomy_version is distinct from (select updated_at from public.catalog_settings where id = 'factory:taxonomy') then
    raise exception '号段或品类配置已变，请重新生成核对表。';
  end if;
  for item in select * from jsonb_array_elements(p_plan)
  loop
    select * into p from public.factory_products where id = (item->>'id')::uuid;
    if not found or p.updated_at is distinct from (item->>'updatedAt')::timestamptz
       or p.category is distinct from item->>'category' or p.sku is not null
       or p.data->>'deletionPending' = 'true' then
      raise exception '产品资料已变，请重新核对货号分配表。';
    end if;
    if item->>'sku' is null then raise exception '核对记录缺少拟分配货号。'; end if;
    v := (p.data - 'variantType') || jsonb_build_object('numbered',true,'specsLocked',true);
    if jsonb_array_length(p.data->'variants') = 2 then
      select jsonb_set(v,'{variants}',jsonb_agg(variant || jsonb_build_object('suffix',item->'suffixes'->((n-1)::int)) order by n))
      into v from jsonb_array_elements(p.data->'variants') with ordinality items(variant,n);
      v := v || jsonb_build_object('variantType',item->>'variantType');
    end if;
    next_version := greatest(clock_timestamp(), p.updated_at + interval '1 millisecond');
    update public.factory_products set sku = item->>'sku',
      data = v || jsonb_build_object('updatedAt',next_version), updated_at = next_version
    where id = p.id;
    status_count := status_count + 1;
  end loop;
  return status_count;
end $$;
revoke all on function public.apply_factory_sku_plan(jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.apply_factory_sku_plan(jsonb,timestamptz) to service_role;

-- The two catalog buckets retain the existing public product/template URLs.
-- The existing private trade-document-files bucket and its access remain independent.
insert into storage.buckets (id, name, public) values
  ('catalog-product-images','catalog-product-images',true),
  ('catalog-template-assets','catalog-template-assets',true);
