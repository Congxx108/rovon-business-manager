import { requireAuthorizedUser, authErrorResponse, invalidateCatalogCache } from '@/lib/catalog/auth';
import { readFactoryProducts, readProductCategories, saveClearanceBatch, saveFactoryProduct, deleteFactoryProducts, batchUpdateProductTags } from '@/lib/catalog/factoryRepository';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import { factoryFiltersFromQuery, filterFactoryProducts } from '@/lib/catalog/factoryCatalog';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  let filters;
  let registry;
  try {
    const params = new URL(request.url).searchParams;
    if (params.get('projection') === 'categories') {
      return Response.json(await readProductCategories(), { headers: { 'Cache-Control': 'no-store' } });
    }
    registry = (await readTaxonomySettings()).registry;
    filters = { ...factoryFiltersFromQuery(params, registry), search: params.get('search') || '', status: params.get('status') || 'all' };
    // Validate management fields before reading the repository, too.
    filterFactoryProducts([], filters, registry);
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  try { return Response.json(filterFactoryProducts(await readFactoryProducts(filters.businessLine || 'factory'), filters, registry), { headers: { 'Cache-Control': 'no-store' } }); } catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
export async function POST(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    const saved = body.clearanceBatch ? await saveClearanceBatch(body.clearanceBatch) : await saveFactoryProduct(body);
    invalidateCatalogCache();
    return Response.json(saved, { status: 201 });
  }
  catch (e) { return Response.json({ error: /23505|duplicate key/.test(e.message) ? '货号重复，请核对原款。' : e.message }, { status: e.status || 400 }); }
}
export async function PATCH(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    if (body?.action === 'tags') {
      const result = await batchUpdateProductTags(body.ids, { addTags: body.addTags, removeTags: body.removeTags });
      invalidateCatalogCache();
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json({ error: '不支持的批量操作。' }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e.message || '批量更新失败。' }, { status: e.status || 400 });
  }
}
export async function DELETE(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const res = await deleteFactoryProducts((await request.json()).items);
    invalidateCatalogCache();
    return Response.json(res);
  }
  catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
}
