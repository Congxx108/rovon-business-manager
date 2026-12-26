import { requireAuthorizedUser, authErrorResponse, invalidateCatalogCache } from '@/lib/catalog/auth';
import { getCatalogPreset } from '@/lib/catalog/catalogPresetRepository';
import { publishPresetCatalog, setPresetPublicationPaused } from '@/lib/catalog/catalogShareRepository';
import { resolveShareProducts } from '@/lib/catalog/catalogShareResolver';
import { factoryProductLabel } from '@/lib/catalog/factorySku';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };

async function withPreset(request, context, action) {
  let user;
  try { user = await requireAuthorizedUser(request); } catch (error) { return authErrorResponse(error); }
  try {
    const { id } = await context.params;
    const preset = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ? await getCatalogPreset(id) : null;
    if (!preset) return Response.json({ error: '预设不存在。' }, { status: 404, headers });
    return Response.json(await action(preset, user), { headers });
  } catch (error) {
    return Response.json({ error: error.message || '长期手册操作失败。' }, { status: error.status || 500, headers });
  }
}

export async function GET(request, context) {
  return withPreset(request, context, async preset => {
    const { products, registry, currencyPlan } = await resolveShareProducts(preset);
    return {
      name: preset.name,
      updatedAt: preset.updatedAt,
      source: preset.source,
      count: products.length,
      currencies: [currencyPlan.primary.code, currencyPlan.secondary.code],
      styles: products.slice(0, 12).map(product => factoryProductLabel(product, registry)),
    };
  });
}

export async function POST(request, context) {
  return withPreset(request, context, async (preset, user) => {
    const body = await request.json().catch(() => null);
    if (body?.updatedAt !== preset.updatedAt) {
      throw Object.assign(new Error('预设已更新，请重新预览。'), { status: 409 });
    }
    const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
    if (!title || title.length > 120) {
      throw Object.assign(new Error('请输入 1–120 字的客户页标题。'), { status: 400 });
    }
    const { products, settings } = await resolveShareProducts(preset);
    if (!products.length) {
      throw Object.assign(new Error('这个预设没有可展示的上架产品。'), { status: 422 });
    }
    const publication = await publishPresetCatalog(preset, title, settings, user.id, getCatalogPreset);
    invalidateCatalogCache();
    return { publication, matchedCount: products.length };
  });
}

export async function PATCH(request, context) {
  return withPreset(request, context, async preset => {
    const body = await request.json().catch(() => null);
    if (typeof body?.paused !== 'boolean') {
      throw Object.assign(new Error('发布状态无效。'), { status: 400 });
    }
    const publication = await setPresetPublicationPaused(preset.id, body.paused);
    invalidateCatalogCache();
    return { publication };
  });
}
