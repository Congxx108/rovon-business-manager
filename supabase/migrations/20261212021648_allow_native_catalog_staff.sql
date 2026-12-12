-- Accounts granted access after consolidation have no legacy catalog profile.
alter table public.catalog_staff
  drop constraint catalog_staff_source_profile_ids_check,
  alter column source_profile_ids set default '{}'::uuid[];
