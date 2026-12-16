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
export const emptyVariant = () => ({ name: '', l: '', h: '', w: '', priceCny: '', weightKg: '', image: '' });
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
  return {
    businessLine: 'clearance',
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
    return {
      name: suffix ? spec.names[suffix - 1] : english(v.name, 12, '尺寸名称'),
      l: optionalNumber(v.l, '长度 L'), h: optionalNumber(v.h, '高度 H'), w: optionalNumber(v.w, '宽度 W'),
      priceCny: optionalNumber(v.priceCny, '人民币价格'),
      weightKg: optionalNumber(Object.hasOwn(v, 'weightKg') ? v.weightKg : old?.weightKg, '重量 KG', 3), image: String(v.image || ''),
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
  return { businessLine: 'factory', sku, title: String(input.title || '').trim().slice(0, 100), category: input.category, material: input.material, gender, images, mainImage, imageScale: Math.max(0.65, Math.min(1, Number(input.imageScale) || 1)), variants, ...(variantType ? { variantType } : {}), colors: [...new Set(input.colors || [])], feature, listed: input.listed === true, isBestSeller };
}
export function usd(cny, rate) {
  if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) throw new Error('汇率必须大于 0，请先保存品牌设置。');
  const amount = Number(cny) / Number(rate);
  if (!Number.isFinite(amount) || amount >= 1e21) throw new Error('美元价格超出可显示范围，请核对汇率或人民币报价。');
  return amount.toFixed(2);
}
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
export function normalizeFactoryFilters(input = {}, source) {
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
export function matchesFactoryFilters(p, filters) {
  const line = filters.businessLine || 'factory';
  const productLine = isClearanceProduct(p) ? 'clearance' : 'factory';
  if (line !== 'all' && productLine !== line) return false;
  if (productLine === 'clearance') {
    if (filters.priceMode === 'perCategory') return false;
    if (filters.priceMin === null && filters.priceMax === null) return true;
    return p.variants.some(v => {
      if (v.priceCny === null || v.priceCny === undefined || String(v.priceCny).trim() === '') return false;
      const price = Number(v.priceCny);
      return Number.isFinite(price) && price > 0 && (filters.priceMin === null || price >= filters.priceMin) && (filters.priceMax === null || price <= filters.priceMax);
    });
  }
  if ((filters.category && p.category !== filters.category) || !filters.materials.includes(p.material) || (filters.genders && !filters.genders.includes(factoryGender(p)))) return false;
  const range = filters.priceMode === 'perCategory' ? filters.categoryPrices[p.category] : filters;
  if (!range || (filters.priceMode === 'perCategory' && !range.enabled)) return false;
  if (range.priceMin === null && range.priceMax === null) return true;
  // Test actual variant quotes separately. A gap between two prices is not a match.
  // Never trim variants: selecting this reference keeps the entire original product.
  return p.variants.some(v => {
    if (v.priceCny === null || v.priceCny === undefined || String(v.priceCny).trim() === '') return false;
    const price = Number(v.priceCny);
    return Number.isFinite(price) && price > 0 && (range.priceMin === null || price >= range.priceMin) && (range.priceMax === null || price <= range.priceMax);
  });
}
export function filterFactoryProducts(products, input = {}, source) {
  const { search = '', status = 'listed' } = input, filters = normalizeFactoryFilters(input, source);
  if (typeof search !== 'string' || !['all', 'listed', 'unlisted'].includes(status)) throw new Error('搜索或目录状态筛选无效。');
  const registry = taxonomyOf(source);
  return products.filter(p => matchesFactoryFilters(p, filters) && matchesFactorySearch(p, search, registry) && (status === 'all' || p.listed === (status === 'listed')));
}
export function selectCatalogProducts(products, input = {}, source) {
  const filters = normalizeFactoryFilters(input, source);
  const line = filters.businessLine || 'factory';
  return filterFactoryProducts(
    products.filter(p => !p.deletionPending && (line === 'all' || (line === 'clearance' ? isClearanceProduct(p) : p.businessLine === 'factory'))),
    { ...filters, status: 'listed' },
    source
  );
}
export function catalogTargets(products, input = {}, source) {
  const selected = selectCatalogProducts(products, input, source);
  const targets = taxonomyOf(source).categories.filter(c => selected.some(p => p.category === c.key));
  if (selected.some(isClearanceProduct)) targets.push(CLEARANCE_CATEGORY);
  return targets;
}
export function factoryFilterSummary(input = {}, source) {
  const { categories, materials } = taxonomyOf(source);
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
  const f = normalizeFactoryFilters(input, source);
  return (f.priceMode === 'perCategory' ? '_CNY_by-category' : f.priceMin !== null || f.priceMax !== null ? `_CNY_${f.priceMin === null ? 'any' : f.priceMin.toFixed(2)}-${f.priceMax === null ? 'any' : f.priceMax.toFixed(2)}` : '') + (f.materials.length !== taxonomyOf(source).materials.length ? `_MAT_${f.materials.join('-') || 'none'}` : '') + (f.genders.length !== FACTORY_GENDERS.length ? `_STYLE_${f.genders.join('-') || 'none'}` : '');
}
export function catalogPlan(products, category, startPage = 3, filters = {}, source) {
  const selected = selectCatalogProducts(products, factoryFiltersForCategory(filters, category, source), source);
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
  return catalogIssuesForItems(selectCatalogProducts(products, factoryFiltersForCategory(filters, category, settings), settings), settings, currencies);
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
