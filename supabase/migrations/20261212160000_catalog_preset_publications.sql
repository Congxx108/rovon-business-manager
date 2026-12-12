alter table public.catalog_share_links
  add column published_preset_id uuid unique references public.catalog_presets(id) on delete restrict,
  add column published_preset_updated_at timestamptz,
  add constraint catalog_share_publication_scope check (
    published_preset_id is null or (
      preset_id is not null and published_preset_id = preset_id
      and published_preset_updated_at is not null
      and customer_id is null and customer_contact = ''
      and expires_at is null and max_views = 0 and password_hash = ''
      and quote_snapshot is null and not allow_pdf_download
    )
  );

create function public.publish_catalog_preset_link(
  p_preset_id uuid,
  p_expected_updated_at timestamptz,
  p_title text,
  p_token text,
  p_short_code text,
  p_created_by uuid
) returns public.catalog_share_links
language plpgsql
security invoker
set search_path = ''
as $$
declare
  preset public.catalog_presets%rowtype;
  publication public.catalog_share_links%rowtype;
begin
  select * into preset from public.catalog_presets where id = p_preset_id for share;
  if not found or preset.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode = '40001', message = '预设已更新或删除，请重新预览。';
  end if;

  insert into public.catalog_share_links (
    token, short_code, title, customer_label, preset_id, source, filters, product_ids, currencies,
    watermark_enabled, watermark_text, created_by, published_preset_id, published_preset_updated_at
  ) values (
    p_token, p_short_code, p_title, 'ROVON', preset.id, preset.source, preset.filters,
    preset.product_ids, preset.currencies, true, 'ROVON Factory Showroom', p_created_by,
    preset.id, preset.updated_at
  )
  on conflict (published_preset_id) do update set
    title = excluded.title, source = excluded.source, filters = excluded.filters,
    product_ids = excluded.product_ids, currencies = excluded.currencies,
    published_preset_updated_at = excluded.published_preset_updated_at
  returning * into publication;

  return publication;
end;
$$;

revoke all on function public.publish_catalog_preset_link(uuid, timestamptz, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.publish_catalog_preset_link(uuid, timestamptz, text, text, text, uuid)
  to service_role;
