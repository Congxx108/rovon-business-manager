import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactorySettings } from '@/lib/catalog/factoryRepository';
import { updateCatalogPreset, deleteCatalogPreset } from '@/lib/catalog/catalogPresetRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params;
    const body = await request.json();
    const settings = await readFactorySettings();
    const preset = await updateCatalogPreset(id, body, settings);
    return Response.json({ preset }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '预设更新失败。' }, { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function DELETE(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params;
    const result = await deleteCatalogPreset(id);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '预设删除失败。' }, { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } });
  }
}
