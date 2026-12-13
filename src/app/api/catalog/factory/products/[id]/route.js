import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactoryProducts, saveFactoryProduct, deleteFactoryProducts } from '@/lib/catalog/factoryRepository';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function PATCH(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (body.action === 'status') {
      const previous = (await readFactoryProducts()).find(p => p.id === id);
      if (!previous) return Response.json({ error: '产品不存在。' }, { status: 404 });
      return Response.json(await saveFactoryProduct({ ...previous, listed: body.listed === true, updatedAt: body.updatedAt }, id));
    }
    if (body.action === 'bestseller') {
      const previous = (await readFactoryProducts()).find(p => p.id === id);
      if (!previous) return Response.json({ error: '产品不存在。' }, { status: 404 });
      return Response.json(await saveFactoryProduct({ ...previous, isBestSeller: body.isBestSeller === true, updatedAt: body.updatedAt }, id));
    }
    return Response.json(await saveFactoryProduct(body, id));
  } catch (e) { return Response.json({ error: /23505|duplicate key/.test(e.message) ? '货号重复，请核对原款。' : e.message }, { status: e.status || 400 }); }
}
export async function DELETE(request, context) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const { id } = await context.params, { updatedAt } = await request.json();
    return Response.json(await deleteFactoryProducts([{ id, updatedAt }]));
  } catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
}
