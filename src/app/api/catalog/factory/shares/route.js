import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactoryProducts, readFactorySettings } from '@/lib/catalog/factoryRepository';
import { resolveFactoryExportScope } from '@/lib/catalog/factorySelection';
import { normalizeFactoryFilters, selectCatalogProducts } from '@/lib/catalog/factoryCatalog';
import { listCatalogShares, createCatalogShare } from '@/lib/catalog/catalogShareRepository';
import { createShareQuoteSnapshot } from '@/lib/catalog/catalogShareResolver';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const [records, settings] = await Promise.all([listCatalogShares(), readFactorySettings()]);
    const shares = records.map(share => {
      if (share.status !== 'active' || share.source !== 'filters') return share;
      try {
        normalizeFactoryFilters(share.filters ?? false, settings);
        return share;
      } catch {
        return { ...share, status: 'scope_unavailable' };
      }
    });
    return Response.json({ shares }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message || '分享记录读取失败。' }, { status: e.status || 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function POST(request) {
  let user;
  try { user = await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    const [allProducts, settings] = await Promise.all([readFactoryProducts(), readFactorySettings()]);
    const scope = resolveFactoryExportScope(allProducts, settings, {
      source: body.source === 'selected' ? 'selected' : 'filters',
      ...(body.source === 'selected' ? { productIds: body.productIds } : { filters: body.filters }),
    });
    const matched = selectCatalogProducts(scope.products, scope.filters, settings).filter(
      p => p.listed && !p.deletionPending && p.mainImage
    );
    if (!matched.length) {
      throw Object.assign(new Error('当前条件下没有已上架且含主图的款式，无法创建空分享链接。'), { status: 422 });
    }
    const fixed = body.source === 'selected' || body.keepDynamic !== true;
    const quote = fixed && body.lockQuote === true ? createShareQuoteSnapshot(matched, settings, body.currencies) : null;
    const share = await createCatalogShare(fixed
      ? { ...body, source: 'selected', productIds: matched.map(product => product.id) }
      : body, settings, user.id, quote);
    return Response.json({ share, matchedCount: matched.length }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json(
      { error: e.message || '分享链接创建失败。', ...(e.errors ? { errors: e.errors } : {}) },
      { status: e.status || 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
