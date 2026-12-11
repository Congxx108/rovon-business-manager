-- Apply only after scripts/retire-clearance-catalogs.mjs succeeds.
-- The purge uses the Storage API and exact row/version filters, not SQL storage deletes.
alter table public.products validate constraint products_current_clearance_catalog;
alter table public.catalog_settings validate constraint catalog_settings_current_clearance;
