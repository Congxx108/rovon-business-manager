import { readFactoryProductById, readFactoryProducts, readFactoryProductsByIds, readFactorySettings } from '@/lib/catalog/factoryRepository';
import { readFactoryOrder } from '@/lib/catalog/factoryOrderRepository';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import {
  CLEARANCE_CATEGORY,
  CLEARANCE_MATERIAL,
  normalizeFactoryFilters,
  selectCatalogProducts,
  sortFactoryProductsForCatalog,
  factoryGender,
  FACTORY_GENDERS,
} from '@/lib/catalog/factoryCatalog';
import { inspectFactorySelection, selectionProblem } from '@/lib/catalog/factorySelection';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { factoryNumberingCategory, factoryOrderCode, skuCatalogText } from '@/lib/catalog/factorySku';
import { resolveCurrencyPlan, formatCurrencyPrice, DEFAULT_CURRENCY_SELECTION } from '@/lib/catalog/factoryCurrencies';
import {
  formatShareWatermark,
  hongKongDateString,
  shareBlockReason,
  shareCookieMatches,
} from '@/lib/catalog/shareSecurity';
import { resolveWhatsAppChannel } from '@/lib/catalog/whatsappChannels';
import { deriveR2ImageStem, getR2PublicBaseUrl } from '@/lib/catalog/r2Storage';

export function checkShareAccess(share, cookieValue = '', now = new Date()) {
  const blocked = shareBlockReason(share, now);
  if (blocked) return { status: 'blocked', reason: blocked };
  if (share.passwordHash && !shareCookieMatches(share, cookieValue)) {
    return { status: 'locked', reason: 'password_required' };
  }
  return { status: 'ok', reason: '' };
}

const quoteVariantKey = (variant, index) => variant.suffix ? String(variant.suffix) : 'index-' + index;

export function createShareQuoteSnapshot(products, settings, currencies = DEFAULT_CURRENCY_SELECTION) {
  return {
    plan: resolveCurrencyPlan(settings, currencies, products),
    prices: Object.fromEntries(products.map(product => [
      product.id, Object.fromEntries(product.variants.map((variant, index) => [quoteVariantKey(variant, index), variant.priceCny])),
    ])),
  };
}

export async function resolveShareProducts(share) {
  const [allProducts, rawSettings, catalogOrder] = await Promise.all([
    readFactoryProducts(),
    readFactorySettings(),
    readFactoryOrder(),
  ]);
  const settings = { ...rawSettings, catalogOrder };
  const registry = taxonomyOf(settings);

  let matched = [];
  if (share.source === 'selected') {
    const inspected = inspectFactorySelection(allProducts, share.productIds || [], registry);
    matched = inspected.items;
  } else {
    let filters;
    try {
      filters = normalizeFactoryFilters(share.filters ?? false, registry);
    } catch {
      throw Object.assign(new Error('分享范围已失效，请重新创建链接。'), { status: 422, code: 'SHARE_SCOPE_UNAVAILABLE' });
    }
    matched = selectCatalogProducts(allProducts, filters, registry);
  }

  if (share.quoteSnapshot) {
    const { prices, plan } = share.quoteSnapshot;
    if (!prices || !plan?.primary || !plan?.secondary) {
      throw Object.assign(new Error('分享报价不可用，请重新生成链接。'), { status: 422, code: 'SHARE_SCOPE_UNAVAILABLE' });
    }
    settings.currencies = [plan.primary, plan.secondary];
    matched = matched.flatMap(product => {
      if (!Object.hasOwn(prices, product.id)) return [];
      const stored = prices[product.id];
      const variants = product.variants.flatMap((variant, index) => {
        const key = quoteVariantKey(variant, index);
        return Object.hasOwn(stored, key) ? [{ ...variant, priceCny: stored[key] }] : [];
      });
      return variants.length ? [{ ...product, variants }] : [];
    });
  }

  const ordered = sortFactoryProductsForCatalog(matched, settings).filter(
    p => p.listed && !p.deletionPending && p.mainImage
  );

  const selection = share.currencies && share.currencies.primary && share.currencies.secondary
    ? share.currencies
    : DEFAULT_CURRENCY_SELECTION;
  let currencyPlan;
  try {
    currencyPlan = share.quoteSnapshot?.plan || resolveCurrencyPlan(settings, selection, ordered);
  } catch {
    currencyPlan = resolveCurrencyPlan(settings, DEFAULT_CURRENCY_SELECTION, ordered);
  }

  return { products: ordered, settings, registry, currencyPlan };
}

/**
 * Targeted O(k) share product resolver for buyer inquiry submission.
 * Fetches only the submitted product IDs instead of scanning all factory_products,
 * while enforcing the exact same share scope, filters, listed state, and locked quote snapshot.
 */
export async function resolveShareProductsByIds(share, requestedIds = []) {
  let candidateIds = Array.from(
    new Set(
      (Array.isArray(requestedIds) ? requestedIds : [])
        .filter(id => typeof id === 'string' && id.trim())
        .map(id => id.trim())
    )
  ).slice(0, 100);

  if (share.source === 'selected') {
    const allowed = new Set(share.productIds || []);
    candidateIds = candidateIds.filter(id => allowed.has(id));
  }
  if (share.quoteSnapshot) {
    const { prices, plan } = share.quoteSnapshot;
    if (!prices || !plan?.primary || !plan?.secondary) {
      throw Object.assign(new Error('分享报价不可用，请重新生成链接。'), { status: 422, code: 'SHARE_SCOPE_UNAVAILABLE' });
    }
    candidateIds = candidateIds.filter(id => Object.hasOwn(prices, id));
  }

  const [fetched, rawSettings] = await Promise.all([
    candidateIds.length ? readFactoryProductsByIds(candidateIds) : Promise.resolve([]),
    readFactorySettings(),
  ]);
  const settings = { ...rawSettings };
  const registry = taxonomyOf(settings);

  let matched = [];
  if (share.source === 'selected') {
    const inspected = inspectFactorySelection(fetched, candidateIds, registry);
    matched = inspected.items;
  } else {
    let filters;
    try {
      filters = normalizeFactoryFilters(share.filters ?? false, registry);
    } catch {
      throw Object.assign(new Error('分享范围已失效，请重新创建链接。'), { status: 422, code: 'SHARE_SCOPE_UNAVAILABLE' });
    }
    matched = selectCatalogProducts(fetched, filters, registry);
  }

  if (share.quoteSnapshot) {
    const { prices, plan } = share.quoteSnapshot;
    settings.currencies = [plan.primary, plan.secondary];
    matched = matched.flatMap(product => {
      if (!Object.hasOwn(prices, product.id)) return [];
      const stored = prices[product.id];
      const variants = product.variants.flatMap((variant, index) => {
        const key = quoteVariantKey(variant, index);
        return Object.hasOwn(stored, key) ? [{ ...variant, priceCny: stored[key] }] : [];
      });
      return variants.length ? [{ ...product, variants }] : [];
    });
  }

  const valid = matched.filter(p => p.listed && !p.deletionPending && p.mainImage);
  const selection = share.currencies && share.currencies.primary && share.currencies.secondary
    ? share.currencies
    : DEFAULT_CURRENCY_SELECTION;
  let currencyPlan;
  try {
    currencyPlan = share.quoteSnapshot?.plan || resolveCurrencyPlan(settings, selection, valid);
  } catch {
    currencyPlan = resolveCurrencyPlan(settings, DEFAULT_CURRENCY_SELECTION, valid);
  }

  return { products: valid, settings, registry, currencyPlan };
}

export async function buildPublicSharePayload(share, options = {}) {
  const { products, settings, registry, currencyPlan } = await resolveShareProducts(share);
  const resolvedWa = resolveWhatsAppChannel(settings, options?.wa);
  const dateStr = hongKongDateString();
  const showSecondary = share.showSecondaryCurrency !== false;
  const colorByKey = new Map((settings.colors || []).map(c => [c.key, c]));
  const categoryByKey = new Map([...registry.categories, CLEARANCE_CATEGORY].map(c => [c.key, c]));
  const materialByKey = new Map([...registry.materials, CLEARANCE_MATERIAL].map(m => [m.key, m]));
  const genderByKey = new Map(FACTORY_GENDERS.map(g => [g.key, g]));

  const usedCategoryKeys = new Set();
  const usedMaterialKeys = new Set();
  let hasR2Media = false;

  const publicProducts = products.map(p => {
    usedCategoryKeys.add(p.category);
    usedMaterialKeys.add(p.material);
    const label =
      skuCatalogText(p, factoryNumberingCategory(registry, p.category)) ||
      String(p.sku || '').trim() ||
      `STYLE-${String(p.id || '').slice(0, 6).toUpperCase()}`;
    const images = Array.isArray(p.images) && p.images.length ? p.images : (p.mainImage ? [p.mainImage] : []);
    const mainIndex = Math.max(0, images.indexOf(p.mainImage));
    const orderedImages = mainIndex > 0
      ? [images[mainIndex], ...images.filter((_, idx) => idx !== mainIndex)]
      : images;
    const imageKeys = orderedImages.map(url => deriveR2ImageStem(url));
    if (imageKeys.some(Boolean)) hasR2Media = true;

    const variants = (p.variants || []).map((v, idx) => {
      const priceCny = Number(v.priceCny);
      const validPrice = Number.isFinite(priceCny) && priceCny > 0;
      const weightVal = Number(v.weightKg);
      const cleanVariantName = String(v.name || '').trim();
      return {
        index: idx,
        suffix: v.suffix || 0,
        orderCode: factoryOrderCode(p, v) || label,
        label: cleanVariantName || (p.variants.length === 1 ? 'Standard' : `Option ${idx + 1}`),
        l: v.l || null,
        h: v.h || null,
        w: v.w || null,
        weightKg: Number.isFinite(weightVal) && weightVal > 0 ? weightVal : null,
        primaryPrice: validPrice ? formatCurrencyPrice(priceCny, currencyPlan.primary) : '',
        secondaryPrice: validPrice && showSecondary ? formatCurrencyPrice(priceCny, currencyPlan.secondary) : '',
      };
    });

    const colors = (p.colors || [])
      .map(key => colorByKey.get(key))
      .filter(Boolean)
      .map(c => ({ key: c.key, en: c.en || c.zh, hex: c.hex }));

    const genderKey = factoryGender(p);
    const genderInfo = genderByKey.get(genderKey);

    return {
      id: p.id,
      sku: p.sku || '',
      label,
      category: p.category,
      categoryEn: categoryByKey.get(p.category)?.en || p.category,
      categoryZh: categoryByKey.get(p.category)?.zh || p.category,
      material: p.material,
      materialEn: materialByKey.get(p.material)?.en || p.material,
      materialZh: materialByKey.get(p.material)?.zh || p.material,
      gender: genderKey,
      genderEn: genderInfo?.en || '',
      featureText: typeof p.feature === 'string' ? p.feature.trim() : typeof p.feature?.text === 'string' ? p.feature.text.trim() : '',
      colors,
      imageCount: orderedImages.length,
      ...(imageKeys.some(Boolean) ? { imageKeys } : {}),
      isBestSeller: p.isBestSeller === true,
      businessLine: p.businessLine || 'factory',
      stockQty: Number.isInteger(p.stockQty) ? p.stockQty : null,
      variants,
    };
  });

  return {
    ...(hasR2Media ? { mediaBaseUrl: getR2PublicBaseUrl() } : {}),
    share: {
      token: share.token,
      shortCode: share.shortCode,
      title: share.title,
      isPublication: Boolean(share.publishedPresetId),
      customerLabel: share.customerLabel,
      date: dateStr,
      watermarkEnabled: share.watermarkEnabled !== false,
      watermarkText: formatShareWatermark(share, dateStr),
      allowPdfDownload: share.allowPdfDownload === true,
      showSecondaryCurrency: showSecondary,
      expiresAt: share.expiresAt || null,
    },
    brand: {
      moq: settings.moq || '',
      whatsappDigits: resolvedWa.digits,
      whatsappCode: resolvedWa.code,
      email: settings.email || '',
      hasOwnerPhoto: Boolean(settings.showroomPhotos?.owner),
      hasFactoryPhoto: Boolean(settings.showroomPhotos?.factory),
    },
    currency: {
      primary: { code: currencyPlan.primary.code, symbol: currencyPlan.primary.symbol },
      secondary: showSecondary ? { code: currencyPlan.secondary.code, symbol: currencyPlan.secondary.symbol } : null,
    },
    categories: [...registry.categories, CLEARANCE_CATEGORY]
      .filter(c => usedCategoryKeys.has(c.key))
      .map(c => ({ key: c.key, en: c.en, zh: c.zh })),
    materials: [...registry.materials, CLEARANCE_MATERIAL]
      .filter(m => usedMaterialKeys.has(m.key))
      .map(m => ({ key: m.key, en: m.en, zh: m.zh })),
    products: publicProducts,
  };
}

export async function resolveShareProductById(share, productId) {
  if (!productId || typeof productId !== 'string') return null;
  if (share.source === 'selected' && !(share.productIds || []).includes(productId)) return null;
  if (share.quoteSnapshot) {
    const { prices, plan } = share.quoteSnapshot;
    if (!prices || !plan?.primary || !plan?.secondary || !Object.hasOwn(prices, productId)) return null;
  }

  const [product, { registry }] = await Promise.all([
    readFactoryProductById(productId),
    readTaxonomySettings(),
  ]);
  if (!product || !product.listed || product.deletionPending || !product.mainImage) return null;

  if (share.source === 'selected') {
    if (selectionProblem(product, registry)) return null;
  } else {
    let filters;
    try {
      filters = normalizeFactoryFilters(share.filters ?? false, registry);
    } catch {
      return null;
    }
    if (!selectCatalogProducts([product], filters, registry).length) return null;
  }

  if (share.quoteSnapshot) {
    const stored = share.quoteSnapshot.prices[product.id];
    const hasQuotedVariant = (product.variants || []).some((variant, index) =>
      Object.hasOwn(stored, quoteVariantKey(variant, index))
    );
    if (!hasQuotedVariant) return null;
  }

  return product;
}

export async function resolveShareImageUrl(share, productId, imageIndex = 0) {
  const product = await resolveShareProductById(share, productId);
  if (!product) return null;

  const images = Array.isArray(product.images) && product.images.length
    ? product.images
    : (product.mainImage ? [product.mainImage] : []);
  const mainIndex = Math.max(0, images.indexOf(product.mainImage));
  const orderedImages = mainIndex > 0
    ? [images[mainIndex], ...images.filter((_, idx) => idx !== mainIndex)]
    : images;
  const idx = Number.isInteger(imageIndex) && imageIndex >= 0 ? imageIndex : 0;
  return orderedImages[idx] || orderedImages[0] || null;
}
