import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactorySettings } from '@/lib/catalog/factoryRepository';
import { listCatalogPresets, createCatalogPreset } from '@/lib/catalog/catalogPresetRepository';
import { listPresetPublications } from '@/lib/catalog/catalogShareRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const [presets, publications] = await Promise.all([listCatalogPresets(), listPresetPublications()]);
    const byPreset = new Map(publications.map(share => [share.publishedPresetId, share]));
    return Response.json({ presets: presets.map(preset => ({
      ...preset, publication: byPreset.get(preset.id) || null,
    })) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '预设读取失败。' }, { status: e.status || 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function POST(request) {
  let user;
  try { user = await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    const settings = await readFactorySettings();
    const preset = await createCatalogPreset(body, settings, user.id);
    return Response.json({ preset }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '预设保存失败。' }, { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } });
  }
}
