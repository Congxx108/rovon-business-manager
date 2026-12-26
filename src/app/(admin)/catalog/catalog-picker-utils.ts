/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo } from "react";
import {
  isClearanceProduct,
  factoryGender,
  productPriceBandLabel,
  productTags,
  resolveCategoryPriceBands,
  sortCatalogProducts,
} from "@/lib/catalog/factoryCatalog";
import { matchesFactorySearch } from "@/lib/catalog/factorySku";

export type PickerBusinessLine = "factory" | "clearance" | "all";
export type PickerStatus = "listed" | "unlisted" | "all";
export type PickerSortBy = "catalog_order" | "best_seller_first" | "newest" | "price_asc" | "price_desc";
export type PickerViewMode = "grid" | "list";

export type PickerFilterState = {
  search: string;
  businessLine: PickerBusinessLine;
  status: PickerStatus;
  categories: string[] | null;
  materials: string[] | null;
  genders: string[] | null;
  tags: string[] | null;
  priceBands: string[] | null;
  priceMin: string;
  priceMax: string;
  onlyBestSellers: boolean;
  hideSelected: boolean;
  sortBy: PickerSortBy;
};

export function defaultPickerFilters(overrides: Partial<PickerFilterState> = {}): PickerFilterState {
  return {
    search: "",
    businessLine: "factory",
    status: "listed",
    categories: null,
    materials: null,
    genders: null,
    tags: null,
    priceBands: null,
    priceMin: "",
    priceMax: "",
    onlyBestSellers: false,
    hideSelected: false,
    sortBy: "catalog_order",
    ...overrides,
  };
}

export function toggleNullableChip(current: string[] | null, key: string): string[] | null {
  if (current === null) return [key];
  if (current.includes(key)) {
    const next = current.filter((item) => item !== key);
    return next.length ? next : null;
  }
  return [...current, key];
}

export function hasActivePickerFilters(
  state: PickerFilterState,
  baseline: Partial<PickerFilterState> = {},
): boolean {
  const base = defaultPickerFilters(baseline);
  return (
    state.search.trim() !== base.search ||
    state.businessLine !== base.businessLine ||
    state.status !== base.status ||
    (state.categories !== null && state.categories.length > 0) ||
    (state.materials !== null && state.materials.length > 0) ||
    (state.genders !== null && state.genders.length > 0) ||
    (state.tags !== null && state.tags.length > 0) ||
    (state.priceBands !== null && state.priceBands.length > 0) ||
    state.priceMin.trim() !== "" ||
    state.priceMax.trim() !== "" ||
    state.onlyBestSellers !== base.onlyBestSellers ||
    state.hideSelected !== base.hideSelected ||
    state.sortBy !== base.sortBy
  );
}

const SKU_LIKE_TOKEN = /^[A-Za-z]{0,6}-?\d{2,6}(?:-[12])?$/;

function matchesSingleTerm(p: any, term: string, registry: any): boolean {
  if (matchesFactorySearch(p, term, registry)) return true;
  const q = term.toLowerCase();
  if (productTags(p).some((t: string) => t.toLowerCase().includes(q))) return true;
  return false;
}

/**
 * Supports both normal single-phrase search and pasted multi-SKU lists:
 * e.g. "TR-1001, SC-3083, 4025" or "TR-1001 SC-3083 4025".
 */
export function matchesPickerSearch(p: any, rawQuery: string, registry: any): boolean {
  const trimmed = String(rawQuery || "").trim();
  if (!trimmed) return true;

  if (/[,，、;\n]/.test(trimmed)) {
    const tokens = trimmed
      .split(/[,，、;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) return true;
    return tokens.some((token) => matchesSingleTerm(p, token, registry));
  }

  const wsTokens = trimmed.split(/\s+/).filter(Boolean);
  if (wsTokens.length >= 2 && wsTokens.every((t) => SKU_LIKE_TOKEN.test(t))) {
    return wsTokens.some((token) => matchesSingleTerm(p, token, registry));
  }

  return matchesSingleTerm(p, trimmed, registry);
}

function parseOptionalPrice(raw: string): number | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function matchesNumericPrice(p: any, min: number | null, max: number | null): boolean {
  if (min === null && max === null) return true;
  return (p.variants || []).some((v: any) => {
    if (v.priceCny === null || v.priceCny === undefined || String(v.priceCny).trim() === "") return false;
    const price = Number(v.priceCny);
    return Number.isFinite(price) && price > 0 && (min === null || price >= min) && (max === null || price <= max);
  });
}

export function configuredPickerBandLabels(categoryKeys: string[], priceBands: any): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const key of categoryKeys) {
    const rows = resolveCategoryPriceBands(key, priceBands);
    if (rows.length === 1 && rows[0]?.label === "全部价格" && rows[0]?.min === 0 && rows[0]?.max === null) {
      continue;
    }
    for (const row of rows) {
      if (!seen.has(row.label)) {
        seen.add(row.label);
        labels.push(row.label);
      }
    }
  }
  return labels;
}

export type PickerFilterResult = {
  items: any[];
  categoryCounts: Record<string, number>;
  selectedByCategory: Record<string, number>;
  priceBandCounts: Record<string, number>;
  availableBandLabels: string[];
  lineCounts: { factory: number; clearance: number; all: number };
  statusCounts: { listed: number; unlisted: number; all: number };
  priceError: string;
};

export function usePickerFilter(
  products: any[],
  state: PickerFilterState,
  options: Parameters<typeof runPickerFilter>[2],
) {
  const { registry, priceBands, selectedSet, catalogSource, ignoreStatus } = options;
  // Selection only changes the filtered rows when “hide selected” is enabled.
  const excluded = state.hideSelected ? selectedSet : undefined;
  const result = useMemo(() => runPickerFilter(products, state, {
    registry, priceBands, selectedSet: excluded, catalogSource, ignoreStatus,
  }), [products, state, registry, priceBands, excluded, catalogSource, ignoreStatus]);
  return useMemo(() => {
    if (!selectedSet?.size || state.hideSelected) return result;
    return withPickerSelection(result, products, selectedSet);
  }, [result, selectedSet, state.hideSelected, products]);
}

export function withPickerSelection(base: PickerFilterResult, products: any[], ids: Set<string>) {
  const selectedByCategory = { ...base.selectedByCategory };
  for (const product of products) {
    if (ids.has(product.id)) countSelection(selectedByCategory, product);
  }
  return { ...base, selectedByCategory };
}

function countSelection(counts: Record<string, number>, product: any) {
  const key = isClearanceProduct(product) ? "clearance" : product.category;
  if (key in counts) counts[key] += 1;
}

export function runPickerFilter(
  products: any[],
  state: PickerFilterState,
  options: {
    registry: any;
    priceBands?: any;
    selectedSet?: Set<string>;
    catalogSource?: any;
    ignoreStatus?: boolean;
  },
): PickerFilterResult {
  const { registry, priceBands = null, selectedSet, catalogSource, ignoreStatus = false } = options;
  const categories = registry?.categories || [];

  let min = parseOptionalPrice(state.priceMin);
  let max = parseOptionalPrice(state.priceMax);
  let priceError = "";
  if (state.priceMin.trim() && min === null) priceError = "最低价格式无效";
  else if (state.priceMax.trim() && max === null) priceError = "最高价格式无效";
  else if (min !== null && max !== null && min > max) {
    priceError = "最低价不能大于最高价";
    min = null;
    max = null;
  }
  const hasNumPrice = min !== null || max !== null;
  const activeBands = !hasNumPrice && state.priceBands && state.priceBands.length ? state.priceBands : null;

  const targetCategoryKeys =
    state.businessLine === "clearance"
      ? []
      : state.categories && state.categories.length
        ? state.categories
        : categories.map((c: any) => c.key);

  const availableBandLabels = configuredPickerBandLabels(targetCategoryKeys, priceBands);
  for (const b of activeBands || []) {
    if (!availableBandLabels.includes(b)) availableBandLabels.push(b);
  }

  const categoryCounts: Record<string, number> = {};
  const selectedByCategory: Record<string, number> = {};
  const priceBandCounts: Record<string, number> = {};
  for (const c of categories) {
    categoryCounts[c.key] = 0;
    selectedByCategory[c.key] = 0;
  }
  selectedByCategory.clearance = 0;

  let listedCount = 0;
  let unlistedCount = 0;
  let factoryCount = 0;
  let clearanceCount = 0;

  // Count selected items per category & global status/line counters
  for (const p of products) {
    const isClear = isClearanceProduct(p);
    if (isClear) clearanceCount += 1;
    else factoryCount += 1;

    if (!p.deletionPending) {
      if (p.listed) listedCount += 1;
      else unlistedCount += 1;
    }

    if (selectedSet?.has(p.id)) countSelection(selectedByCategory, p);
  }

  const matchesBase = (p: any, skip: { category?: boolean; price?: boolean } = {}) => {
    const isClear = isClearanceProduct(p);
    if (state.businessLine === "factory" && isClear) return false;
    if (state.businessLine === "clearance" && !isClear) return false;

    if (!ignoreStatus) {
      if (state.status === "listed" && !p.listed) return false;
      if (state.status === "unlisted" && p.listed) return false;
    }

    if (state.onlyBestSellers && p.isBestSeller !== true) return false;
    if (state.hideSelected && selectedSet?.has(p.id)) return false;

    if (state.tags && state.tags.length > 0) {
      const pTags = productTags(p);
      if (!state.tags.some((t) => pTags.includes(t))) return false;
    }

    if (!matchesPickerSearch(p, state.search, registry)) return false;

    if (!isClear) {
      if (!skip.category && state.categories && state.categories.length > 0 && !state.categories.includes(p.category)) {
        return false;
      }
      if (state.materials && state.materials.length > 0 && !state.materials.includes(p.material)) {
        return false;
      }
      if (state.genders && state.genders.length > 0 && !state.genders.includes(factoryGender(p))) {
        return false;
      }
    } else if (!skip.category && state.businessLine === "all" && state.categories && state.categories.length > 0) {
      return false;
    }

    if (!skip.price) {
      if (hasNumPrice) {
        if (!matchesNumericPrice(p, min, max)) return false;
      } else if (activeBands && !isClear) {
        const label = productPriceBandLabel(p, priceBands);
        if (!label || !activeBands.includes(label)) return false;
      }
    }

    return true;
  };

  const matched: any[] = [];
  for (const p of products) {
    const isClear = isClearanceProduct(p);
    if (matchesBase(p)) matched.push(p);

    if (!isClear && state.businessLine !== "clearance") {
      if (matchesBase(p, { category: true }) && p.category in categoryCounts) {
        categoryCounts[p.category] += 1;
      }
      if (matchesBase(p, { price: true })) {
        const label = productPriceBandLabel(p, priceBands);
        if (label) priceBandCounts[label] = (priceBandCounts[label] || 0) + 1;
      }
    }
  }

  const items = sortCatalogProducts(matched, state.sortBy, catalogSource || registry);

  return {
    items,
    categoryCounts,
    selectedByCategory,
    priceBandCounts,
    availableBandLabels,
    lineCounts: { factory: factoryCount, clearance: clearanceCount, all: products.length },
    statusCounts: { listed: listedCount, unlisted: unlistedCount, all: products.length },
    priceError,
  };
}
