// Shared business rules: editor, preflight and PDF all use this module.
import { resolveCurrencyPlan } from '@/lib/catalog/factoryCurrencies';
import { DEFAULT_CATEGORIES, DEFAULT_MATERIALS, taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { applyFactoryChapterOrder } from '@/lib/catalog/factoryOrder';
import { factoryNumberingCategory, factoryNumberingEnabled, factorySpecType, factorySpecsLocked, isFactorySku, matchesFactorySearch, skuCatalogText, validFactorySpecs } from '@/lib/catalog/factorySku';
export const FACTORY_CATEGORIES = DEFAULT_CATEGORIES;
export const MATERIALS = DEFAULT_MATERIALS;
export const FACTORY_GENDERS = [
  { key: 'male', zh: '男款' }, { key: 'female', zh: '女款' },
  { key: 'unisex', zh: '中性／通用款' }, { key: 'unspecified', zh: '未设置' }
];
// Existing factory products were confirmed to be male; no bulk data rewrite.
export const factoryGender = p => p.gender == null ? 'male' : FACTORY_GENDERS.some(g => g.key === p.gender) ? p.gender : 'unspecified';
export const DEFAULT_COLORS = [
  { key: 'black', zh: '黑色', en: 'Black', hex: '#171717' },
  { key: 'grey', zh: '灰色', en: 'Grey', hex: '#808080' },
  { key: 'navy', zh: '藏青', en: 'Navy', hex: '#24354F' },
  { key: 'brown', zh: '棕色', en: 'Brown', hex: '#805B40' },
  { key: 'white', zh: '白色', en: 'White', hex: '#FFFFFF' },
  { key: 'beige', zh: '米色', en: 'Beige', hex: '#DED2B8' }
];
export const FEATURES = [
  { key: 'water_resistant', zh: '防泼水', en: 'Water Resistant' },
  { key: 'waterproof', zh: '防水', en: 'Waterproof' },
  { key: 'abrasion', zh: '耐磨', en: 'Abrasion Resistant' },
  { key: 'light', zh: '轻量', en: 'Lightweight' },
  { key: 'capacity', zh: '大容量', en: 'Large Capacity' },
  { key: 'luggage', zh: '拉杆箱套带', en: 'Luggage Sleeve' },
  { key: 'laptop', zh: '电脑保护夹层', en: 'Padded Laptop Compartment' },
  { key: 'shoe', zh: '独立鞋仓', en: 'Shoe Compartment' },
  { key: 'wet', zh: '干湿分离袋', en: 'Wet/Dry Pocket' },
  { key: 'fold', zh: '可折叠', en: 'Foldable Design' },
  { key: 'generic', zh: '自定义特点', en: '' },
  { key: 'strap', zh: '可拆肩带（原有特点）', en: 'Detachable Strap', legacy: true },
  { key: 'adjust', zh: '可调肩带（原有特点）', en: 'Adjustable Strap', legacy: true },
  { key: 'side', zh: '侧面拉链袋（原有特点）', en: 'Side Zip Pocket', legacy: true },
  { key: 'front', zh: '正面拉链袋（原有特点）', en: 'Front Zip Pocket', legacy: true }
];
export const BUSINESS_LINES = { factory: 'factory', clearance: 'clearance' };
export const CLEARANCE_CATEGORY = { key: 'clearance', zh: '尾货专区', en: 'Clearance Stock', active: true };
export const CLEARANCE_MATERIAL = { key: 'clearance', zh: '现货尾货', en: 'Ready Stock', active: true };
export const isClearanceProduct = p => p?.businessLine === 'clearance';
export const isFactoryProduct = p => !isClearanceProduct(p);
export const MAX_FACTORY_COLORS = 64;
export const MAX_PRODUCT_TAGS = 16;
export const MAX_TAG_LENGTH = 24;
export function normalizeProductTags(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('商业标签必须为数组。');
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.replace(/\s+/g, ' ').trim();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) throw new Error(`单个标签不能超过 ${MAX_TAG_LENGTH} 个字符。`);
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length > MAX_PRODUCT_TAGS) throw new Error(`单款产品最多设置 ${MAX_PRODUCT_TAGS} 个标签。`);
  }
  return out;
}
export const productTags = p => (Array.isArray(p?.tags) ? p.tags : []);
export function collectCatalogTags(products) {
  const counts = new Map();
  for (const p of products || []) {
    if (!p || p.deletionPending) continue;
    for (const tag of productTags(p)) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}
export const emptyVariant = () => ({ name: '', l: '', h: '', w: '', priceCny: '', costCny: '', pcsPerCarton: '', weightKg: '', image: '' });
export function emptyProduct(category = 'travel', material = 'pu', listed = true) {
  return { businessLine: 'factory', sku: '', title: '', category, material, gender: 'male', images: [], mainImage: '', imageScale: 1, variants: [emptyVariant()], colors: [], feature: { text: '', icon: 'generic' }, listed, isBestSeller: false };
}
export function emptyClearanceProduct({ sku = '', title = '', image = '', priceCny = '', stockQty = null, listed = true } = {}) {
  const images = image ? [image] : [];
  return {
    businessLine: 'clearance',
    sku,
    title,
    category: 'clearance',
    material: 'clearance',
    gender: 'female',
    images,
    mainImage: image || '',
    imageScale: 1,
    variants: [{ name: '', l: null, h: null, w: null, priceCny, weightKg: null, image: '' }],
    colors: [],
    feature: { text: '', icon: 'generic' },
    listed,
    isBestSeller: false,
    stockQty,
  };
}
export function english(value, max, label) {
  const text = String(value || '').trim();
  if (text.length > max || /[^\x20-\x7E]/.test(text)) throw new Error(`${label}请使用不超过 ${max} 个字符的英文／数字。`);
  return text;
}
function optionalNumber(value, label, precision = 2) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 999999) throw new Error(`${label}必须为大于 0 的有效数字。`);
  const scale = 10 ** precision;
  const result = Math.round(n * scale) / scale;
  if (result <= 0) throw new Error(`${label}精度不足，请核对数值。`);
  return result;
}
function optionalStockQty(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 999999) throw new Error('现货件数须为不小于 0 的整数。');
  return n;
}
export function normalizeClearanceProduct(input, previous) {
  const sku = english(input.sku, 32, '尾货编号').toUpperCase();
  if (sku && !/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) throw new Error('尾货编号不能包含空格，仅支持字母、数字、点、斜杠、下划线和短横线。');
  const clearanceCategory = input.clearanceCategory ?? previous?.clearanceCategory ?? 'handbag';
  const rawPrice = Object.hasOwn(input, 'priceCny') ? input.priceCny : input.variants?.[0]?.priceCny ?? previous?.variants?.[0]?.priceCny;
  const priceCny = optionalNumber(rawPrice, '人民币价格');
  const rawImages = Array.isArray(input.images) ? input.images : (input.mainImage ? [input.mainImage] : previous?.images || []);
  const images = [...new Set(rawImages.map(x => String(x)).filter(Boolean))];
  if (images.length > 8) throw new Error('每款最多保存 8 张图片。');
  const mainImage = String(input.mainImage ?? images[0] ?? '');
  if (mainImage && !images.includes(mainImage)) throw new Error('主图必须属于当前款式。');
  const stockQty = Object.hasOwn(input, 'stockQty') ? optionalStockQty(input.stockQty) : (previous?.stockQty ?? null);
  const manualOrder = Object.hasOwn(input, 'manualOrder')
    ? (input.manualOrder === '' || input.manualOrder == null ? null : Number(input.manualOrder))
    : (previous?.manualOrder ?? null);
  const isBestSeller = Object.hasOwn(input, 'isBestSeller') ? input.isBestSeller === true : previous?.isBestSeller === true;
  const tags = normalizeProductTags(Object.hasOwn(input, 'tags') ? input.tags : previous?.tags);
  return {
    businessLine: 'clearance',
    clearanceCategory,
    sku,
    title: String(input.title ?? previous?.title ?? '').trim().slice(0, 100),
    category: 'clearance',
    material: 'clearance',
    gender: 'female',
    images,
    mainImage,
    imageScale: 1,
    variants: [{ name: '', l: null, h: null, w: null, priceCny, weightKg: null, image: '' }],
    colors: [],
    feature: { text: '', icon: 'generic' },
    listed: Object.hasOwn(input, 'listed') ? input.listed === true : (previous?.listed ?? true),
    isBestSeller,
    stockQty,
    ...(tags.length ? { tags } : {}),
    ...(Number.isInteger(manualOrder) ? { manualOrder } : {}),
  };
}
export function normalizeFactoryProduct(input, source, previous) {
  if (input?.businessLine === 'clearance' || previous?.businessLine === 'clearance') {
    return normalizeClearanceProduct(input, previous);
  }
  const { categories, materials } = taxonomyOf(source);
  const sku = english(input.sku, 32, '货号').toUpperCase();
  if (sku && !/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) throw new Error('货号不能包含空格，仅支持字母、数字、点、斜杠、下划线和短横线。');
  if (!categories.some(x => x.key === input.category && (x.active || previous?.category === x.key))) throw new Error('请选择启用的有效品类；原产品可保留已停用品类。');
  if (!materials.some(x => x.key === input.material && (x.active || previous?.material === x.key))) throw new Error('请选择启用的有效材质；原产品可保留已停用材质。');
  const gender = input.gender ?? 'male';
  if (!FACTORY_GENDERS.some(x => x.key === gender)) throw new Error('请选择有效的款式适用属性。');
  if (!Array.isArray(input.variants) || input.variants.length < 1 || input.variants.length > 2) throw new Error('每款必须有一到两个尺寸。');
  const variantType = input.variants.length === 2 ? (input.variantType ?? previous?.variantType ?? '') : '';
  const spec = factorySpecType(variantType);
  if (variantType && !spec) throw new Error('请选择大小号或横竖款。');
  const variants = input.variants.map((v, i) => {
    const suffix = spec && (v.suffix === 1 || v.suffix === 2) ? v.suffix : null;
    const old = suffix ? previous?.variants?.find(item => item.suffix === suffix) ?? previous?.variants?.[i] : previous?.variants?.[i];
    const costCny = optionalNumber(Object.hasOwn(v, 'costCny') ? v.costCny : old?.costCny, '参考成本');
    const rawPcs = Object.hasOwn(v, 'pcsPerCarton') ? v.pcsPerCarton : old?.pcsPerCarton;
    const pcsPerCarton = rawPcs === '' || rawPcs == null ? null : optionalStockQty(rawPcs);
    return {
      name: suffix ? spec.names[suffix - 1] : english(v.name, 12, '尺寸名称'),
      l: optionalNumber(v.l, '长度 L'), h: optionalNumber(v.h, '高度 H'), w: optionalNumber(v.w, '宽度 W'),
      priceCny: optionalNumber(v.priceCny, '人民币价格'),
      weightKg: optionalNumber(Object.hasOwn(v, 'weightKg') ? v.weightKg : old?.weightKg, '重量 KG', 3), image: String(v.image || ''),
      ...(costCny != null ? { costCny } : {}),
      ...(pcsPerCarton != null && pcsPerCarton > 0 ? { pcsPerCarton } : {}),
      ...(suffix ? { suffix } : {})
    };
  });
  if (variants.some(v => v.suffix) && !validFactorySpecs({ variants, variantType })) throw new Error('双规格必须分别绑定 -1 和 -2。');
  if (!Array.isArray(input.images) || !Array.isArray(input.colors)) throw new Error('图片与颜色字段必须是集合。');
  const images = [...new Set(input.images.map(x => String(x)).filter(Boolean))];
  if (images.length > 8) throw new Error('每款最多保存 8 张图片。');
  const mainImage = String(input.mainImage || '');
  if (mainImage && !images.includes(mainImage)) throw new Error('主图必须属于当前款式。');
  const feature = { text: english(input.feature?.text, 40, '功能特点'), icon: input.feature?.icon || 'generic' };
  if (!FEATURES.some(x => x.key === feature.icon)) throw new Error('功能图标无效。');
  const isBestSeller = Object.hasOwn(input, 'isBestSeller') ? input.isBestSeller === true : previous?.isBestSeller === true;
  const tags = normalizeProductTags(Object.hasOwn(input, 'tags') ? input.tags : previous?.tags);
  const hsCodeRaw = Object.hasOwn(input, 'hsCode') ? input.hsCode : previous?.hsCode;
  const hsCode = hsCodeRaw ? english(hsCodeRaw, 24, 'HS 编码') : '';
  return { businessLine: 'factory', sku, title: String(input.title || '').trim().slice(0, 100), category: input.category, material: input.material, gender, images, mainImage, imageScale: Math.max(0.65, Math.min(1, Number(input.imageScale) || 1)), variants, ...(variantType ? { variantType } : {}), colors: [...new Set(input.colors || [])], feature, listed: input.listed === true, isBestSeller, ...(hsCode ? { hsCode } : {}), ...(tags.length ? { tags } : {}) };
}
export function usd(cny, rate) {
  if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) throw new Error('汇率必须大于 0，请先保存品牌设置。');
  const amount = Number(cny) / Number(rate);
  if (!Number.isFinite(amount) || amount >= 1e21) throw new Error('美元价格超出可显示范围，请核对汇率或人民币报价。');
  return amount.toFixed(2);
}
export const CATALOG_SORT_OPTIONS = [
  { key: 'catalog_order', zh: '全局出册顺序' },
  { key: 'best_seller_first', zh: '主推爆款优先' },
  { key: 'newest', zh: '最新上架优先' },
  { key: 'price_asc', zh: '价格从低到高' },
  { key: 'price_desc', zh: '价格从高到低' },
];
export const CATALOG_RECENT_DAYS_OPTIONS = [30, 60, 90, 180];
export const isShowroomEligible = p => Boolean(p && p.listed && !p.deletionPending && p.mainImage);
export const isV2Filters = input => Boolean(input && typeof input === 'object' && !Array.isArray(input) && input.version === 2);
export const emptyV2Rule = (businessLine = 'factory') => ({
  businessLine,
  categories: null,
  materials: null,
  genders: null,
  tags: null,
  priceBands: null,
  categoryPrices: null,
  priceMin: null,
  priceMax: null,
  onlyBestSellers: false,
  recentDays: null,
  inStockOnly: false,
});
export const defaultV2Filters = (businessLine = 'factory') => ({
  version: 2,
  rules: [emptyV2Rule(businessLine)],
  includeIds: [],
  excludeIds: [],
  sortBy: 'catalog_order',
});
export const minimumPrice = p => Math.min(...p.variants.map(v => Number(v.priceCny)).filter(n => Number.isFinite(n) && n > 0), Infinity);
export const defaultFactoryFilters = source => ({ category: '', priceMode: 'uniform', priceMin: '', priceMax: '', categoryPrices: null, materials: taxonomyOf(source).materials.map(m => m.key), genders: FACTORY_GENDERS.map(g => g.key) });
export const PRICE_MATCH_NOTICE = '任一尺寸报价符合条件即可收录整款，其他尺寸报价可能超出区间。';
function priceBound(value, label) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
  if (!['string', 'number'].includes(typeof value)) throw new Error(`${label}必须为非负有效数字，最多两位小数。`);
  const text = String(value).trim(), number = Number(text);
  if (!/^\d+(?:\.\d{1,2})?$/.test(text) || !Number.isFinite(number) || number < 0 || !Number.isSafeInteger(Math.round(number * 100))) throw new Error(`${label}必须为非负有效数字，最多两位小数。`);
  return number;
}
function normalizeIdList(ids, label) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids) || ids.length > 10000 || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 128)) {
    throw new Error(`${label}格式无效。`);
  }
  return [...new Set(ids.map(id => id.trim()))];
}
function normalizePriceBandLabels(raw) {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) throw new Error('价位档位筛选必须为多选集合或不限。');
  const seen = new Set();
  const labels = [];
  for (const item of raw) {
    if (typeof item !== 'string') throw new Error('价位档位名称格式无效。');
    const label = item.trim();
    if (!label || label.length > 16) throw new Error('价位档位名称需为 1 至 16 个字符。');
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
    if (labels.length > 16) throw new Error('单条规则最多选择 16 个价位档位。');
  }
  return labels.length ? labels : null;
}
function normalizeV2CategoryPrices(raw, registry, { tolerant = false } = {}) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('各品类价格筛选格式无效。');
  const validByKey = new Map(registry.categories.map(c => [c.key, c]));
  const result = {};
  for (const [key, row] of Object.entries(raw)) {
    const cat = validByKey.get(key);
    if (!cat) {
      if (!tolerant) throw new Error('各品类价格筛选包含无效品类。');
      continue;
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${cat.zh}价格筛选格式无效。`);
    const priceMin = priceBound(row.priceMin, `${cat.zh}最低价`);
    const priceMax = priceBound(row.priceMax, `${cat.zh}最高价`);
    if (priceMin !== null && priceMax !== null && priceMin > priceMax) throw new Error(`${cat.zh}：最低价不能大于最高价。`);
    const bands = priceMin !== null || priceMax !== null ? null : normalizePriceBandLabels(row.bands);
    if (priceMin === null && priceMax === null && bands === null) continue;
    result[key] = { bands, priceMin, priceMax };
  }
  return Object.keys(result).length ? result : null;
}
function normalizeV2Rule(raw, registry, { tolerant = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('选品规则格式无效。');
  const businessLine = raw.businessLine === undefined ? 'factory' : raw.businessLine;
  if (!['factory', 'clearance', 'all'].includes(businessLine)) throw new Error('业务线筛选参数无效。');
  let categories = null;
  if (raw.categories !== undefined && raw.categories !== null) {
    if (!Array.isArray(raw.categories)) throw new Error('品类筛选必须为多选集合或不限。');
    const valid = new Set(registry.categories.map(c => c.key));
    if (!tolerant && raw.categories.some(k => !valid.has(k))) throw new Error('筛选品类无效。');
    const chosen = new Set(raw.categories.filter(k => valid.has(k)));
    categories = registry.categories.filter(c => chosen.has(c.key)).map(c => c.key);
  }
  let materials = null;
  if (raw.materials !== undefined && raw.materials !== null) {
    if (!Array.isArray(raw.materials)) throw new Error('材质筛选必须为多选集合或不限。');
    const valid = new Set(registry.materials.map(m => m.key));
    if (!tolerant && raw.materials.some(k => !valid.has(k))) throw new Error('材质筛选包含无效选项。');
    const chosen = new Set(raw.materials.filter(k => valid.has(k)));
    materials = registry.materials.filter(m => chosen.has(m.key)).map(m => m.key);
  }
  let genders = null;
  if (raw.genders !== undefined && raw.genders !== null) {
    if (!Array.isArray(raw.genders)) throw new Error('款式适用筛选必须为多选集合或不限。');
    const valid = new Set(FACTORY_GENDERS.map(g => g.key));
    if (!tolerant && raw.genders.some(k => !valid.has(k))) throw new Error('款式适用筛选包含无效选项。');
    const chosen = new Set(raw.genders.filter(k => valid.has(k)));
    genders = FACTORY_GENDERS.filter(g => chosen.has(g.key)).map(g => g.key);
  }
  const priceMin = priceBound(raw.priceMin, '最低价');
  const priceMax = priceBound(raw.priceMax, '最高价');
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) throw new Error('最低价不能大于最高价。');
  const rawPriceBands = businessLine === 'clearance' || priceMin !== null || priceMax !== null
    ? null
    : normalizePriceBandLabels(raw.priceBands);
  let categoryPrices = businessLine === 'clearance'
    ? null
    : normalizeV2CategoryPrices(raw.categoryPrices, registry, { tolerant });
  if (categoryPrices && categories !== null) {
    const allowed = new Set(categories);
    const pruned = Object.fromEntries(Object.entries(categoryPrices).filter(([k]) => allowed.has(k)));
    categoryPrices = Object.keys(pruned).length ? pruned : null;
  }
  let recentDays = null;
  if (raw.recentDays !== undefined && raw.recentDays !== null && String(raw.recentDays).trim() !== '') {
    const days = Number(raw.recentDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('新品天数须为 1–3650 的整数。');
    recentDays = days;
  }
  let tags = null;
  if (raw.tags !== undefined && raw.tags !== null) {
    const normalizedTags = normalizeProductTags(raw.tags);
    tags = normalizedTags.length ? normalizedTags : null;
  }
  return {
    businessLine,
    categories: businessLine === 'clearance' ? null : categories,
    materials: businessLine === 'clearance' ? null : materials,
    genders: businessLine === 'clearance' ? null : genders,
    tags,
    priceBands: rawPriceBands,
    categoryPrices,
    priceMin,
    priceMax,
    onlyBestSellers: raw.onlyBestSellers === true,
    recentDays,
    inStockOnly: raw.inStockOnly === true,
  };
}
export function normalizeV2Filters(input = {}, source, options = {}) {
  const registry = taxonomyOf(source);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('筛选参数无效。');
  const rawRules = Array.isArray(input.rules) ? input.rules : [emptyV2Rule('factory')];
  if (rawRules.length > 20) throw new Error('单本画册最多支持 20 组选品规则。');
  const rules = rawRules.map(rule => normalizeV2Rule(rule, registry, options));
  const includeIds = normalizeIdList(input.includeIds, '手工加选清单');
  const excludeIds = normalizeIdList(input.excludeIds, '手工排除清单');
  const sortBy = CATALOG_SORT_OPTIONS.some(o => o.key === input.sortBy) ? input.sortBy : 'catalog_order';
  const result = { version: 2, rules, includeIds, excludeIds, sortBy };
  if (typeof input._restrictCategory === 'string' && input._restrictCategory) {
    result._restrictCategory = input._restrictCategory;
  }
  return result;
}
export function legacyFiltersToV2(input = {}, source) {
  const registry = taxonomyOf(source);
  if (isV2Filters(input)) return normalizeV2Filters(input, registry, { tolerant: true });
  let f;
  try {
    f = normalizeFactoryFilters(input || {}, registry);
  } catch {
    return defaultV2Filters('factory');
  }
  if (f.businessLine === 'clearance') {
    return {
      version: 2,
      rules: [{ ...emptyV2Rule('clearance'), priceMin: f.priceMin, priceMax: f.priceMax }],
      includeIds: [],
      excludeIds: [],
      sortBy: 'catalog_order',
    };
  }
  const allMaterials = registry.materials.length > 0 && f.materials.length === registry.materials.length && registry.materials.every(m => f.materials.includes(m.key));
  const allGenders = f.genders.length === FACTORY_GENDERS.length && FACTORY_GENDERS.every(g => f.genders.includes(g.key));
  const materials = allMaterials ? null : f.materials;
  const genders = allGenders ? null : f.genders;
  if (f.priceMode === 'perCategory') {
    const enabled = registry.categories.filter(c => f.categoryPrices?.[c.key]?.enabled);
    if (!enabled.length) {
      return {
        version: 2,
        rules: [{ ...emptyV2Rule('factory'), categories: [], materials, genders }],
        includeIds: [],
        excludeIds: [],
        sortBy: 'catalog_order',
      };
    }
    const grouped = [];
    for (const c of enabled) {
      const row = f.categoryPrices[c.key];
      const existing = grouped.find(g => g.priceMin === row.priceMin && g.priceMax === row.priceMax);
      if (existing) existing.categories.push(c.key);
      else grouped.push({ ...emptyV2Rule('factory'), categories: [c.key], materials, genders, priceMin: row.priceMin, priceMax: row.priceMax });
    }
    return { version: 2, rules: grouped, includeIds: [], excludeIds: [], sortBy: 'catalog_order' };
  }
  return {
    version: 2,
    rules: [{
      ...emptyV2Rule('factory'),
      categories: f.category ? [f.category] : null,
      materials,
      genders,
      priceMin: f.priceMin,
      priceMax: f.priceMax,
    }],
    includeIds: [],
    excludeIds: [],
    sortBy: 'catalog_order',
  };
}
export function normalizeFactoryFilters(input = {}, source, options = {}) {
  if (isV2Filters(input)) return normalizeV2Filters(input, source, options);
  const { categories, materials } = taxonomyOf(source);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('筛选参数无效。');
  const category = input.category === 'all' ? '' : (input.category ?? '');
  if (category !== '' && !categories.some(c => c.key === category)) throw new Error('筛选品类无效。');
  const requestedMode = input.priceMode ?? 'uniform';
  if (!['uniform', 'perCategory'].includes(requestedMode)) throw new Error('价格筛选方式无效。');
  // Single-category requests keep the original range. Hidden drafts never filter.
  const priceMode = category ? 'uniform' : requestedMode;
  let priceMin = null, priceMax = null, categoryPrices = null;
  if (priceMode === 'uniform') {
    priceMin = priceBound(input.priceMin, '最低价'); priceMax = priceBound(input.priceMax, '最高价');
    if (priceMin !== null && priceMax !== null && priceMin > priceMax) throw new Error('最低价不能大于最高价。');
  } else {
    const rows = input.categoryPrices;
    if (!rows || typeof rows !== 'object' || Array.isArray(rows) || Object.keys(rows).some(key => !categories.some(c => c.key === key))) throw new Error('各品类价格筛选必须为有效品类的配置。');
    categoryPrices = {};
    for (const c of categories) {
      if (!Object.hasOwn(rows, c.key)) continue;
      const row = rows[c.key];
      if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.enabled !== 'boolean') throw new Error(`${c.zh}：请选择是否参与导出。`);
      // Disabled rows retain their raw draft only in the UI, not the active plan.
      const min = row.enabled ? priceBound(row.priceMin, `${c.zh}最低价`) : null;
      const max = row.enabled ? priceBound(row.priceMax, `${c.zh}最高价`) : null;
      if (min !== null && max !== null && min > max) throw new Error(`${c.zh}：最低价不能大于最高价。`);
      categoryPrices[c.key] = { enabled: row.enabled, priceMin: min, priceMax: max };
    }
  }
  const supplied = input.materials === undefined ? (input.material ? [input.material] : materials.map(m => m.key)) : input.materials;
  if (!Array.isArray(supplied) || supplied.some(k => !materials.some(m => m.key === k))) throw new Error('材质筛选必须为有效材质的多选集合。');
  const genders = input.genders === undefined ? FACTORY_GENDERS.map(g => g.key) : input.genders;
  if (!Array.isArray(genders) || genders.some(k => !FACTORY_GENDERS.some(g => g.key === k))) throw new Error('款式适用筛选必须为有效选项的多选集合。');
  const businessLine = input.businessLine === undefined || input.businessLine === 'factory' ? 'factory' : input.businessLine;
  if (!['factory', 'clearance', 'all'].includes(businessLine)) throw new Error('业务线筛选参数无效。');
  const base = { category, priceMode, priceMin, priceMax, categoryPrices, materials: materials.filter(m => supplied.includes(m.key)).map(m => m.key), genders: FACTORY_GENDERS.filter(g => genders.includes(g.key)).map(g => g.key) };
  return businessLine === 'factory' ? base : { ...base, businessLine };
}
// Resolve the active all-category rule before a PDF/preflight narrows its scope.
// Simply overwriting category would otherwise reactivate the hidden uniform draft.
export function factoryFiltersForCategory(input, category, source) {
  if (isV2Filters(input)) {
    return { ...normalizeV2Filters(input, source, { tolerant: true }), _restrictCategory: category };
  }
  const filters = normalizeFactoryFilters(input, source);
  if (filters.priceMode !== 'perCategory') return normalizeFactoryFilters({ ...filters, category }, source);
  const row = filters.categoryPrices[category];
  return normalizeFactoryFilters({ ...filters, category, priceMode: 'uniform', priceMin: row?.priceMin, priceMax: row?.priceMax, materials: row?.enabled ? filters.materials : [] }, source);
}
export function factoryFiltersFromQuery(params, source) {
  const input = { category: params.get('category') ?? '', priceMode: params.get('priceMode') ?? 'uniform', priceMin: params.get('priceMin'), priceMax: params.get('priceMax') };
  if (params.has('businessLine')) input.businessLine = params.get('businessLine');
  if (params.has('categoryPrices')) { try { input.categoryPrices = JSON.parse(params.get('categoryPrices')); } catch { throw new Error('各品类价格筛选参数无效。'); } }
  if (params.has('materials')) {
    try { input.materials = JSON.parse(params.get('materials')); } catch { throw new Error('材质筛选参数无效。'); }
  }
  if (params.has('genders')) { try { input.genders = JSON.parse(params.get('genders')); } catch { throw new Error('款式适用筛选参数无效。'); } }
  return normalizeFactoryFilters(input, source);
}
const FALLBACK_CATEGORY_PRICE_BANDS = {
  travel: [
    { label: '低价', min: 0, max: 30 },
    { label: '中价', min: 30, max: 60 },
    { label: '高价', min: 60, max: null },
  ],
  shoulder: [
    { label: '低价', min: 0, max: 15 },
    { label: '中价', min: 15, max: 30 },
    { label: '高价', min: 30, max: null },
  ],
  chest_waist: [
    { label: '低价', min: 0, max: 10 },
    { label: '中价', min: 10, max: 20 },
    { label: '高价', min: 20, max: null },
  ],
};
export function resolveCategoryPriceBands(categoryKey, priceBandsConfig) {
  if (priceBandsConfig && Array.isArray(priceBandsConfig[categoryKey]) && priceBandsConfig[categoryKey].length) {
    return priceBandsConfig[categoryKey];
  }
  return FALLBACK_CATEGORY_PRICE_BANDS[categoryKey] || [{ label: '全部价格', min: 0, max: null }];
}
export function productPriceBandLabel(p, priceBandsConfig) {
  const minPrice = minimumPrice(p);
  if (!Number.isFinite(minPrice)) return null;
  const rows = resolveCategoryPriceBands(p.category, priceBandsConfig);
  const found = rows.find(b => minPrice >= b.min && (b.max === null || minPrice < b.max));
  return found ? found.label : null;
}
function matchesPriceBands(p, selectedLabels, priceBandsConfig) {
  if (!Array.isArray(selectedLabels) || !selectedLabels.length) return true;
  const label = productPriceBandLabel(p, priceBandsConfig);
  return Boolean(label && selectedLabels.includes(label));
}
function matchesPriceRange(p, priceMin, priceMax) {
  if (priceMin === null && priceMax === null) return true;
  return (p.variants || []).some(v => {
    if (v.priceCny === null || v.priceCny === undefined || String(v.priceCny).trim() === '') return false;
    const price = Number(v.priceCny);
    return Number.isFinite(price) && price > 0 && (priceMin === null || price >= priceMin) && (priceMax === null || price <= priceMax);
  });
}
/**
 * @param {any} p
 * @param {any} rule
 * @param {number | { nowMs?: number, priceBands?: any }} [nowMsOrOptions]
 */
export function matchesV2Rule(p, rule, nowMsOrOptions = Date.now()) {
  const isOpts = Boolean(nowMsOrOptions && typeof nowMsOrOptions === 'object');
  const nowMs = isOpts ? (nowMsOrOptions.nowMs ?? Date.now()) : (nowMsOrOptions ?? Date.now());
  const priceBandsConfig = isOpts ? (nowMsOrOptions.priceBands ?? null) : null;
  const isClear = isClearanceProduct(p);
  const line = rule.businessLine || 'factory';
  if (line === 'factory' && isClear) return false;
  if (line === 'clearance' && !isClear) return false;
  if (rule.onlyBestSellers && p.isBestSeller !== true) return false;
  if (Array.isArray(rule.tags) && rule.tags.length > 0) {
    const pTags = productTags(p);
    if (!rule.tags.some(t => pTags.includes(t))) return false;
  }
  if (rule.recentDays != null) {
    const rawDate = p.createdAt || p.updatedAt;
    const ts = rawDate ? Date.parse(rawDate) : NaN;
    if (!Number.isFinite(ts) || (nowMs - ts) > rule.recentDays * 86400000) return false;
  }
  if (isClear) {
    if (rule.inStockOnly && !(Number.isInteger(p.stockQty) && p.stockQty > 0)) return false;
    if (line === 'all' && rule.categories !== null) return false;
    return matchesPriceRange(p, rule.priceMin, rule.priceMax);
  }
  if (rule.categories !== null && !rule.categories.includes(p.category)) return false;
  if (rule.materials !== null && !rule.materials.includes(p.material)) return false;
  if (rule.genders !== null && !rule.genders.includes(factoryGender(p))) return false;
  const catOverride = rule.categoryPrices && Object.hasOwn(rule.categoryPrices, p.category)
    ? rule.categoryPrices[p.category]
    : null;
  if (catOverride) {
    if (catOverride.priceMin !== null || catOverride.priceMax !== null) {
      return matchesPriceRange(p, catOverride.priceMin, catOverride.priceMax);
    }
    if (Array.isArray(catOverride.bands) && catOverride.bands.length > 0) {
      return matchesPriceBands(p, catOverride.bands, priceBandsConfig);
    }
    return true;
  }
  if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) {
    return matchesPriceBands(p, rule.priceBands, priceBandsConfig);
  }
  return matchesPriceRange(p, rule.priceMin, rule.priceMax);
}
/**
 * @param {any} p
 * @param {any} filters
 * @param {number | { nowMs?: number, priceBands?: any }} [nowMsOrOptions]
 */
export function matchesFactoryFilters(p, filters, nowMsOrOptions = Date.now()) {
  if (isV2Filters(filters)) {
    if (filters._restrictCategory && (isClearanceProduct(p) || p.category !== filters._restrictCategory)) return false;
    if (filters.excludeIds?.includes(p.id)) return false;
    if (filters.includeIds?.includes(p.id)) return true;
    return (filters.rules || []).some(rule => matchesV2Rule(p, rule, nowMsOrOptions));
  }
  const line = filters.businessLine || 'factory';
  const productLine = isClearanceProduct(p) ? 'clearance' : 'factory';
  if (line !== 'all' && productLine !== line) return false;
  if (productLine === 'clearance') {
    if (filters.priceMode === 'perCategory') return false;
    return matchesPriceRange(p, filters.priceMin, filters.priceMax);
  }
  if ((filters.category && p.category !== filters.category) || !filters.materials.includes(p.material) || (filters.genders && !filters.genders.includes(factoryGender(p)))) return false;
  const range = filters.priceMode === 'perCategory' ? filters.categoryPrices[p.category] : filters;
  if (!range || (filters.priceMode === 'perCategory' && !range.enabled)) return false;
  // Test actual variant quotes separately. A gap between two prices is not a match.
  // Never trim variants: selecting this reference keeps the entire original product.
  return matchesPriceRange(p, range.priceMin, range.priceMax);
}
export function filterFactoryProducts(products, input = {}, source, options = {}) {
  const { search = '', status = 'listed' } = input, filters = normalizeFactoryFilters(input, source, options);
  if (typeof search !== 'string' || !['all', 'listed', 'unlisted'].includes(status)) throw new Error('搜索或目录状态筛选无效。');
  const registry = taxonomyOf(source);
  const matchOptions = { nowMs: options.nowMs ?? Date.now(), priceBands: options.priceBands ?? source?.priceBands ?? null };
  return products.filter(p => matchesFactoryFilters(p, filters, matchOptions) && matchesFactorySearch(p, search, registry) && (status === 'all' || p.listed === (status === 'listed')));
}
export function selectCatalogProducts(products, input = {}, source, options = {}) {
  const filters = normalizeFactoryFilters(input, source, options);
  if (isV2Filters(filters)) {
    const matchOptions = { nowMs: options.nowMs ?? Date.now(), priceBands: options.priceBands ?? source?.priceBands ?? null };
    return products.filter(p => !p.deletionPending && p.listed && matchesFactoryFilters(p, filters, matchOptions));
  }
  const line = filters.businessLine || 'factory';
  return filterFactoryProducts(
    products.filter(p => !p.deletionPending && (line === 'all' || (line === 'clearance' ? isClearanceProduct(p) : p.businessLine === 'factory'))),
    { ...filters, status: 'listed' },
    source,
    options
  );
}
export function catalogTargets(products, input = {}, source, options = {}) {
  const selected = selectCatalogProducts(products, input, source, options);
  const targets = taxonomyOf(source).categories.filter(c => selected.some(p => !isClearanceProduct(p) && p.category === c.key));
  if (selected.some(isClearanceProduct)) targets.push(CLEARANCE_CATEGORY);
  return targets;
}
function describePriceRange(range) {
  return range.priceMin === null && range.priceMax === null
    ? '不限价'
    : range.priceMin === null
      ? `≤¥${range.priceMax}`
      : range.priceMax === null
        ? `≥¥${range.priceMin}`
        : `¥${range.priceMin}–${range.priceMax}`;
}
function describeCategoryPriceEntry(entry) {
  if (!entry) return '';
  if (entry.priceMin !== null || entry.priceMax !== null) return describePriceRange(entry);
  if (Array.isArray(entry.bands) && entry.bands.length > 0) return entry.bands.join('/');
  return '';
}
function summarizeV2Rule(rule, categories, materials) {
  const parts = [];
  if (rule.businessLine === 'clearance') {
    parts.push('尾货专区');
    if (rule.priceMin !== null || rule.priceMax !== null) parts.push(describePriceRange(rule));
    if (rule.inStockOnly) parts.push('仅现货');
  } else {
    if (rule.businessLine === 'all') parts.push('全业务线');
    const hasCatPrices = Boolean(rule.categoryPrices && Object.keys(rule.categoryPrices).length > 0);
    if (rule.categories === null) {
      parts.push('全部品类');
      if (hasCatPrices) {
        const details = categories
          .filter(c => Object.hasOwn(rule.categoryPrices, c.key))
          .map(c => `${c.zh}(${describeCategoryPriceEntry(rule.categoryPrices[c.key])})`);
        if (details.length) parts.push(details.join('、'));
        if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) {
          parts.push(`其余 ${rule.priceBands.join('/')}`);
        } else if (rule.priceMin !== null || rule.priceMax !== null) {
          parts.push(`其余 ${describePriceRange(rule)}`);
        }
      } else if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) {
        parts.push(rule.priceBands.join('/'));
      } else if (rule.priceMin !== null || rule.priceMax !== null) {
        parts.push(describePriceRange(rule));
      }
    } else if (!rule.categories.length) {
      parts.push('未选品类');
    } else if (hasCatPrices) {
      const catParts = categories
        .filter(c => rule.categories.includes(c.key))
        .map(c => {
          const entry = Object.hasOwn(rule.categoryPrices, c.key) ? rule.categoryPrices[c.key] : null;
          const desc = entry
            ? describeCategoryPriceEntry(entry)
            : Array.isArray(rule.priceBands) && rule.priceBands.length > 0
              ? rule.priceBands.join('/')
              : (rule.priceMin !== null || rule.priceMax !== null)
                ? describePriceRange(rule)
                : '';
          return desc ? `${c.zh}(${desc})` : c.zh;
        });
      parts.push(catParts.join('、'));
    } else {
      parts.push(categories.filter(c => rule.categories.includes(c.key)).map(c => c.zh).join('、'));
      if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) parts.push(rule.priceBands.join('/'));
      else if (rule.priceMin !== null || rule.priceMax !== null) parts.push(describePriceRange(rule));
    }
    if (rule.materials !== null) {
      parts.push(rule.materials.length ? materials.filter(m => rule.materials.includes(m.key)).map(m => m.key === 'pu' ? 'PU' : m.zh).join('、') : '未选材质');
    }
    if (rule.genders !== null) {
      parts.push(rule.genders.length ? FACTORY_GENDERS.filter(g => rule.genders.includes(g.key)).map(g => g.zh).join('、') : '未选款式');
    }
  }
  if (Array.isArray(rule.tags) && rule.tags.length > 0) parts.push(`标签：${rule.tags.join('、')}`);
  if (rule.onlyBestSellers) parts.push('仅主推');
  if (rule.recentDays != null) parts.push(`近${rule.recentDays}天新品`);
  return parts.join(' · ');
}
export function factoryFilterSummary(input = {}, source) {
  const { categories, materials } = taxonomyOf(source);
  if (isV2Filters(input)) {
    const f = normalizeV2Filters(input, source, { tolerant: true });
    const ruleText = f.rules.length ? f.rules.map(r => summarizeV2Rule(r, categories, materials)).join(' ＋ ') : '无动态规则';
    const extras = [];
    if (f.includeIds.length) extras.push(`加选 ${f.includeIds.length} 款`);
    if (f.excludeIds.length) extras.push(`排除 ${f.excludeIds.length} 款`);
    return extras.length ? `${ruleText}（${extras.join('，')}）` : ruleText;
  }
  const f = normalizeFactoryFilters(input, source);
  const describePrice = range => range.priceMin === null && range.priceMax === null ? '不限价格' : range.priceMin === null ? `≤ ${range.priceMax.toFixed(2)}` : range.priceMax === null ? `≥ ${range.priceMin.toFixed(2)}` : `${range.priceMin.toFixed(2)}–${range.priceMax.toFixed(2)}`;
  if (f.businessLine === 'clearance') {
    return `尾货专区 · CNY ${describePrice(f)}`;
  }
  const category = categories.find(c => c.key === f.category)?.zh || '全部品类';
  const chosen = categories.filter(c => f.categoryPrices?.[c.key]?.enabled);
  const price = f.priceMode === 'perCategory' ? `按品类设价（CNY）：${chosen.length ? chosen.map(c => `${c.zh} ${describePrice(f.categoryPrices[c.key])}`).join('；') : '未选择品类（无匹配）'}` : `CNY ${describePrice(f)}`;
  return `${category} · ${price} · ${f.materials.length === materials.length ? '全部材质' : f.materials.length ? materials.filter(m => f.materials.includes(m.key)).map(m => m.zh).join('、') : '未选择材质（无匹配）'} · ${f.genders.length === FACTORY_GENDERS.length ? '全部适用款式' : f.genders.length ? FACTORY_GENDERS.filter(g => f.genders.includes(g.key)).map(g => g.zh).join('、') : '未选择款式（无匹配）'}`;
}
export function factoryFilterFileSuffix(input = {}, source) {
  if (isV2Filters(input)) {
    const f = normalizeV2Filters(input, source, { tolerant: true });
    if (f.rules.length !== 1) return '_MultiRule';
    const r = f.rules[0];
    const priceSuffix = r.categoryPrices && Object.keys(r.categoryPrices).length
      ? '_CNY_by-category'
      : Array.isArray(r.priceBands) && r.priceBands.length
        ? `_TIER_${r.priceBands.length}`
        : (r.priceMin !== null || r.priceMax !== null ? `_CNY_${r.priceMin === null ? 'any' : r.priceMin.toFixed(2)}-${r.priceMax === null ? 'any' : r.priceMax.toFixed(2)}` : '');
    return priceSuffix
      + (r.materials !== null ? `_MAT_${r.materials.join('-') || 'none'}` : '')
      + (r.genders !== null ? `_STYLE_${r.genders.join('-') || 'none'}` : '')
      + (r.onlyBestSellers ? '_TOP' : '');
  }
  const f = normalizeFactoryFilters(input, source);
  return (f.priceMode === 'perCategory' ? '_CNY_by-category' : f.priceMin !== null || f.priceMax !== null ? `_CNY_${f.priceMin === null ? 'any' : f.priceMin.toFixed(2)}-${f.priceMax === null ? 'any' : f.priceMax.toFixed(2)}` : '') + (f.materials.length !== taxonomyOf(source).materials.length ? `_MAT_${f.materials.join('-') || 'none'}` : '') + (f.genders.length !== FACTORY_GENDERS.length ? `_STYLE_${f.genders.join('-') || 'none'}` : '');
}
export function sortCatalogProducts(products, sortBy = 'catalog_order', source) {
  const base = sortFactoryProductsForCatalog(products, source);
  if (!sortBy || sortBy === 'catalog_order') return base;
  const ranks = new Map(base.map((p, i) => [p.id, i]));
  const rank = p => ranks.get(p.id) ?? Infinity;
  if (sortBy === 'best_seller_first') {
    return [...base].sort((a, b) => Number(b.isBestSeller === true) - Number(a.isBestSeller === true) || rank(a) - rank(b));
  }
  if (sortBy === 'newest') {
    return [...base].sort((a, b) => {
      const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0;
      const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0;
      return tb - ta || rank(a) - rank(b);
    });
  }
  if (sortBy === 'price_asc') {
    return [...base].sort((a, b) => minimumPrice(a) - minimumPrice(b) || rank(a) - rank(b));
  }
  if (sortBy === 'price_desc') {
    return [...base].sort((a, b) => {
      const pa = minimumPrice(a), pb = minimumPrice(b);
      const fa = Number.isFinite(pa) ? pa : -1;
      const fb = Number.isFinite(pb) ? pb : -1;
      return fb - fa || rank(a) - rank(b);
    });
  }
  return base;
}
export function catalogPlan(products, category, startPage = 3, filters = {}, source) {
  const selected = selectCatalogProducts(products, factoryFiltersForCategory(filters, category, source), source, { tolerant: isV2Filters(filters) });
  return catalogPlanForItems(selected, startPage, source);
}
// The caller supplies the already selected items for one category.
export function catalogPlanForItems(selected, startPage = 3, source) {
  return taxonomyOf(source).materials.map(material => {
    const defaults = selected.filter(p => p.material === material.key)
      .sort((a, b) => minimumPrice(a) - minimumPrice(b) || a.sku.localeCompare(b.sku, 'en') || a.id.localeCompare(b.id));
    const items = applyFactoryChapterOrder(defaults, source?.catalogOrder, defaults[0]?.category, material.key);
    if (!items.length) return null;
    const pages = Array.from({ length: Math.ceil(items.length / 4) }, (_, i) => items.slice(i * 4, i * 4 + 4));
    const chapter = { material, items, pages, startPage };
    startPage += pages.length;
    return chapter;
  }).filter(Boolean);
}
// Management includes drafts too, but follows the full handbook's category/chapter order.
export function sortFactoryProductsForCatalog(products, source) {
  const ordered = taxonomyOf(source).categories.flatMap(category =>
    catalogPlanForItems(products.filter(p => !isClearanceProduct(p) && p.category === category.key), 3, source).flatMap(chapter => chapter.items));
  const clearance = products.filter(isClearanceProduct).sort((a, b) => {
    const ao = Number.isInteger(a.manualOrder) ? a.manualOrder : Number.MAX_SAFE_INTEGER;
    const bo = Number.isInteger(b.manualOrder) ? b.manualOrder : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    const ap = minimumPrice(a), bp = minimumPrice(b);
    if (ap !== bp) return (Number.isFinite(bp) ? bp : -1) - (Number.isFinite(ap) ? ap : -1);
    return String(a.sku || '').localeCompare(String(b.sku || ''), 'en') || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  const included = new Set([...ordered, ...clearance]);
  // Keep legacy records with unregistered taxonomy reachable in management.
  return [...ordered, ...clearance, ...products.filter(p => !included.has(p))];
}
export function catalogIssues(products, category, settings, filters = {}, currencies) {
  return catalogIssuesForItems(selectCatalogProducts(products, factoryFiltersForCategory(filters, category, settings), settings, { tolerant: isV2Filters(filters) }), settings, currencies);
}
export function catalogIssuesForItems(items, settings, currencies) {
  const errors = [], warnings = [];
  const registry = taxonomyOf(settings), numbered = factoryNumberingEnabled(registry);
  try { resolveCurrencyPlan(settings, currencies, items); } catch (e) { errors.push({ sku: '设置', message: e.message }); }
  if (!items.length) errors.push({ sku: '目录', message: '当前筛选没有匹配的上架产品' });
  for (const p of items) {
    if (isClearanceProduct(p)) {
      const sku = p.sku || p.title || `尾货 (${p.id})`;
      const add = message => errors.push({ sku, message });
      if (!p.mainImage) add('缺少主图');
      if (p.variants.some(v => !Number.isFinite(Number(v.priceCny)) || !(Number(v.priceCny) > 0))) add('请填写有效的尾货人民币价格');
      continue;
    }
    const category = factoryNumberingCategory(registry, p.category);
    const sku = skuCatalogText(p, category) || p.title || `未填写货号 (${p.id})`;
    const add = message => errors.push({ sku, message });
    if (numbered || p.numbered) {
      if (!p.numbered) add('待分配正式货号');
      else if (!isFactorySku(p.sku) || !category?.skuRanges?.includes(Number(p.sku[0]))) add('正式货号与品类号段不符');
      else if (!factorySpecsLocked(p)) add('请上架并确认下单规格');
      if (p.variants.length === 2 && !validFactorySpecs(p)) add('请确认双规格类型与后缀');
    } else if (!p.sku) add('缺少真实货号');
    if (!registry.materials.some(m => m.key === p.material)) add('材质无效');
    if (!p.mainImage) add('缺少主图');
    if (p.variants.some(v => !Number.isFinite(Number(v.priceCny)) || !(Number(v.priceCny) > 0))) add('每个尺寸必须有有效价格');
    if (!numbered && p.variants.length === 2 && (p.variants.some(v => !v.name) || p.variants[0].name === p.variants[1].name)) add('双尺寸需要不同的英文名称');
    if (p.variants.some(v => !v.l || !v.h || !v.w)) warnings.push({ sku, message: '尺寸不完整，将省略该尺寸词条' });
    if (!p.colors.length) warnings.push({ sku, message: '未填写颜色，将省略颜色行' });
    if (p.colors.some(k => !settings.colors.some(c => c.key === k))) add('颜色库中存在失效选项');
  }
  return { errors, warnings };
}
