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
returns trigger language plpgsql security invoker set search_path = public as $$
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
returns trigger language plpgsql security invoker set search_path = public as $$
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
