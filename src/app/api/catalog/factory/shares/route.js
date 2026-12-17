import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactoryProducts, readFactorySettings } from '@/lib/catalog/factoryRepository';
import { readAnalyticsSettings } from '@/lib/catalog/factoryAnalyticsRepository';
import { resolveFactoryExportScope } from '@/lib/catalog/factorySelection';
import { isShowroomEligible, isV2Filters, normalizeFactoryFilters, selectCatalogProducts } from '@/lib/catalog/factoryCatalog';
import { listCatalogShares, createCatalogShare } from '@/lib/catalog/catalogShareRepository';
import { createShareQuoteSnapshot } from '@/lib/catalog/catalogShareResolver';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(
  async () => {
    const [records, settings] = await Promise.all([listCatalogShares(), readFactorySettings()]);
    const shares = records.map(share => {
      if (share.status !== 'active' || share.source !== 'filters') return share;
      try {
        normalizeFactoryFilters(share.filters ?? false, settings, { tolerant: isV2Filters(share.filters) });
        return share;
      } catch {
        return { ...share, status: 'scope_unavailable' };
      }
    });
    return { shares };
  },
  { defaultStatus: 500, fallbackError: '分享记录读取失败。', noStore: true }
);

export const POST = withCatalogAuth(
  async (request, _context, user) => {
    const [body, allProducts, rawSettings, analytics] = await Promise.all([
      request.json(),
      readFactoryProducts(),
      readFactorySettings(),
      readAnalyticsSettings().catch(() => null),
    ]);
    const settings = { ...rawSettings, ...(analytics?.priceBands ? { priceBands: analytics.priceBands } : {}) };
    const scope = resolveFactoryExportScope(allProducts, settings, {
      source: body.source === 'selected' ? 'selected' : 'filters',
      ...(body.source === 'selected' ? { productIds: body.productIds } : { filters: body.filters }),
    });
    const matched = selectCatalogProducts(scope.products, scope.filters, settings, { tolerant: isV2Filters(scope.filters) }).filter(
      isShowroomEligible
    );
    if (!matched.length) {
      throw Object.assign(new Error('当前条件下没有已上架且含主图的款式，无法创建空分享链接。'), { status: 422 });
    }
    const fixed = body.source === 'selected' || body.keepDynamic !== true;
    const quote = fixed && body.lockQuote === true ? createShareQuoteSnapshot(matched, settings, body.currencies) : null;
    const preservedSortFilters = isV2Filters(body.filters)
      ? { version: 2, rules: [], includeIds: [], excludeIds: [], sortBy: body.filters.sortBy || 'catalog_order' }
      : undefined;
    const share = await createCatalogShare(
      fixed
        ? { ...body, source: 'selected', productIds: matched.map(product => product.id), ...(preservedSortFilters ? { filters: preservedSortFilters } : {}) }
        : body,
      settings,
      user.id,
      quote
    );
    return Response.json({ share, matchedCount: matched.length }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { fallbackError: '分享链接创建失败。', noStore: true }
);
