import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactoryProducts, readFactorySettings } from '@/lib/catalog/factoryRepository';
import { readAnalyticsSettings } from '@/lib/catalog/factoryAnalyticsRepository';
import { createFactoryPdf, createCombinedFactoryPdf } from '@/lib/catalog/factoryPdf';
import { prepareFactoryExport } from '@/lib/catalog/factoryExport';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { readFactoryOrder } from '@/lib/catalog/factoryOrderRepository';
import { resolveFactoryExportScope } from '@/lib/catalog/factorySelection';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;
export async function POST(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    const [allProducts, rawSettings, catalogOrder, analytics] = await Promise.all([
      readFactoryProducts(),
      readFactorySettings(),
      readFactoryOrder(),
      readAnalyticsSettings().catch(() => null),
    ]);
    if ('orderUpdatedAt' in body && body.orderUpdatedAt !== catalogOrder.updatedAt) throw Object.assign(new Error('出册顺序已在其他窗口更新，请打开“调整出册顺序”载入最新顺序后再生成。'), { status: 409 });
    const settings = { ...rawSettings, catalogOrder, ...(analytics?.priceBands ? { priceBands: analytics.priceBands } : {}) };
    const { products, filters, source } = resolveFactoryExportScope(allProducts, settings, { source: body.source, productIds: body.productIds, filters: body.filters === undefined ? { category: body.category } : body.filters });
    const exportMode = body.exportMode === undefined ? 'separate' : body.exportMode;
    if (!['separate', 'combined'].includes(exportMode)) throw new Error('出册方式无效。');
    if (exportMode === 'combined' && filters.category) throw new Error('合并出册请选择全部品类。');
    const versionDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const { targets, currencyPlan } = prepareFactoryExport(products, settings, filters, body.allowOmissions === true, body.currencies);
    const templateCategory = body.templateCategory === undefined ? targets[0].key : body.templateCategory;
    if (exportMode === 'combined' && !taxonomyOf(settings).categories.some(c => c.key === templateCategory)) throw new Error('请选择有效的合册模板品类。');
    const outputs = exportMode === 'combined' ? [{ key: 'combined' }] : targets;
    let canceled = false;
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        const send = event => { if (!canceled) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n')); };
        try {
          send({ type: 'currencies', plan: currencyPlan });
          for (const c of outputs) {
            if (canceled) break;
            const options = { filters, selectionSource: source, templateCategory, versionDate, currencyPlan, currencies: body.currencies, currencyFileSuffix: body.currencies !== undefined, allowOmissions: body.allowOmissions === true, watermarkText: typeof body.watermarkText === 'string' ? body.watermarkText : '', testData: process.env.CATALOG_TEST_DATA === 'true', onProgress: (done, total) => send({ type: 'progress', category: c.key, done, total }) };
            const pdf = exportMode === 'combined' ? await createCombinedFactoryPdf(products, settings, options) : await createFactoryPdf(products, settings, c.key, options);
            for (let i = 0; i < pdf.bytes.length; i += 32768) send({ type: 'chunk', category: c.key, data: Buffer.from(pdf.bytes.slice(i, i + 32768)).toString('base64') });
            send({ type: 'done', category: c.key, fileName: pdf.fileName });
          }
          send({ type: 'complete', count: outputs.length });
        } catch (e) { send({ type: 'error', message: e.message }); }
        finally { if (!canceled) controller.close(); }
      },
      cancel() { canceled = true; }
    });
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
  } catch (e) { return Response.json({ error: e.message, ...(e.errors ? { errors: e.errors, warnings: e.warnings } : {}) }, { status: e.status || 400 }); }
}
