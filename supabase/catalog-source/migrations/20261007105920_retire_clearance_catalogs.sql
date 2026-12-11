-- Block new writes from old clients before the audited Storage/API purge.
-- NOT VALID allows the one existing retired row/settings to remain until purge.
alter table public.products add constraint products_current_clearance_catalog
  check (catalog_key = 'handbag') not valid;
alter table public.catalog_settings add constraint catalog_settings_current_clearance
  check (id not in ('catalog:schoolbag', 'catalog:men_bag', 'catalog:women_backpack')) not valid;
