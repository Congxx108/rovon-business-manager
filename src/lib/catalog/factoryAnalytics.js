import { FACTORY_GENDERS, factoryGender } from '@/lib/catalog/factoryCatalog';
import { matchesFactorySearch } from '@/lib/catalog/factorySku';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

const bands = (a, b) => [
  { label: '低价', min: 0, max: a }, { label: '中价', min: a, max: b }, { label: '高价', min: b, max: null }
];
// Editable examples, not market benchmarks or recommended business targets.
export const defaultPriceBands = source => Object.fromEntries(taxonomyOf(source).categories.map(c => [c.key, ({ travel: bands(30,60), shoulder: bands(15,30), chest_waist: bands(10,20) })[c.key] || [{ label: '全部价格', min: 0, max: null }]]));

function amount(value) {
  if (!['string', 'number'].includes(typeof value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value)) || !Number.isFinite(Number(value)) || Number(value) > 999999) throw new Error('分段金额须为 0 至 999999 的有效数字，最多两位小数。');
  return Number(value);
}
export function normalizePriceBands(input, source) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 100) throw new Error('价格分段配置无效。');
  const result = {};
  for (const [key, rows] of Object.entries(input)) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || !Array.isArray(rows) || rows.length < 1 || rows.length > 8) throw new Error('每个品类需要 1 至 8 个价格段。');
    result[key] = rows.map((r, i) => {
      if (!r || typeof r.label !== 'string') throw new Error('请填写价格段名称。');
      const label = r.label.trim(), min = amount(r.min), max = r.max === null ? null : amount(r.max);
      if (!label || label.length > 16) throw new Error('价格段名称需要 1 至 16 个字符。');
      if ((i === 0 && min !== 0) || (max !== null && max <= min) || (i === rows.length - 1 ? max !== null : max === null)) throw new Error('价格段从 0 开始，末段不限上限，其他上限必须大于下限。');
      return { label, min, max };
    });
    if (new Set(result[key].map(r => r.label)).size !== rows.length) throw new Error('同一品类的价格段名称不能重复。');
    if (result[key].some((r, i) => i > 0 && r.min !== result[key][i - 1].max)) throw new Error('价格段必须连续且不重叠。');
  }
  for (const c of taxonomyOf(source).categories) if (!result[c.key]) throw new Error(`${c.zh}缺少价格分段。`);
  return result;
}
export const categoryPriceBands = (config, category) => config[category] || [{ label: '全部价格', min: 0, max: null }];
export const priceBandLabel = b => b.max === null ? `≥ ${b.min} 元` : b.min === 0 ? `＜ ${b.max} 元` : `${b.min}–＜${b.max} 元`;
export const bandIndex = (price, rows) => rows.findIndex(b => price >= b.min && (b.max === null || price < b.max));
export function quoteInfo(p, config) {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const prices = variants.map(v => v.priceCny).filter(v => v !== null && v !== undefined && String(v).trim() !== '').map(Number).filter(v => Number.isFinite(v) && v > 0);
  const min = prices.length ? Math.min(...prices) : null;
  const rows = categoryPriceBands(config, p.category);
  return { min, max: prices.length ? Math.max(...prices) : null, band: min === null ? -1 : bandIndex(min, rows), incomplete: !variants.length || prices.length !== variants.length, crossBand: new Set(prices.map(v => bandIndex(v, rows))).size > 1 };
}
export function listedFactoryProducts(products) {
  const seen = new Set();
  return products.filter(p => {
    if (p.businessLine !== 'factory' || p.listed !== true || p.deletionPending || p.deleted || p.deletedAt || seen.has(p.id)) return false;
    seen.add(p.id); return true;
  });
}
export function filterAnalyticsProducts(products, filters, config, source) {
  const min = filters.priceMin === '' ? null : amount(filters.priceMin);
  const max = filters.priceMax === '' ? null : amount(filters.priceMax);
  if (min !== null && max !== null && min > max) throw new Error('最低起价不能大于最高起价。');
  const registry = taxonomyOf(source);
  return listedFactoryProducts(products).filter(p => {
    if (filters.category && p.category !== filters.category || filters.material && p.material !== filters.material || filters.gender && factoryGender(p) !== filters.gender) return false;
    if (!matchesFactorySearch(p, filters.search, registry)) return false;
    const price = quoteInfo(p, config).min;
    return (min === null && max === null) || (price !== null && (min === null || price >= min) && (max === null || price <= max));
  });
}
export const defaultAnalyticsFilters = () => ({ category: '', material: '', gender: '', priceMin: '', priceMax: '', search: '' });
export function analyticsDimensions(products, source) {
  const { categories, materials } = taxonomyOf(source);
  const expand = (known, field) => [...known, ...[...new Set(products.map(p => p[field]).filter(Boolean))].filter(key => !known.some(v => v.key === key)).map(key => ({ key, zh: `未配置 · ${key}` }))];
  return { categories: expand(categories, 'category'), materials: expand(materials, 'material'), genders: FACTORY_GENDERS };
}
export const share = (count, total) => total ? `${(count / total * 100).toFixed(1)}%` : '0.0%';
