import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { updateCatalogShare, deleteCatalogShare } from '@/lib/catalog/catalogShareRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params;
    const body = await request.json();
    const share = await updateCatalogShare(id, body || {});
    return Response.json({ share }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '分享链接更新失败。' }, { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function DELETE(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params;
    const result = await deleteCatalogShare(id);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '分享链接删除失败。' }, { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } });
  }
}
