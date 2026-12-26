import { createHash } from 'node:crypto';
import { createCombinedFactoryPdf, createFactoryPdf } from '@/lib/catalog/factoryPdf';
import { defaultFactoryFilters } from '@/lib/catalog/factoryCatalog';
import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { getCatalogShareByToken, recordShareEvent } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess, resolveShareProducts } from '@/lib/catalog/catalogShareResolver';
import {
  formatShareWatermark,
  hongKongDateString,
  readCookieFromHeader,
  shareCookieName,
} from '@/lib/catalog/shareSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const PDF_CACHE_MAX_ENTRIES = 6;
const PDF_CACHE_MAX_BYTES = 32 * 1024 * 1024;
const sharePdfCache = new Map();
let sharePdfCacheBytes = 0;

function getCachedSharePdf(key) {
  const hit = sharePdfCache.get(key);
  if (!hit) return null;
  sharePdfCache.delete(key);
  sharePdfCache.set(key, hit);
  return hit;
}

function setCachedSharePdf(key, pdf) {
  const size = pdf?.bytes?.byteLength || 0;
  if (!size || size > 12 * 1024 * 1024) return;
  if (sharePdfCache.has(key)) {
    sharePdfCacheBytes -= sharePdfCache.get(key).bytes.byteLength;
    sharePdfCache.delete(key);
  }
  while (sharePdfCache.size >= PDF_CACHE_MAX_ENTRIES || sharePdfCacheBytes + size > PDF_CACHE_MAX_BYTES) {
    const oldest = sharePdfCache.keys().next().value;
    if (!oldest) break;
    sharePdfCacheBytes -= sharePdfCache.get(oldest).bytes.byteLength;
    sharePdfCache.delete(oldest);
  }
  sharePdfCache.set(key, pdf);
  sharePdfCacheBytes += size;
}

export async function GET(request, context) {
  try {
    const { token } = await context.params;
    const share = await getCatalogShareByToken(token);
    const cookie = readCookieFromHeader(request.headers.get('cookie'), shareCookieName(token));
    const access = checkShareAccess(share, cookie);
    if (access.status !== 'ok') {
      return Response.json(
        { error: 'Catalog PDF access denied.' },
        { status: access.reason === 'not_found' ? 404 : 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (!share.allowPdfDownload) {
      return Response.json(
        { error: 'PDF download is disabled for this catalog link.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { products: resolvedProducts, settings, registry, currencyPlan } = await resolveShareProducts(share);
    const factoryCategoryKeys = new Set((registry?.categories || []).map(c => c.key));
    const products = resolvedProducts.filter(
      p => p.businessLine !== 'clearance' && factoryCategoryKeys.has(p.category),
    );
    if (!products.length) {
      return Response.json(
        { error: 'This catalog only contains clearance / online-only styles and is viewed directly in the interactive showroom.' },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const dateStr = hongKongDateString();
    const watermarkText = formatShareWatermark(share, dateStr);
    const usedCategories = [...new Set(products.map(p => p.category))];
    const templateCategory = usedCategories[0] || registry.categories[0]?.key;
    const commonOptions = {
      versionDate: dateStr,
      currencyPlan,
      currencies: share.currencies,
      currencyFileSuffix: true,
      hideSecondaryCurrency: share.showSecondaryCurrency === false,
      allowOmissions: true,
      watermarkText,
      selectionSource: share.source,
      testData: process.env.CATALOG_TEST_DATA === 'true',
    };

    const cacheKey = isSupabaseMode()
      ? createHash('sha256')
          .update(JSON.stringify({
            shareUpdatedAt: share.updatedAt,
            settingsUpdatedAt: settings.updatedAt,
            orderUpdatedAt: settings.catalogOrder?.updatedAt || null,
            dateStr,
            watermarkText,
            currencyPlan,
            hideSecondary: share.showSecondaryCurrency === false,
            templateCategory,
            products: products.map(p => [p.id, p.updatedAt, p.mainImage]),
          }))
          .digest('hex')
      : '';

    let pdf = cacheKey ? getCachedSharePdf(cacheKey) : null;
    if (!pdf) {
      pdf = usedCategories.length === 1
        ? await createFactoryPdf(products, settings, usedCategories[0], {
            ...commonOptions,
            filters: { ...defaultFactoryFilters(settings), category: usedCategories[0] },
          })
        : await createCombinedFactoryPdf(products, settings, {
            ...commonOptions,
            filters: defaultFactoryFilters(settings),
            templateCategory,
          });
      if (cacheKey) setCachedSharePdf(cacheKey, pdf);
    }

    await recordShareEvent(share, { eventType: 'pdf_download', meta: { fileName: pdf.fileName } }).catch(() => {});

    const safeFileName = String(pdf.fileName || `ROVON_Catalog_${share.shortCode}.pdf`).replace(/[^A-Za-z0-9._-]/g, '_');
    let offset = 0;
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(pdf.bytes.subarray(offset, offset + 64 * 1024));
        offset += 64 * 1024;
        if (offset >= pdf.bytes.length) controller.close();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  } catch (e) {
    if (e.code === 'SHARE_SCOPE_UNAVAILABLE') {
      return Response.json({ error: 'This catalog is no longer available.' }, { status: 422, headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json(
      { error: e.message || 'Unable to generate PDF.', ...(e.issues ? { issues: e.issues } : {}) },
      { status: e.status || (e.issues ? 422 : 500), headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
