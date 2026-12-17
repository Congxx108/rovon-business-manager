import {
  DEFAULT_COLORS,
  FACTORY_GENDERS,
  FEATURES,
  factoryGender,
  usd,
} from '@/lib/catalog/factoryCatalog';
import { normalizeCurrencies } from '@/lib/catalog/factoryCurrencies';
import {
  FACTORY_SPEC_TYPES,
  factorySkuReserved,
  factorySpecsLocked,
  skuCatalogText,
} from '@/lib/catalog/factorySku';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const literal = typeof value === 'string' && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${literal.replaceAll('"', '""')}"`;
}

function formatDimensions(variant) {
  if (!variant) return '';
  const { l, h, w } = variant;
  if (l && h && w) return `${l}×${h}×${w}`;
  const parts = [];
  if (l) parts.push(`L${l}`);
  if (h) parts.push(`H${h}`);
  if (w) parts.push(`W${w}`);
  return parts.join(' / ');
}

function formatPriceNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : '';
}

function formatWeightNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(3)) : '';
}

function formatUsd(priceCny, rate) {
  const n = Number(priceCny);
  const r = Number(rate);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(r) || r <= 0) return '';
  try {
    return Number(usd(n, r));
  } catch {
    return '';
  }
}

function formatShanghaiTimestamp(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = type => parts.find(p => p.type === type)?.value || '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
}

function formatStatus(product) {
  if (product.deletionPending) return '待完成删除';
  return product.listed ? '已上架' : '未上架';
}

function formatNumberingStatus(product) {
  if (factorySpecsLocked(product)) return '已锁号';
  if (factorySkuReserved(product)) return '预留未上架';
  return product.sku ? '历史/自定义号' : '未发号';
}

function formatSpecType(product) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length <= 1) return '单规格';
  const spec = product.variantType ? FACTORY_SPEC_TYPES[product.variantType] : null;
  return spec ? `双规格·${spec.zh}` : '双规格';
}

function statusSortRank(product) {
  if (product.deletionPending) return 2;
  return product.listed ? 0 : 1;
}

export function sortFactoryProductsForCsv(products, settings) {
  const { categories } = taxonomyOf(settings);
  const categoryRank = new Map(categories.map((c, idx) => [c.key, idx]));
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  return [...products].sort((a, b) => {
    const catA = categoryRank.has(a.category) ? categoryRank.get(a.category) : 9999;
    const catB = categoryRank.has(b.category) ? categoryRank.get(b.category) : 9999;
    if (catA !== catB) return catA - catB;

    const stA = statusSortRank(a);
    const stB = statusSortRank(b);
    if (stA !== stB) return stA - stB;

    const skuCmp = collator.compare(String(a.sku || 'ZZZZ'), String(b.sku || 'ZZZZ'));
    if (skuCmp !== 0) return skuCmp;

    return collator.compare(String(a.title || ''), String(b.title || ''));
  });
}

// Column order arranged left-to-right by operational priority:
// 1. Identity -> 2. Listing & Priority -> 3. Classification -> 4. Pricing ->
// 5. Dimensions & Weight -> 6. Appearance & Features -> 7. Asset Readiness & Audit
export function buildFactoryProductsCsv(products, settings = {}) {
  const { categories, materials } = taxonomyOf(settings);
  const categoryMap = new Map(categories.map(c => [c.key, c]));
  const materialMap = new Map(materials.map(m => [m.key, m]));
  const genderMap = new Map(FACTORY_GENDERS.map(g => [g.key, g.zh]));
  const featureMap = new Map(FEATURES.map(f => [f.key, f.zh]));
  const colorList = Array.isArray(settings?.colors) && settings.colors.length ? settings.colors : DEFAULT_COLORS;
  const colorMap = new Map(colorList.map(c => [c.key, c.zh || c.en || c.key]));
  const usdEntry = normalizeCurrencies(settings).find(c => c.code === 'USD');
  const rate = Number(usdEntry?.rate || settings?.exchangeRate || settings?.rate);

  const columns = [
    ['对外货号', p => skuCatalogText(p, categoryMap.get(p.category)) || p.sku || ''],
    ['内部产品名称', p => p.title || ''],
    ['旧货号', p => p.legacySku || ''],
    ['上架状态', p => formatStatus(p)],
    ['主推款', p => (p.isBestSeller ? '是' : '否')],
    ['品类', p => categoryMap.get(p.category)?.zh || p.category || ''],
    ['材质', p => materialMap.get(p.material)?.zh || p.material || ''],
    ['适用属性', p => genderMap.get(factoryGender(p)) || ''],
    ['规格类型', p => formatSpecType(p)],
    ['主/小号报价(RMB)', p => formatPriceNumber(p.variants?.[0]?.priceCny)],
    ['主/小号参考价(USD)', p => formatUsd(p.variants?.[0]?.priceCny, rate)],
    ['大号/竖款报价(RMB)', p => formatPriceNumber(p.variants?.[1]?.priceCny)],
    ['大号/竖款参考价(USD)', p => formatUsd(p.variants?.[1]?.priceCny, rate)],
    ['规格1名称', p => p.variants?.[0]?.name || ''],
    ['规格1尺寸(L×H×W cm)', p => formatDimensions(p.variants?.[0])],
    ['规格1重量(kg)', p => formatWeightNumber(p.variants?.[0]?.weightKg)],
    ['规格2名称', p => p.variants?.[1]?.name || ''],
    ['规格2尺寸(L×H×W cm)', p => formatDimensions(p.variants?.[1])],
    ['规格2重量(kg)', p => formatWeightNumber(p.variants?.[1]?.weightKg)],
    ['可选颜色', p => (Array.isArray(p.colors) ? p.colors.map(k => colorMap.get(k) || k).filter(Boolean).join(' / ') : '')],
    ['核心特点(英文)', p => p.feature?.text || ''],
    ['特点类型', p => {
      const icon = p.feature?.icon;
      if (!icon || (icon === 'generic' && !p.feature?.text)) return '';
      return featureMap.get(icon) || icon;
    }],
    ['图片张数', p => (Array.isArray(p.images) ? p.images.length : 0)],
    ['主图状态', p => (p.mainImage ? '已设主图' : '缺失')],
    ['发号状态', p => formatNumberingStatus(p)],
    ['最近更新时间', p => formatShanghaiTimestamp(p.updatedAt || p.createdAt)],
  ];

  const sorted = sortFactoryProductsForCsv(products, settings);
  const headerLine = columns.map(([header]) => csvCell(header)).join(',');
  const rows = sorted.map(product => columns.map(([, pick]) => csvCell(pick(product))).join(','));
  return '\uFEFF' + [headerLine, ...rows].join('\r\n');
}
