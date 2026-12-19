import { normalizeCustomTexture } from '@/lib/catalog/factoryTextureModel';
import { initialNumbering } from '@/lib/catalog/factorySku';
// Immutable request-scoped registry. Never mutate module constants per user/request.
export const DEFAULT_CATEGORIES = [
  { key: 'travel', zh: '旅行包', en: 'Travel Bags', active: true },
  { key: 'shoulder', zh: '单肩／斜挎包', en: 'Shoulder & Crossbody Bags', active: true },
  { key: 'chest_waist', zh: '胸腰包', en: 'Chest & Waist Bags', active: true }
];
export const DEFAULT_MATERIALS = [
  { key: 'pu', zh: 'PU 仿皮', en: 'PU Leather', active: true, fontPreset: 'pu', texture: 'pu' },
  { key: 'coated_oxford', zh: '皮膜牛津布', en: 'PU-Coated Oxford', active: true, fontPreset: 'coated_oxford', texture: 'coated_oxford' },
  { key: 'oxford', zh: '牛津布', en: 'Oxford Fabric', active: true, fontPreset: 'oxford', texture: 'oxford' },
  { key: 'nylon', zh: '尼龙', en: 'Nylon', active: true, fontPreset: 'nylon', texture: 'nylon' }
];
export const FONT_PRESETS = [
  { key: 'default', zh: '通用：Lato' }, { key: 'pu', zh: 'Cormorant Garamond / Lato' },
  { key: 'coated_oxford', zh: 'Bodoni Moda / Manrope' },
  { key: 'oxford', zh: 'Fraunces / Manrope' }, { key: 'nylon', zh: 'Manrope' }
];
export const DEFAULT_CLEARANCE = [{ key: 'handbag', zh: '女包', en: 'Handbags', active: true }];
export const defaultTaxonomy = () => ({ clearanceCategories: structuredClone(DEFAULT_CLEARANCE), categories: structuredClone(DEFAULT_CATEGORIES), materials: structuredClone(DEFAULT_MATERIALS) });
export const taxonomyOf = source => source?.registry || (source?.categories && source?.materials ? source : defaultTaxonomy());
export function normalizeTaxonomy(input = defaultTaxonomy()) {
  const result = {};
  for (const field of ['categories', 'materials', 'clearanceCategories']) {
    const rows = input?.[field] ?? (field === 'clearanceCategories' ? DEFAULT_CLEARANCE : null);
    if (!Array.isArray(rows) || !rows.length || rows.length > 50) throw new Error('品类和材质各需 1 至 50 项。');
    result[field] = rows.map(row => {
      if (!row || !/^[a-z][a-z0-9_]{0,31}$/.test(row.key) || ['__proto__', 'prototype', 'constructor'].includes(row.key)) throw new Error('分类标识无效，请重新添加。');
      const zh = String(row.zh || '').trim(), en = String(row.en || '').trim();
      if (!zh || zh.length > 30 || !en || en.length > 64 || /[^\x20-\x7E]/.test(en)) throw new Error('中文名称需 1–30 字；英文名称需 1–64 个英文／数字字符。');
      if (typeof row.active !== 'boolean') throw new Error('请选择分类启用状态。');
      const item = { key: row.key, zh, en, active: row.active };
      if (field === 'categories') {
        const skuPrefix = String(row.skuPrefix ?? '').trim().toUpperCase();
        const skuRanges = row.skuRanges ?? [];
        const skuActiveRange = row.skuActiveRange || null;
        if (!Array.isArray(skuRanges) || skuRanges.some(n => !Number.isInteger(n) || n < 1 || n > 9) || new Set(skuRanges).size !== skuRanges.length) throw new Error(`${zh}的货号号段必须是不同的 1–9 首位数字。`);
        if (skuPrefix || skuRanges.length || skuActiveRange) {
          if (!/^[A-Z]{2,6}$/.test(skuPrefix) || !skuRanges.length || !skuRanges.includes(skuActiveRange)) throw new Error(`请为${zh}填写 2–6 位英文缩写、分配号段并选择当前发号段。`);
          Object.assign(item, { skuPrefix, skuRanges, skuActiveRange });
        }
      } else if (field === 'materials') {
        item.fontPreset = row.fontPreset ?? 'default'; item.texture = row.texture ?? '';
        if (!FONT_PRESETS.some(p => p.key === item.fontPreset)) throw new Error('材质字体选项无效。');
        if (item.texture && typeof item.texture === 'object') item.texture = normalizeCustomTexture(item.texture);
        else if (item.texture && !DEFAULT_MATERIALS.some(m => m.key === item.texture)) throw new Error('材质纹理选项无效。');
      }
      return item;
    });
    if (new Set(result[field].map(r => r.key)).size !== rows.length || new Set(result[field].map(r => r.zh)).size !== rows.length || new Set(result[field].map(r => r.en.toLowerCase())).size !== rows.length) throw new Error('同类选项的标识、中英文名称不能重复。');
    if (!result[field].some(r => r.active)) throw new Error('至少保留一个启用的品类和材质。');
  }
  const prefixes = result.categories.flatMap(c => c.skuPrefix ? [c.skuPrefix] : []);
  const digits = result.categories.flatMap(c => c.skuRanges || []);
  if (new Set(prefixes).size !== prefixes.length || new Set(digits).size !== digits.length) throw new Error('英文缩写和每个首位数字只能分配给一个品类。');
  return result;
}
export function seedFactoryNumbering(registry) {
  const seeded = structuredClone(registry);
  for (const { key, zh, en, skuPrefix, digit } of initialNumbering) {
    let item = seeded.categories.find(c => c.key === key || c.zh === zh || c.en.toLowerCase() === en.toLowerCase());
    if (!item) {
      item = { key, zh, en, active: true };
      seeded.categories.push(item);
    }
    if (!item.skuPrefix) Object.assign(item, { skuPrefix, skuRanges: [digit], skuActiveRange: digit });
  }
  return normalizeTaxonomy(seeded);
}
export const entryOptions = (rows, current) => rows.filter(r => r.active || r.key === current).map(r => ({ ...r, zh: r.active ? r.zh : `${r.zh}（已停用）` }));
export function reconcileFactoryFilters(filters, previous, next) {
  const old = taxonomyOf(previous), registry = taxonomyOf(next);
  if (filters && filters.version === 2) {
    const validCat = new Set(registry.categories.map(c => c.key));
    const validMat = new Set(registry.materials.map(m => m.key));
    return {
      ...filters,
      rules: (filters.rules || []).map(rule => {
        const nextCategoryPrices = rule.categoryPrices == null
          ? null
          : Object.fromEntries(Object.entries(rule.categoryPrices).filter(([k]) => validCat.has(k)));
        return {
          ...rule,
          categories: rule.categories == null ? null : rule.categories.filter(k => validCat.has(k)),
          materials: rule.materials == null ? null : rule.materials.filter(k => validMat.has(k)),
          categoryPrices: nextCategoryPrices && Object.keys(nextCategoryPrices).length ? nextCategoryPrices : null,
        };
      }),
    };
  }
  const all = filters.materials?.length === old.materials.length && old.materials.every(m => filters.materials.includes(m.key));
  // New categories stay excluded from an existing custom combination until chosen.
  const categoryPrices = filters.categoryPrices == null ? null : Object.fromEntries(registry.categories.map(c => [c.key, filters.categoryPrices[c.key] || { enabled: false, priceMin: '', priceMax: '' }]));
  return { ...filters, categoryPrices, category: registry.categories.some(c => c.key === filters.category) ? filters.category : '', materials: all ? registry.materials.map(m => m.key) : (filters.materials || []).filter(k => registry.materials.some(m => m.key === k)) };
}
