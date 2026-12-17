import { defaultFactoryFilters, isV2Filters, normalizeFactoryFilters } from '@/lib/catalog/factoryCatalog';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

export const SELECTION_STORAGE_KEY = 'rovon:factory-selection:v1';

export function normalizeProductIds(ids) {
  if (!Array.isArray(ids) || ids.length > 100000 || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 128)) {
    throw new Error('自选产品名单格式无效，请重新选择。');
  }
  return [...new Set(ids)];
}

export function selectionProblem(product, source) {
  if (!product) return '产品已删除或不存在';
  if (product.deletionPending) return '产品待完成删除';
  if (!product.listed) return '产品已下架';
  if (product.businessLine === 'clearance') {
    if (!product.mainImage) return '缺少主图';
    const price = Number(product.variants?.[0]?.priceCny);
    if (!Number.isFinite(price) || price <= 0) return '尾货价格未填写';
    return '';
  }
  if (product.businessLine !== 'factory') return '不属于工厂产品';
  const registry = taxonomyOf(source);
  if (!registry.categories.some(c => c.key === product.category) || !registry.materials.some(m => m.key === product.material)) return '品类或材质已失效';
  return '';
}

export function inspectFactorySelection(products, ids, source) {
  const byId = new Map(products.map(p => [p.id, p]));
  const entries = normalizeProductIds(ids).map(id => {
    const product = byId.get(id);
    return { id, product, problem: selectionProblem(product, source) };
  });
  return { entries, items: entries.filter(e => !e.problem).map(e => e.product), invalid: entries.filter(e => e.problem) };
}

// Explicit selection is authoritative. Search and filter drafts cannot trim it.
// Product content always comes from the server's current product snapshot.
export function resolveFactoryExportScope(products, settings, input = {}) {
  const source = input.source === undefined ? 'filters' : input.source;
  if (!['filters', 'selected'].includes(source)) throw new Error('产品来源无效。');
  if (source === 'filters') {
    if (input.productIds !== undefined) throw new Error('自选产品名单须使用自选产品模式。');
    const rawFilters = input.filters === undefined ? {} : input.filters;
    return { products, filters: normalizeFactoryFilters(rawFilters, settings, { tolerant: isV2Filters(rawFilters) }), source };
  }
  const selection = inspectFactorySelection(products, input.productIds, settings);
  if (!selection.entries.length) throw Object.assign(new Error('请先加入要导出的产品，不生成空册。'), { status: 422 });
  if (selection.invalid.length) throw Object.assign(new Error('自选清单中有失效产品，请刷新清单并处理后再导出。'), {
    status: 422,
    errors: selection.invalid.map(e => ({ id: e.id, sku: e.product?.sku || e.product?.title || e.id, message: e.problem }))
  });
  return { products: selection.items, filters: normalizeFactoryFilters(defaultFactoryFilters(settings), settings), source };
}

export function restoreFactorySelection(storage, owner) {
  try {
    const value = JSON.parse(storage.getItem(SELECTION_STORAGE_KEY));
    if (value?.owner !== owner || value?.version !== 1) { storage.removeItem(SELECTION_STORAGE_KEY); return []; }
    return normalizeProductIds(value.ids);
  } catch { return []; }
}

export function persistFactorySelection(storage, owner, ids) {
  try { storage.setItem(SELECTION_STORAGE_KEY, JSON.stringify({ version: 1, owner, ids: normalizeProductIds(ids) })); return true; }
  catch { return false; }
}

export function clearFactorySelection(storage) {
  try { storage.removeItem(SELECTION_STORAGE_KEY); } catch {}
}
