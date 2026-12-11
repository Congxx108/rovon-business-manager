-- Daily lead statistics moved to SaleSmartly. Reject records outside the verified CSV archive.
do $migration$
declare
  archive_checksum text;
begin
  if to_regclass('public.daily_leads') is not null then
    perform set_config('lock_timeout', '10s', true);
    perform set_config('TimeZone', 'UTC', true);
    lock table public.daily_leads in access exclusive mode;

    select md5(jsonb_agg(to_jsonb(lead) order by lead.id)::text)
      into archive_checksum
      from public.daily_leads as lead;

    if archive_checksum is not null and archive_checksum <> '1361a069e129bf1ecf88f21fe84dd79a' then
      raise exception 'daily_leads differs from the verified CSV archive';
    end if;

    drop table public.daily_leads restrict;
  end if;

  drop function if exists public.recalculate_daily_leads_trigger() restrict;
  drop function if exists public.recalculate_daily_leads() restrict;
  drop function if exists public.calculate_daily_lead_increases(date, integer, integer, integer, integer, integer, uuid) restrict;
end;
$migration$;
