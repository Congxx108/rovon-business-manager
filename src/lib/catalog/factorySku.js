export const FACTORY_SPEC_TYPES = {
  size: { zh: '大小号', labels: ['小号', '大号'], names: ['Small', 'Large'] },
  orientation: { zh: '横竖款', labels: ['横款', '竖款'], names: ['Horizontal', 'Vertical'] }
};

export const initialNumbering = [
  { key: 'travel', zh: '旅行包', en: 'Travel Bags', skuPrefix: 'TR', digit: 1 },
  { key: 'backpack', zh: '双肩包', en: 'Backpacks', skuPrefix: 'BP', digit: 2 },
  { key: 'shoulder', zh: '单肩／斜挎包', en: 'Shoulder & Crossbody Bags', skuPrefix: 'SC', digit: 3 },
  { key: 'chest_waist', zh: '胸腰包', en: 'Chest & Waist Bags', skuPrefix: 'CW', digit: 4 }
];

export const isFactorySku = sku => /^[1-9][0-9]{3}$/.test(sku ?? '') && !String(sku).endsWith('000');
export const factoryNumberingEnabled = registry => registry.categories.some(c => c.skuPrefix);
export const factoryNumberingCategory = (registry, key) => registry.categories.find(c => c.key === key);
export const factorySpecType = type => Object.hasOwn(FACTORY_SPEC_TYPES, type) ? FACTORY_SPEC_TYPES[type] : undefined;
// Previously issued numbers had their specification structure locked at issuance.
export const factorySpecsLocked = product => product?.numbered === true && product.specsLocked !== false;
export const factorySkuReserved = product => product?.numbered === true && !product.listed && product.specsLocked === false;

export function inferFactorySpecs(variants) {
  if (variants.length !== 2) return null;
  const names = variants.map(v => String(v.name ?? '').trim().toLowerCase());
  for (const [variantType, spec] of Object.entries(FACTORY_SPEC_TYPES)) {
    const suffixes = names.map(name => spec.names.findIndex(s => s.toLowerCase() === name) + 1);
    if (suffixes.includes(1) && suffixes.includes(2)) return { variantType, suffixes };
  }
  return null;
}

export function validFactorySpecs(product) {
  const { variants, variantType } = product;
  return variants.length === 1
    ? !variantType && !variants[0].suffix
    : Boolean(factorySpecType(variantType)) && variants.some(v => v.suffix === 1) && variants.some(v => v.suffix === 2);
}

export function skuCatalogText(product, category) {
  return product.numbered && category?.skuPrefix ? `${category.skuPrefix}-${product.sku}` : product.sku;
}

export function factoryProductLabel(product, registry) {
  return skuCatalogText(product, factoryNumberingCategory(registry, product.category)) || product.title || '未填写货号';
}

export const factoryVariantLabel = (product, variant) => product.numbered && variant.suffix ? `-${variant.suffix} ${variant.name}` : variant.name;
export const factoryOrderCode = (product, variant) => factorySpecsLocked(product) ? (variant.suffix ? `${product.sku}-${variant.suffix}` : product.sku) : '';

export function requestedFactoryVariant(product, input, registry) {
  const match = String(input || '').trim().match(/^(?:([a-z]{2,6})[-\s]?)?([1-9][0-9]{3})-([12])$/i);
  if (!match || !factorySpecsLocked(product) || match[2] !== product.sku) return undefined;
  const category = factoryNumberingCategory(registry, product.category);
  if (match[1] && match[1].toUpperCase() !== category?.skuPrefix) return undefined;
  return product.variants.find(v => v.suffix === Number(match[3]));
}

export function matchesFactorySearch(product, input, registry) {
  const query = String(input || '').trim().toLowerCase();
  if (!query) return true;
  if (/^(?:[a-z]{2,6}[-\s]?)?[1-9][0-9]{3}-[12]$/.test(query)) {
    return Boolean(requestedFactoryVariant(product, query, registry)) || product.legacySku?.toLowerCase() === query || (!product.numbered && product.sku?.toLowerCase() === query);
  }
  const category = factoryNumberingCategory(registry, product.category);
  const display = skuCatalogText(product, category) || '';
  const description = `${product.sku || ''} ${product.title || ''}`;
  return [description, product.legacySku, display, display.replace('-', ' ')].some(value => value?.toLowerCase().includes(query));
}

export function nextFactorySku(digit, reserved) {
  for (let serial = 1; serial <= 999; serial++) {
    const sku = String(digit * 1000 + serial);
    if (!reserved.has(sku)) return sku;
  }
  throw new Error(`${digit} 号段已用满，请在品类管理启用该品类的新号段。`);
}
