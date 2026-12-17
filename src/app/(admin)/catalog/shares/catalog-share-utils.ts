/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  CLEARANCE_CATEGORY,
  FACTORY_GENDERS,
  factoryFilterSummary,
  factoryGender,
  isClearanceProduct,
  isShowroomEligible,
  isV2Filters,
  legacyFiltersToV2,
  matchesV2Rule,
  minimumPrice,
  normalizeFactoryFilters,
  productTags,
  selectCatalogProducts,
  sortCatalogProducts,
} from "@/lib/catalog/factoryCatalog";
import {
  DEFAULT_CURRENCY_SELECTION,
  formatCurrencyPrice,
  resolveCurrencyPlan,
} from "@/lib/catalog/factoryCurrencies";
import { inspectFactorySelection } from "@/lib/catalog/factorySelection";
import { appendWhatsAppParam } from "@/lib/catalog/whatsappChannels";

export function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function buildShareUrl(token: string, publicOrigin: string, waCode = "") {
  const base = publicOrigin
    ? `${publicOrigin}/c/${encodeURIComponent(token)}`
    : typeof window === "undefined"
      ? `/c/${token}`
      : `${window.location.origin}/c/${token}`;
  return appendWhatsAppParam(base, waCode);
}

export function buildCustomerMessage(share: any, plainPassword = "", publicOrigin = "", waCode = "") {
  const url = buildShareUrl(share.token, publicOrigin, waCode);
  const lines = [
    `Hi ${share.customerLabel},`,
    `Here is your customized ROVON wholesale bag catalog (${share.title}):`,
    url,
  ];
  if (plainPassword) {
    lines.push(`Access Password: ${plainPassword}`);
  } else if (share.hasPassword) {
    lines.push("(Password protected — please use the access password we shared.)");
  }
  if (share.expiresAt) {
    lines.push(`Valid until: ${String(share.expiresAt).slice(0, 10)}`);
  }
  lines.push("You can tap styles to view details, select quantities, and send your list back directly on WhatsApp.");
  return lines.join("\n");
}

export function randomPassword(length = 6) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join("");
}

export function toV2Draft(source: "filters" | "selected", filters: any, registry: any) {
  if (source === "selected") {
    const sortBy = isV2Filters(filters) ? filters.sortBy || "catalog_order" : "catalog_order";
    return { version: 2, rules: [], includeIds: [], excludeIds: [], sortBy };
  }
  return legacyFiltersToV2(filters || {}, registry);
}

export type CatalogResolvedPreview = {
  rawMatched: any[];
  displayable: any[];
  missingImageCount: number;
  factoryDisplayableCount: number;
  clearanceDisplayableCount: number;
  categoryBreakdown: Array<{ key: string; zh: string; count: number }>;
  summary: string;
  currencyPlan: any;
  currencyError: string;
  error: string;
};

export function resolveCatalogScopePreview({
  products,
  source,
  filters,
  productIds,
  currencies,
  settings,
  registry,
  catalogSource,
}: {
  products: any[];
  source: "filters" | "selected";
  filters: any;
  productIds: string[];
  currencies: { primary: string; secondary: string };
  settings: any;
  registry: any;
  catalogSource: any;
}): CatalogResolvedPreview {
  const categories = registry?.categories || [];
  let rawMatched: any[] = [];
  let summary = "";
  let error = "";
  let sortBy = isV2Filters(filters) ? filters.sortBy || "catalog_order" : "catalog_order";

  if (source === "selected") {
    const inspected = inspectFactorySelection(products, productIds || [], registry);
    rawMatched = inspected.items;
    summary = `手工自选 ${productIds.length} 款`;
    if (inspected.invalid.length > 0) {
      error = `自选清单中有 ${inspected.invalid.length} 款失效产品（已下架/已删除或缺资料）。`;
    }
  } else {
    try {
      const tolerant = isV2Filters(filters);
      const normalized: any = normalizeFactoryFilters(filters || {}, registry, { tolerant });
      if (isV2Filters(normalized)) sortBy = normalized.sortBy || "catalog_order";
      rawMatched = selectCatalogProducts(products, normalized, registry, { tolerant });
      summary = factoryFilterSummary(normalized, registry);
    } catch (e) {
      error = e instanceof Error ? e.message : "筛选条件无效";
    }
  }

  const displayableUnsorted = rawMatched.filter(isShowroomEligible);
  const displayable = sortCatalogProducts(displayableUnsorted, sortBy, catalogSource);
  const missingImageCount = rawMatched.length - displayable.length;

  const countsByCat = new Map<string, number>();
  let factoryDisplayableCount = 0;
  let clearanceDisplayableCount = 0;
  for (const p of displayable) {
    if (isClearanceProduct(p)) {
      clearanceDisplayableCount += 1;
      countsByCat.set("clearance", (countsByCat.get("clearance") || 0) + 1);
    } else {
      factoryDisplayableCount += 1;
      countsByCat.set(p.category, (countsByCat.get(p.category) || 0) + 1);
    }
  }

  const categoryBreakdown: Array<{ key: string; zh: string; count: number }> = [];
  for (const c of categories) {
    const count = countsByCat.get(c.key) || 0;
    if (count > 0) categoryBreakdown.push({ key: c.key, zh: c.zh, count });
  }
  if (clearanceDisplayableCount > 0) {
    categoryBreakdown.push({ key: CLEARANCE_CATEGORY.key, zh: CLEARANCE_CATEGORY.zh, count: clearanceDisplayableCount });
  }

  let currencyPlan: any = null;
  let currencyError = "";
  if (settings) {
    try {
      currencyPlan = resolveCurrencyPlan(
        settings,
        currencies?.primary && currencies?.secondary ? currencies : DEFAULT_CURRENCY_SELECTION,
        displayable.length ? displayable : rawMatched,
      );
    } catch (e) {
      currencyError = e instanceof Error ? e.message : "汇率配置无效";
    }
  }

  return {
    rawMatched,
    displayable,
    missingImageCount,
    factoryDisplayableCount,
    clearanceDisplayableCount,
    categoryBreakdown,
    summary,
    currencyPlan,
    currencyError,
    error,
  };
}

export function computeRuleFacetCounts(products: any[], rule: any, registry: any) {
  const eligible = products.filter(isShowroomEligible);
  const categories = registry?.categories || [];
  const materials = registry?.materials || [];
  const nowMs = Date.now();

  let safeMin: number | null = null;
  let safeMax: number | null = null;
  const parseOptional = (v: any) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  safeMin = parseOptional(rule.priceMin);
  safeMax = parseOptional(rule.priceMax);
  if (safeMin !== null && safeMax !== null && safeMin > safeMax) {
    safeMin = null;
    safeMax = null;
  }

  const normalizedRule = {
    businessLine: rule.businessLine || "factory",
    categories: rule.categories ?? null,
    materials: rule.materials ?? null,
    genders: rule.genders ?? null,
    tags: Array.isArray(rule.tags) && rule.tags.length ? rule.tags : null,
    priceMin: safeMin,
    priceMax: safeMax,
    onlyBestSellers: rule.onlyBestSellers === true,
    recentDays: rule.recentDays ? Number(rule.recentDays) : null,
    inStockOnly: rule.inStockOnly === true,
  };

  let totalHits = 0;
  const categoryCounts: Record<string, number> = {};
  const materialCounts: Record<string, number> = {};
  const genderCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  for (const c of categories) categoryCounts[c.key] = 0;
  for (const m of materials) materialCounts[m.key] = 0;
  for (const g of FACTORY_GENDERS) genderCounts[g.key] = 0;

  const ruleWithoutCategory = { ...normalizedRule, categories: null };
  const ruleWithoutMaterial = { ...normalizedRule, materials: null };
  const ruleWithoutGender = { ...normalizedRule, genders: null };
  const ruleWithoutTags = { ...normalizedRule, tags: null };

  for (const p of eligible) {
    if (matchesV2Rule(p, normalizedRule, nowMs)) totalHits += 1;
    if (matchesV2Rule(p, ruleWithoutTags, nowMs)) {
      for (const t of productTags(p)) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
    }
    if (normalizedRule.businessLine !== "clearance" && !isClearanceProduct(p)) {
      if (matchesV2Rule(p, ruleWithoutCategory, nowMs) && p.category in categoryCounts) {
        categoryCounts[p.category] += 1;
      }
      if (matchesV2Rule(p, ruleWithoutMaterial, nowMs) && p.material in materialCounts) {
        materialCounts[p.material] += 1;
      }
      const g = factoryGender(p);
      if (matchesV2Rule(p, ruleWithoutGender, nowMs) && g in genderCounts) {
        genderCounts[g] += 1;
      }
    }
  }

  return { totalHits, categoryCounts, materialCounts, genderCounts, tagCounts };
}

export function formatProductPriceRange(p: any, plan: any) {
  const prices = (p.variants || [])
    .map((v: any) => Number(v.priceCny))
    .filter((n: number) => Number.isFinite(n) && n > 0);
  if (!prices.length) return { primary: "待定价", secondary: "" };
  const minCny = Math.min(...prices);
  const maxCny = Math.max(...prices);
  if (!plan) {
    return {
      primary: minCny === maxCny ? `¥${minCny.toFixed(2)}` : `¥${minCny.toFixed(2)}–${maxCny.toFixed(2)}`,
      secondary: "",
    };
  }
  const fmt = (c: any) => {
    const lo = formatCurrencyPrice(minCny, c);
    const hi = formatCurrencyPrice(maxCny, c);
    return lo === hi ? `${c.code} ${lo}` : `${c.code} ${lo}–${hi}`;
  };
  return {
    primary: fmt(plan.primary),
    secondary: fmt(plan.secondary),
  };
}

export function formatConvertedPricePreview(minVal: any, maxVal: any, plan: any) {
  if (!plan || plan.primary.code === "CNY") return "";
  const parse = (v: any) => {
    if (v === undefined || v === null || String(v).trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const lo = parse(minVal);
  const hi = parse(maxVal);
  if (lo === null && hi === null) return "";
  if (lo !== null && hi !== null && lo > hi) return "";
  const p = plan.primary;
  if (lo !== null && hi !== null) {
    return `≈ ${p.code} ${formatCurrencyPrice(lo, p)} – ${formatCurrencyPrice(hi, p)}`;
  }
  if (lo !== null) return `≈ ≥ ${p.code} ${formatCurrencyPrice(lo, p)}`;
  return `≈ ≤ ${p.code} ${formatCurrencyPrice(hi!, p)}`;
}

export function sortOptionLabel(sortBy?: string) {
  switch (sortBy) {
    case "best_seller_first":
      return "主推爆款优先";
    case "newest":
      return "最新上架优先";
    case "price_asc":
      return "价格从低到高";
    case "price_desc":
      return "价格从高到低";
    default:
      return "";
  }
}

export function productMinPriceCny(p: any) {
  const m = minimumPrice(p);
  return Number.isFinite(m) ? m : null;
}
