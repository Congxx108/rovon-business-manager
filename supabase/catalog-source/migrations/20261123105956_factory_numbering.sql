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

-- Coordinate setup with product writes. Seed the old numeric codes without reclassifying them.
lock table public.factory_products in share row exclusive mode;
insert into public.factory_sku_ledger (sku)
select sku from public.factory_products where sku ~ '^[1-9][0-9]{3}$' and right(sku, 3) <> '000';

do $$
declare saved jsonb; categories jsonb; initial record;
begin
  perform pg_advisory_xact_lock(71007, 1);
  select settings into saved from public.catalog_settings where id = 'factory:taxonomy';
  if saved is null then
    saved := '{"version":1,"registry":{"categories":[],"materials":[
      {"key":"pu","zh":"PU 仿皮","en":"PU Leather","active":true,"fontPreset":"pu","texture":"pu"},
      {"key":"coated_oxford","zh":"皮膜牛津布","en":"PU-Coated Oxford","active":true,"fontPreset":"coated_oxford","texture":"coated_oxford"},
      {"key":"oxford","zh":"牛津布","en":"Oxford Fabric","active":true,"fontPreset":"oxford","texture":"oxford"},
      {"key":"nylon","zh":"尼龙","en":"Nylon","active":true,"fontPreset":"nylon","texture":"nylon"}
    ]}}'::jsonb;
  end if;
  categories := saved #> '{registry,categories}';
  for initial in select * from (values
    ('travel','旅行包','Travel Bags','TR',1),
    ('backpack','双肩包','Backpacks','BP',2),
    ('shoulder','单肩／斜挎包','Shoulder & Crossbody Bags','SC',3),
    ('chest_waist','胸腰包','Chest & Waist Bags','CW',4)
  ) as defaults(key, zh, en, prefix, digit)
  loop
    if exists (select 1 from jsonb_array_elements(categories) c where c->>'key' = initial.key or c->>'zh' = initial.zh or lower(c->>'en') = lower(initial.en)) then
      select jsonb_agg(case
        when (c->>'key' = initial.key or c->>'zh' = initial.zh or lower(c->>'en') = lower(initial.en)) and not (c ? 'skuPrefix')
        then c || jsonb_build_object('skuPrefix',initial.prefix,'skuRanges',jsonb_build_array(initial.digit),'skuActiveRange',initial.digit)
        else c end order by n)
      into categories from jsonb_array_elements(categories) with ordinality items(c,n);
    else
      categories := categories || jsonb_build_array(jsonb_build_object('key',initial.key,'zh',initial.zh,'en',initial.en,'active',true,
        'skuPrefix',initial.prefix,'skuRanges',jsonb_build_array(initial.digit),'skuActiveRange',initial.digit));
    end if;
  end loop;
  insert into public.catalog_settings (id,settings,updated_at)
  values ('factory:taxonomy', jsonb_set(saved,'{registry,categories}',categories),clock_timestamp())
  on conflict (id) do update set settings = excluded.settings, updated_at = excluded.updated_at;
end $$;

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
