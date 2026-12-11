import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactoryProducts, saveFactoryProduct, deleteFactoryProducts } from '@/lib/catalog/factoryRepository';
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
    registry = (await readTaxonomySettings()).registry;
    const params = new URL(request.url).searchParams;
    filters = { ...factoryFiltersFromQuery(params, registry), search: params.get('search') || '', status: params.get('status') || 'all' };
    // Validate management fields before reading the repository, too.
    filterFactoryProducts([], filters, registry);
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  try { return Response.json(filterFactoryProducts(await readFactoryProducts(), filters, registry), { headers: { 'Cache-Control': 'no-store' } }); } catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
export async function POST(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await saveFactoryProduct(await request.json()), { status: 201 }); }
  catch (e) { return Response.json({ error: /23505|duplicate key/.test(e.message) ? '货号重复，请核对原款。' : e.message }, { status: e.status || 400 }); }
}
export async function DELETE(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await deleteFactoryProducts((await request.json()).items)); }
  catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
}
