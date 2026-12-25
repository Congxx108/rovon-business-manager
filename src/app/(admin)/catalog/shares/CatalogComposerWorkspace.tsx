"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { hasContents } from "@/lib/catalog/factoryAppearance";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import {
  CATALOG_RECENT_DAYS_OPTIONS,
  CATALOG_SORT_OPTIONS,
  CLEARANCE_CATEGORY,
  FACTORY_GENDERS,
  catalogIssuesForItems,
  catalogPlanForItems,
  collectCatalogTags,
  defaultV2Filters,
  emptyV2Rule,
  factoryGender,
  isClearanceProduct,
  isShowroomEligible,
  productTags,
  resolveCategoryPriceBands,
} from "@/lib/catalog/factoryCatalog";
import {
  DEFAULT_CURRENCY_SELECTION,
  currencyRateAvailable,
  currencyRuleLabel,
} from "@/lib/catalog/factoryCurrencies";
import { factoryProductLabel } from "@/lib/catalog/factorySku";
import { appendWhatsAppParam } from "@/lib/catalog/whatsappChannels";
import { catalogApi, downloadPdfFile, jsonBody, streamFactoryPdfs } from "../catalog-client-helpers";
import { CatalogFilterBar } from "../CatalogFilterBar";
import { CatalogVisualPicker } from "../CatalogVisualPicker";
import {
  defaultPickerFilters,
  matchesPickerSearch,
  runPickerFilter,
  type PickerFilterState,
  type PickerViewMode,
} from "../catalog-picker-utils";
import {
  buildCustomerMessage,
  buildShareUrl,
  computeRuleFacetCounts,
  formatBandRangeText,
  formatConvertedPricePreview,
  formatProductPriceRange,
  getCategoryBandRange,
  randomPassword,
  resolveCatalogScopePreview,
  toV2Draft,
} from "./catalog-share-utils";

const PAGE_SIZE = 24;

export type OutputMode = "public" | "customer" | "pdf";

export type ComposerInitialConfig = {
  mode: OutputMode;
  editingPresetId?: string | null;
  editingIsPublished?: boolean;
  sourcePresetId?: string | null;
  name?: string;
  publicTitle?: string;
  description?: string;
  source?: "filters" | "selected";
  filters?: any;
  productIds?: string[];
  currencies?: { primary: string; secondary: string };
  exportMode?: "separate" | "combined";
  templateCategory?: string;
};

export function WhatsAppChannelBar({
  channels,
  value,
  onChange,
  label = "复制链接归属 WA",
}: {
  channels: any[];
  value: string;
  onChange: (code: string) => void;
  label?: string;
}) {
  if (!Array.isArray(channels) || channels.length <= 1) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
      <span className="font-medium text-slate-600">{label}：</span>
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange("")}
        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
          !value
            ? "border-[#0F274A] bg-[#0F274A] text-white"
            : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
        }`}
      >
        默认主号（不带尾标）
      </button>
      {channels.map((ch) => {
        const active = value === ch.code;
        return (
          <button
            key={ch.code}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(ch.code)}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              active
                ? "border-[#0F274A] bg-[#0F274A] text-white"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
            }`}
            title={`${ch.number}${ch.isDefault ? "（默认主号）" : ""}`}
          >
            <span className="font-mono">{ch.code}</span>
            {ch.label ? ` · ${ch.label}` : ch.isDefault ? " · 主号" : ""}
          </button>
        );
      })}
    </div>
  );
}

function toggleChipList(current: string[] | null, key: string): string[] | null {
  if (current === null) return [key];
  if (current.includes(key)) {
    const next = current.filter((k) => k !== key);
    return next.length === 0 ? null : next;
  }
  return [...current, key];
}

function hasNumericPrice(minVal: any, maxVal: any) {
  return String(minVal ?? "").trim() !== "" || String(maxVal ?? "").trim() !== "";
}

function configuredBandsForCategory(catKey: string, priceBands: any) {
  const rows = resolveCategoryPriceBands(catKey, priceBands);
  if (rows.length === 1 && rows[0]?.label === "全部价格" && rows[0]?.min === 0 && rows[0]?.max === null) {
    return [];
  }
  return rows;
}

function RuleCard({
  rule,
  index,
  totalRules,
  products,
  registry,
  priceBands,
  availableTags,
  hasUnspecifiedGender,
  currencyPlan,
  disabled,
  onChange,
  onRemove,
}: {
  rule: any;
  index: number;
  totalRules: number;
  products: any[];
  registry: any;
  priceBands: any;
  availableTags: Array<{ tag: string; count: number }>;
  hasUnspecifiedGender: boolean;
  currencyPlan: any;
  disabled: boolean;
  onChange: (nextRule: any) => void;
  onRemove: () => void;
}) {
  const categories = useMemo(() => registry?.categories || [], [registry]);
  const materials = useMemo(() => registry?.materials || [], [registry]);
  const line = rule.businessLine || "factory";
  const isClearance = line === "clearance";

  const hasCatOverrides = Boolean(
    rule.categoryPrices && typeof rule.categoryPrices === "object" && Object.keys(rule.categoryPrices).length > 0,
  );
  const [expandAllCatPrices, setExpandAllCatPrices] = useState(
    () => rule.categories === null && (hasCatOverrides || hasNumericPrice(rule.priceMin, rule.priceMax)),
  );

  const facets = useMemo(
    () => computeRuleFacetCounts(products, rule, registry, priceBands),
    [products, rule, registry, priceBands],
  );

  const visibleGenders = useMemo(
    () =>
      FACTORY_GENDERS.filter(
        (g) => g.key !== "unspecified" || hasUnspecifiedGender || rule.genders?.includes("unspecified"),
      ),
    [hasUnspecifiedGender, rule.genders],
  );

  const visibleTags = useMemo(() => {
    const list = availableTags.map((t) => t.tag);
    for (const selected of rule.tags || []) {
      if (!list.includes(selected)) list.push(selected);
    }
    return list;
  }, [availableTags, rule.tags]);

  const selectedCategoryObjects = useMemo(() => {
    if (isClearance) return [];
    if (rule.categories === null) return categories;
    return categories.filter((c: any) => Array.isArray(rule.categories) && rule.categories.includes(c.key));
  }, [isClearance, rule.categories, categories]);

  const isSingleCategory = !isClearance && Array.isArray(rule.categories) && rule.categories.length === 1;
  const isMultiCategory = !isClearance && Array.isArray(rule.categories) && rule.categories.length >= 2;
  const isAllCategories = !isClearance && rule.categories === null;
  const showPerCategoryMatrix =
    isMultiCategory || (isAllCategories && (expandAllCatPrices || hasCatOverrides));

  // Collect union of configured band labels across the targeted categories (excluding unconfigured fallback).
  const availableBandLabels = useMemo(() => {
    if (isClearance) return [];
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const c of selectedCategoryObjects) {
      for (const b of configuredBandsForCategory(c.key, priceBands)) {
        if (!seen.has(b.label)) {
          seen.add(b.label);
          labels.push(b.label);
        }
      }
    }
    for (const selected of rule.priceBands || []) {
      if (!seen.has(selected)) {
        seen.add(selected);
        labels.push(selected);
      }
    }
    return labels;
  }, [isClearance, selectedCategoryObjects, priceBands, rule.priceBands]);

  const effectiveRowForCategory = (catKey: string) => {
    const override =
      rule.categoryPrices && Object.hasOwn(rule.categoryPrices, catKey)
        ? rule.categoryPrices[catKey]
        : null;
    if (override) {
      return {
        bands: Array.isArray(override.bands) && override.bands.length ? override.bands : null,
        priceMin: override.priceMin ?? "",
        priceMax: override.priceMax ?? "",
        isOverride: true,
      };
    }
    if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) {
      return { bands: rule.priceBands, priceMin: "", priceMax: "", isOverride: false };
    }
    if (hasNumericPrice(rule.priceMin, rule.priceMax)) {
      return { bands: null, priceMin: rule.priceMin ?? "", priceMax: rule.priceMax ?? "", isOverride: false };
    }
    return { bands: null, priceMin: "", priceMax: "", isOverride: false };
  };

  const patch = (updates: Record<string, any>) => onChange({ ...rule, ...updates });

  const switchLine = (nextLine: "factory" | "clearance") => {
    if (nextLine === line) return;
    onChange({
      ...emptyV2Rule(nextLine),
      tags: rule.tags ?? null,
      priceMin: rule.priceMin ?? "",
      priceMax: rule.priceMax ?? "",
      onlyBestSellers: rule.onlyBestSellers === true,
      recentDays: rule.recentDays ?? null,
    });
  };

  const handleToggleCategory = (catKey: string) => {
    const prevCats: string[] | null = rule.categories ?? null;
    const nextCats = toggleChipList(prevCats, catKey);
    if (nextCats === null) {
      patch({ categories: null });
      return;
    }
    if (nextCats.length === 1) {
      const onlyKey = nextCats[0];
      const eff = effectiveRowForCategory(onlyKey);
      patch({
        categories: nextCats,
        priceBands: eff.bands,
        priceMin: eff.priceMin,
        priceMax: eff.priceMax,
        categoryPrices: null,
      });
      return;
    }
    // >= 2 categories
    if (Array.isArray(prevCats) && prevCats.length === 1) {
      const prevKey = prevCats[0];
      if (hasNumericPrice(rule.priceMin, rule.priceMax)) {
        patch({
          categories: nextCats,
          priceBands: null,
          priceMin: "",
          priceMax: "",
          categoryPrices: {
            [prevKey]: { bands: null, priceMin: rule.priceMin ?? "", priceMax: rule.priceMax ?? "" },
          },
        });
        return;
      }
      // If rule.priceBands is active (e.g. 高价 / 中+高), keep it at rule level so all chosen categories share it!
      patch({ categories: nextCats, categoryPrices: null });
      return;
    }
    // Prune categoryPrices to only selected categories
    const nextCatPrices = rule.categoryPrices
      ? Object.fromEntries(Object.entries(rule.categoryPrices).filter(([k]) => nextCats.includes(k)))
      : null;
    patch({
      categories: nextCats,
      categoryPrices: nextCatPrices && Object.keys(nextCatPrices).length ? nextCatPrices : null,
    });
  };

  const handleClearAllPrices = () => {
    patch({ priceBands: null, categoryPrices: null, priceMin: "", priceMax: "" });
  };

  const handleToggleGlobalBand = (label: string) => {
    const nextBands = hasCatOverrides
      ? [label]
      : toggleChipList(Array.isArray(rule.priceBands) ? rule.priceBands : null, label);
    patch({ priceBands: nextBands, categoryPrices: null, priceMin: "", priceMax: "" });
  };

  const handleRuleNumericChange = (field: "priceMin" | "priceMax", value: string) => {
    const nextMin = field === "priceMin" ? value : (rule.priceMin ?? "");
    const nextMax = field === "priceMax" ? value : (rule.priceMax ?? "");
    if (hasNumericPrice(nextMin, nextMax)) {
      patch({ [field]: value, priceBands: null, categoryPrices: null });
    } else {
      patch({ [field]: value });
    }
  };

  const updateCategoryRow = (
    catKey: string,
    updater: (current: { bands: string[] | null; priceMin: string; priceMax: string }) => {
      bands: string[] | null;
      priceMin: string;
      priceMax: string;
    },
  ) => {
    if (isMultiCategory) {
      const selectedKeys: string[] = rule.categories || [];
      const nextMap: Record<string, { bands: string[] | null; priceMin: string; priceMax: string }> = {};
      for (const k of selectedKeys) {
        const eff = effectiveRowForCategory(k);
        nextMap[k] = {
          bands: eff.bands ? [...eff.bands] : null,
          priceMin: String(eff.priceMin ?? ""),
          priceMax: String(eff.priceMax ?? ""),
        };
      }
      nextMap[catKey] = updater(nextMap[catKey] || { bands: null, priceMin: "", priceMax: "" });

      // Remove empty entries
      const cleaned: Record<string, { bands: string[] | null; priceMin: string; priceMax: string }> = {};
      for (const [k, row] of Object.entries(nextMap)) {
        const hasNum = hasNumericPrice(row.priceMin, row.priceMax);
        const bands = hasNum ? null : row.bands && row.bands.length ? row.bands : null;
        if (hasNum || bands) {
          cleaned[k] = { bands, priceMin: hasNum ? row.priceMin : "", priceMax: hasNum ? row.priceMax : "" };
        }
      }

      // Smart collapse: if every selected category shares the exact same non-empty band list and no custom numbers,
      // lift back to rule.priceBands so the top bar lights up in sync!
      const allSameBands =
        selectedKeys.length >= 2 &&
        selectedKeys.every((k) => cleaned[k]?.bands && !hasNumericPrice(cleaned[k]?.priceMin, cleaned[k]?.priceMax)) &&
        selectedKeys.every(
          (k) =>
            cleaned[k].bands!.length === cleaned[selectedKeys[0]].bands!.length &&
            cleaned[k].bands!.every((b, i) => b === cleaned[selectedKeys[0]].bands![i]),
        );

      if (allSameBands) {
        patch({
          priceBands: cleaned[selectedKeys[0]].bands,
          priceMin: "",
          priceMax: "",
          categoryPrices: null,
        });
        return;
      }

      patch({
        priceBands: null,
        priceMin: "",
        priceMax: "",
        categoryPrices: Object.keys(cleaned).length ? cleaned : null,
      });
      return;
    }

    // isAllCategories expanded: store per-category override while preserving global rule.priceBands when possible
    const eff = effectiveRowForCategory(catKey);
    const updated = updater({
      bands: eff.bands ? [...eff.bands] : null,
      priceMin: String(eff.priceMin ?? ""),
      priceMax: String(eff.priceMax ?? ""),
    });
    const nextMap: Record<string, any> = { ...(rule.categoryPrices || {}) };
    const hasNum = hasNumericPrice(updated.priceMin, updated.priceMax);
    const bands = hasNum ? null : updated.bands && updated.bands.length ? updated.bands : null;
    if (hasNum || bands) {
      nextMap[catKey] = { bands, priceMin: hasNum ? updated.priceMin : "", priceMax: hasNum ? updated.priceMax : "" };
      patch({ categoryPrices: nextMap });
    } else if (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) {
      // User explicitly cleared this category while a global band was active -> materialize remaining categories so this one truly becomes unlimited.
      for (const c of categories) {
        if (c.key === catKey) continue;
        if (!Object.hasOwn(nextMap, c.key)) {
          nextMap[c.key] = { bands: [...rule.priceBands], priceMin: "", priceMax: "" };
        }
      }
      delete nextMap[catKey];
      patch({
        priceBands: null,
        categoryPrices: Object.keys(nextMap).length ? nextMap : null,
      });
    } else {
      delete nextMap[catKey];
      patch({ categoryPrices: Object.keys(nextMap).length ? nextMap : null });
    }
  };

  const hasAnyPriceFilter = Boolean(
    (Array.isArray(rule.priceBands) && rule.priceBands.length > 0) ||
      hasCatOverrides ||
      hasNumericPrice(rule.priceMin, rule.priceMax),
  );

  // Single-category placeholder & converted USD hint
  const singleCatKey = isSingleCategory ? rule.categories[0] : "";
  const singleBandRange =
    isSingleCategory && !hasNumericPrice(rule.priceMin, rule.priceMax)
      ? getCategoryBandRange(singleCatKey, rule.priceBands, priceBands)
      : null;
  const singleConvertedHint = hasNumericPrice(rule.priceMin, rule.priceMax)
    ? formatConvertedPricePreview(rule.priceMin, rule.priceMax, currencyPlan)
    : singleBandRange
      ? formatConvertedPricePreview(
          singleBandRange.min > 0 ? singleBandRange.min : "",
          singleBandRange.max ?? "",
          currencyPlan,
        )
      : "";

  // Summary line when global priceBands are active under 「全部品类」 (collapsed)
  const globalBandTransparency = useMemo(() => {
    if (!isAllCategories || !Array.isArray(rule.priceBands) || !rule.priceBands.length) return null;
    const configuredParts: string[] = [];
    const missingCats: string[] = [];
    for (const c of categories) {
      const range = getCategoryBandRange(c.key, rule.priceBands, priceBands);
      if (range) {
        configuredParts.push(`${c.zh} ${formatBandRangeText(range)}`);
      } else {
        missingCats.push(c.zh);
      }
    }
    return { configuredParts, missingCats };
  }, [isAllCategories, rule.priceBands, categories, priceBands]);

  const clearanceConvertedHint = isClearance
    ? formatConvertedPricePreview(rule.priceMin, rule.priceMax, currencyPlan)
    : "";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {totalRules > 1 && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
              规则 {index + 1}
            </span>
          )}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              disabled={disabled}
              onClick={() => switchLine("factory")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                !isClearance ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              常规工厂款
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => switchLine("clearance")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                isClearance ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              尾货专区
            </button>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            命中 <strong className="text-slate-900">{facets.totalHits}</strong> 款
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(emptyV2Rule(line))}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <RotateCcw className="size-3" />
            重置
          </button>
          {totalRules > 1 && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRemove}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="size-3" />
              删除
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {!isClearance && (
          <>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">品类</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ categories: null })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    rule.categories === null
                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  全部
                </button>
                {categories.map((c: any) => {
                  const active = Array.isArray(rule.categories) && rule.categories.includes(c.key);
                  const count = facets.categoryCounts[c.key] ?? 0;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleToggleCategory(c.key)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span>{c.zh}</span>
                      <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">材质</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ materials: null })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    rule.materials === null
                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  全部
                </button>
                {materials.map((m: any) => {
                  const active = Array.isArray(rule.materials) && rule.materials.includes(m.key);
                  const count = facets.materialCounts[m.key] ?? 0;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => patch({ materials: toggleChipList(rule.materials ?? null, m.key) })}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span>{m.key === "pu" ? "PU" : m.zh}</span>
                      <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">款式适用</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ genders: null })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    rule.genders === null
                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  全部
                </button>
                {visibleGenders.map((g) => {
                  const active = Array.isArray(rule.genders) && rule.genders.includes(g.key);
                  const count = facets.genderCounts[g.key] ?? 0;
                  return (
                    <button
                      key={g.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => patch({ genders: toggleChipList(rule.genders ?? null, g.key) })}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span>{g.zh}</span>
                      <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {visibleTags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-600">商业标签</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => patch({ tags: null })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  !rule.tags || rule.tags.length === 0
                    ? "border-[#0f274a] bg-[#0f274a] text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                }`}
              >
                全部
              </button>
              {visibleTags.map((tag) => {
                const active = Array.isArray(rule.tags) && rule.tags.includes(tag);
                const count = facets.tagCounts[tag] ?? 0;
                return (
                  <button
                    key={tag}
                    type="button"
                    disabled={disabled}
                    onClick={() => patch({ tags: toggleChipList(rule.tags ?? null, tag) })}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-indigo-700 bg-indigo-700 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40"
                    }`}
                  >
                    <span>{tag}</span>
                    <span className={`tabular-nums text-[11px] ${active ? "text-indigo-200" : "text-slate-400"}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 价位与精确价格筛选 */}
        {isClearance ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600">价格 (CNY)</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={disabled}
                placeholder="最低"
                value={rule.priceMin ?? ""}
                onChange={(e) => handleRuleNumericChange("priceMin", e.target.value)}
                className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none focus:border-[#0f274a]"
              />
              <span className="text-xs text-slate-400">—</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={disabled}
                placeholder="最高"
                value={rule.priceMax ?? ""}
                onChange={(e) => handleRuleNumericChange("priceMax", e.target.value)}
                className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none focus:border-[#0f274a]"
              />
              {clearanceConvertedHint && (
                <span className="text-[11px] text-slate-500 tabular-nums">{clearanceConvertedHint}</span>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-slate-600">价位</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleClearAllPrices}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    !hasAnyPriceFilter
                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  全部
                </button>
                {availableBandLabels.map((label) => {
                  const active =
                    !hasCatOverrides &&
                    !hasNumericPrice(rule.priceMin, rule.priceMax) &&
                    Array.isArray(rule.priceBands) &&
                    rule.priceBands.includes(label);
                  const count = facets.priceBandCounts[label] ?? 0;
                  const singleRange = isSingleCategory
                    ? getCategoryBandRange(singleCatKey, [label], priceBands)
                    : null;
                  return (
                    <button
                      key={label}
                      type="button"
                      disabled={disabled}
                      title={singleRange ? `${label}（${formatBandRangeText(singleRange)}）` : `${label}（按各品类动销价格段动态联动）`}
                      onClick={() => handleToggleGlobalBand(label)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span>{label}</span>
                      <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}

                {/* 单品类时直接常驻精确输入框，随时自己输入 */}
                {isSingleCategory && (
                  <div className="ml-1 flex flex-wrap items-center gap-1.5 border-l border-slate-200 pl-2.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={disabled}
                      placeholder={
                        singleBandRange
                          ? singleBandRange.min > 0
                            ? String(singleBandRange.min)
                            : "0"
                          : "最低"
                      }
                      value={rule.priceMin ?? ""}
                      onChange={(e) => handleRuleNumericChange("priceMin", e.target.value)}
                      className="h-7 w-[72px] rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
                    />
                    <span className="text-xs text-slate-400">—</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={disabled}
                      placeholder={
                        singleBandRange
                          ? singleBandRange.max === null
                            ? "不限"
                            : String(singleBandRange.max)
                          : "最高"
                      }
                      value={rule.priceMax ?? ""}
                      onChange={(e) => handleRuleNumericChange("priceMax", e.target.value)}
                      className="h-7 w-[72px] rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
                    />
                    <span className="text-[11px] text-slate-400">CNY</span>
                    {singleConvertedHint && (
                      <span className="text-[11px] text-slate-500 tabular-nums">{singleConvertedHint}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isAllCategories && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setExpandAllCatPrices((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-[#0f274a]"
                  >
                    <span>{showPerCategoryMatrix ? "收起分品类设价" : "按品类自定义价格"}</span>
                    {showPerCategoryMatrix ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>
                )}
                {isSingleCategory && availableBandLabels.length === 0 && (
                  <a
                    href="/catalog/analytics"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-[#0f274a] hover:underline"
                  >
                    配置档位线
                    <ExternalLink className="size-3" />
                  </a>
                )}
                {hasAnyPriceFilter && (isMultiCategory || showPerCategoryMatrix) && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={handleClearAllPrices}
                    className="text-[11px] text-slate-500 hover:text-rose-600 hover:underline"
                  >
                    清空价格
                  </button>
                )}
              </div>
            </div>

            {/* 全部品类收起状态下选中档位时，透明展示各品类实际价格门槛 */}
            {isAllCategories && !showPerCategoryMatrix && globalBandTransparency && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                {globalBandTransparency.configuredParts.length > 0 && (
                  <span className="tabular-nums">{globalBandTransparency.configuredParts.join(" · ")}</span>
                )}
                {globalBandTransparency.missingCats.length > 0 && (
                  <span className="text-amber-700">
                    {globalBandTransparency.missingCats.join("、")}未划分此档位
                  </span>
                )}
                <a
                  href="/catalog/analytics"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-[#0f274a] hover:underline"
                >
                  调整档位线
                  <ExternalLink className="size-3" />
                </a>
              </div>
            )}

            {/* 多品类自动展开，或全部品类手动展开：各品类独立自由组合（档位多选 + 随时手输区间） */}
            {showPerCategoryMatrix && selectedCategoryObjects.length > 0 && (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/90 bg-slate-50/50">
                {selectedCategoryObjects.map((cat: any) => {
                  const catBands = configuredBandsForCategory(cat.key, priceBands);
                  const eff = effectiveRowForCategory(cat.key);
                  const hasCustomNum = hasNumericPrice(eff.priceMin, eff.priceMax);
                  const activeBandRange = !hasCustomNum
                    ? getCategoryBandRange(cat.key, eff.bands, priceBands)
                    : null;
                  const rowConverted = hasCustomNum
                    ? formatConvertedPricePreview(eff.priceMin, eff.priceMax, currencyPlan)
                    : activeBandRange
                      ? formatConvertedPricePreview(
                          activeBandRange.min > 0 ? activeBandRange.min : "",
                          activeBandRange.max ?? "",
                          currencyPlan,
                        )
                      : "";
                  const rowHits = facets.categoryHits[cat.key] ?? 0;
                  const rowHasAny = hasCustomNum || Boolean(eff.bands && eff.bands.length);

                  return (
                    <div
                      key={cat.key}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-[84px] text-xs font-medium text-slate-800">{cat.zh}</span>

                        {catBands.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {catBands.map((b: any) => {
                              const active = !hasCustomNum && Boolean(eff.bands?.includes(b.label));
                              const bCount = facets.categoryBandCounts[cat.key]?.[b.label] ?? 0;
                              return (
                                <button
                                  key={b.label}
                                  type="button"
                                  disabled={disabled}
                                  title={`${cat.zh} · ${b.label}（${formatBandRangeText(b)}）`}
                                  onClick={() =>
                                    updateCategoryRow(cat.key, (cur) => {
                                      const base = hasNumericPrice(cur.priceMin, cur.priceMax) ? null : cur.bands;
                                      return {
                                        bands: toggleChipList(base, b.label),
                                        priceMin: "",
                                        priceMax: "",
                                      };
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                                    active
                                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                                  }`}
                                >
                                  <span>{b.label}</span>
                                  <span className={`tabular-nums text-[10px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                                    {bCount}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <a
                            href="/catalog/analytics"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-500 hover:border-[#0f274a] hover:text-[#0f274a]"
                          >
                            未分档 · 去配置
                            <ExternalLink className="size-2.5" />
                          </a>
                        )}

                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={disabled}
                            aria-label={`${cat.zh}最低价`}
                            placeholder={
                              activeBandRange
                                ? activeBandRange.min > 0
                                  ? String(activeBandRange.min)
                                  : "0"
                                : "最低"
                            }
                            value={eff.priceMin}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateCategoryRow(cat.key, (cur) => ({
                                bands: hasNumericPrice(val, cur.priceMax) ? null : cur.bands,
                                priceMin: val,
                                priceMax: cur.priceMax,
                              }));
                            }}
                            className="h-7 w-16 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
                          />
                          <span className="text-[11px] text-slate-400">—</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={disabled}
                            aria-label={`${cat.zh}最高价`}
                            placeholder={
                              activeBandRange
                                ? activeBandRange.max === null
                                  ? "不限"
                                  : String(activeBandRange.max)
                                : "最高"
                            }
                            value={eff.priceMax}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateCategoryRow(cat.key, (cur) => ({
                                bands: hasNumericPrice(cur.priceMin, val) ? null : cur.bands,
                                priceMin: cur.priceMin,
                                priceMax: val,
                              }));
                            }}
                            className="h-7 w-16 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
                          />
                          <span className="text-[11px] text-slate-400">¥</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                        {rowConverted && <span className="hidden sm:inline">{rowConverted}</span>}
                        <span className="font-medium text-slate-700">{rowHits} 款</span>
                        {rowHasAny && (
                          <button
                            type="button"
                            disabled={disabled}
                            title={`清空${cat.zh}价格限制`}
                            onClick={() =>
                              updateCategoryRow(cat.key, () => ({ bands: null, priceMin: "", priceMax: "" }))
                            }
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                          >
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
            <input
              type="checkbox"
              disabled={disabled}
              checked={rule.onlyBestSellers === true}
              onChange={(e) => patch({ onlyBestSellers: e.target.checked })}
              className="size-3.5"
            />
            <span>仅主推款</span>
          </label>

          {isClearance && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <input
                type="checkbox"
                disabled={disabled}
                checked={rule.inStockOnly === true}
                onChange={(e) => patch({ inStockOnly: e.target.checked })}
                className="size-3.5"
              />
              <span>仅看有库存</span>
            </label>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span>上新</span>
            <select
              disabled={disabled}
              value={rule.recentDays ?? ""}
              onChange={(e) => patch({ recentDays: e.target.value ? Number(e.target.value) : null })}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 outline-none focus:border-[#0f274a]"
            >
              <option value="">不限</option>
              {CATALOG_RECENT_DAYS_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  近 {d} 天
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

export function CatalogComposerWorkspace({
  initialConfig,
  customer,
  presets,
  products,
  settings,
  registry,
  orderConfig,
  catalogSource,
  publicOrigin,
  whatsappChannels,
  copyWaCode,
  onCopyWaCode,
  onBack,
  onOpenProductLibraryPick,
  onSavedPublic,
  onCreatedShare,
  onNotice,
  onError,
}: {
  initialConfig: ComposerInitialConfig;
  customer: {
    id: string;
    name: string;
    contact: string | null;
    waChannel?: string | null;
    country?: string | null;
  } | null;
  presets: any[];
  products: any[];
  settings: any;
  registry: any;
  orderConfig: any;
  catalogSource: any;
  publicOrigin: string;
  whatsappChannels: any[];
  copyWaCode: string;
  onCopyWaCode: (code: string) => void;
  onBack: () => void;
  onOpenProductLibraryPick: () => void;
  onSavedPublic: (savedName: string, published: boolean, isEdit: boolean) => Promise<void>;
  onCreatedShare: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const categories = useMemo(() => registry?.categories || [], [registry]);
  const materials = useMemo(() => registry?.materials || [], [registry]);
  const defaultTemplateKey = categories.some((c: any) => c.key === "travel")
    ? "travel"
    : categories[0]?.key || "travel";

  // Output mode (3-way unified switcher — zero modal changes!)
  const [outputMode, setOutputMode] = useState<OutputMode>(initialConfig.mode);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(initialConfig.editingPresetId || null);
  const [editingIsPublished, setEditingIsPublished] = useState<boolean>(Boolean(initialConfig.editingIsPublished));
  const [loadedPresetId, setLoadedPresetId] = useState<string>(initialConfig.sourcePresetId || "");

  // Shared Scope & Currency State (preserved seamlessly across all 3 output modes!)
  const [source, setSource] = useState<"filters" | "selected">(initialConfig.source || "filters");
  const [filtersV2, setFiltersV2] = useState<any>(() =>
    toV2Draft(initialConfig.source || "filters", initialConfig.filters || defaultV2Filters("factory"), registry),
  );
  const [manualIds, setManualIds] = useState<string[]>(initialConfig.productIds || []);
  const [currencies, setCurrencies] = useState<{ primary: string; secondary: string }>(
    () => initialConfig.currencies || DEFAULT_CURRENCY_SELECTION,
  );

  // Mode 1: Public Long-Term Catalog Fields
  const [catalogName, setCatalogName] = useState(initialConfig.name || "");
  const [publicTitle, setPublicTitle] = useState(initialConfig.publicTitle || "ROVON Wholesale Catalog");
  const [catalogDesc, setCatalogDesc] = useState(initialConfig.description || "");

  // Mode 2: Customer Exclusive Link Fields
  const [customerLabel, setCustomerLabel] = useState(customer?.name || "");
  const [customerTitle, setCustomerTitle] = useState(
    initialConfig.publicTitle || "ROVON Wholesale Bag Catalog",
  );
  const [customerContact, setCustomerContact] = useState(customer?.contact || "");
  const [expiresInDays, setExpiresInDays] = useState("15");
  const [password, setPassword] = useState("");
  const [maxViews, setMaxViews] = useState("");
  const [showSecondaryCurrency, setShowSecondaryCurrency] = useState(true);
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [customerWatermarkText, setCustomerWatermarkText] = useState("");
  const [allowPdfDownload, setAllowPdfDownload] = useState(false);
  const [keepDynamic, setKeepDynamic] = useState(false);
  const [lockQuote, setLockQuote] = useState(false);
  const [customerNote, setCustomerNote] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [createdShare, setCreatedShare] = useState<{ share: any; plainPassword: string } | null>(null);
  const [copiedType, setCopiedType] = useState("");

  // Mode 3: PDF Export Fields
  const [pdfExportMode, setPdfExportMode] = useState<"separate" | "combined">(
    initialConfig.exportMode || (initialConfig.source === "selected" ? "combined" : "separate"),
  );
  const [pdfTemplateCategory, setPdfTemplateCategory] = useState<string>(
    initialConfig.templateCategory && categories.some((c: any) => c.key === initialConfig.templateCategory)
      ? initialConfig.templateCategory
      : defaultTemplateKey,
  );
  const [pdfWatermark, setPdfWatermark] = useState("");
  const [pdfAllowOmissions, setPdfAllowOmissions] = useState(false);
  const [pdfProgress, setPdfProgress] = useState("");
  const [pdfFiles, setPdfFiles] = useState<any[] | null>(null);
  const pdfUrlsRef = useRef<string[]>([]);

  // Right Pane & Manual Picker State
  const [rightView, setRightView] = useState<"products" | "share-result" | "pdf-result">("products");
  const [previewSearch, setPreviewSearch] = useState("");
  const [previewPage, setPreviewPage] = useState(1);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerCategory, setPickerCategory] = useState("");
  const [pickerMaterial, setPickerMaterial] = useState("");
  const [excludedOpen, setExcludedOpen] = useState(false);

  const manualPickerBaseline = useMemo(
    () => ({ businessLine: "factory" as const, status: "all" as const }),
    [],
  );
  const [manualPickerFilters, setManualPickerFilters] = useState<PickerFilterState>(() =>
    defaultPickerFilters({ businessLine: "factory", status: "all" }),
  );
  const [manualViewMode, setManualViewMode] = useState<PickerViewMode>("grid");

  // Action Status
  const [working, setWorking] = useState(false);
  const [localError, setLocalError] = useState("");

  function clearPdfPreview() {
    for (const url of pdfUrlsRef.current) URL.revokeObjectURL(url);
    pdfUrlsRef.current = [];
    setPdfFiles(null);
  }

  useEffect(() => {
    return () => {
      for (const url of pdfUrlsRef.current) URL.revokeObjectURL(url);
    };
  }, []);

  const catLabel = useMemo(
    () =>
      new Map<string, string>([
        ...categories.map((c: any) => [c.key, c.zh] as [string, string]),
        [CLEARANCE_CATEGORY.key, CLEARANCE_CATEGORY.zh],
      ]),
    [categories],
  );
  const matLabel = useMemo(
    () => new Map<string, string>(materials.map((m: any) => [m.key, m.key === "pu" ? "PU" : m.zh])),
    [materials],
  );

  const hasUnspecifiedGender = useMemo(
    () => products.some((p) => !isClearanceProduct(p) && isShowroomEligible(p) && factoryGender(p) === "unspecified"),
    [products],
  );
  const availableTags = useMemo(() => collectCatalogTags(products.filter(isShowroomEligible)), [products]);

  const activeFilters = useMemo(() => {
    if (source === "selected") {
      return { version: 2, rules: [], includeIds: [], excludeIds: [], sortBy: filtersV2.sortBy || "catalog_order" };
    }
    return filtersV2;
  }, [source, filtersV2]);

  const preview = useMemo(
    () =>
      resolveCatalogScopePreview({
        products,
        source,
        filters: activeFilters,
        productIds: manualIds,
        currencies,
        settings,
        registry,
        catalogSource,
      }),
    [products, source, activeFilters, manualIds, currencies, settings, registry, catalogSource],
  );

  // PDF derived stats (only computed cleanly from matched factory items)
  const factoryPdfItems = useMemo(
    () => preview.rawMatched.filter((p) => !isClearanceProduct(p)),
    [preview.rawMatched],
  );
  const clearanceSkippedForPdf = preview.rawMatched.length - factoryPdfItems.length;

  const factoryGroups = useMemo(
    () =>
      categories
        .map((category: any) => ({
          category,
          items: factoryPdfItems.filter((p: any) => p.category === category.key),
        }))
        .filter((g: any) => g.items.length > 0),
    [categories, factoryPdfItems],
  );

  const pdfPlans = useMemo(
    () =>
      factoryGroups.map(({ category, items }: any) => ({
        category,
        chapters: catalogPlanForItems(items, hasContents(settings || {}, category.key) ? 4 : 3, catalogSource),
      })),
    [factoryGroups, settings, catalogSource],
  );

  const totalEstimatedPdfPages = useMemo(
    () =>
      pdfPlans.reduce(
        (sum: number, g: any) => sum + 3 + g.chapters.reduce((s: number, c: any) => s + c.pages.length, 0),
        0,
      ),
    [pdfPlans],
  );

  const pdfIssues = useMemo(() => {
    const out: { errors: any[]; warnings: any[] } = { errors: [], warnings: [] };
    if (outputMode === "pdf" && settings?.colors) {
      for (const { category, items } of factoryGroups) {
        const check = catalogIssuesForItems(items, settings, currencies);
        out.errors.push(...check.errors.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
        out.warnings.push(...check.warnings.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
      }
    }
    return out;
  }, [outputMode, factoryGroups, settings, currencies]);

  // Right pane product filtering & pagination
  const filteredPreviewItems = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    if (!q) return preview.displayable;
    return preview.displayable.filter((p) => {
      const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
      const tags = productTags(p).join(" ");
      return `${label || ""} ${p.sku || ""} ${p.title || ""} ${tags}`.toLowerCase().includes(q);
    });
  }, [preview.displayable, previewSearch, registry]);

  const totalPages = Math.max(1, Math.ceil(filteredPreviewItems.length / PAGE_SIZE));
  const safePage = Math.min(previewPage, totalPages);
  const pageItems = useMemo(
    () => filteredPreviewItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredPreviewItems, safePage],
  );

  const allEligibleProducts = useMemo(() => products.filter(isShowroomEligible), [products]);
  const currentIdSet = useMemo(() => new Set(preview.displayable.map((p) => p.id)), [preview.displayable]);
  const manualIdSet = useMemo(() => new Set(manualIds), [manualIds]);

  const manualPickerResult = useMemo(
    () =>
      runPickerFilter(allEligibleProducts, manualPickerFilters, {
        registry,
        priceBands: catalogSource?.priceBands ?? null,
        selectedSet: manualIdSet,
        catalogSource,
        ignoreStatus: true,
      }),
    [allEligibleProducts, manualPickerFilters, registry, catalogSource, manualIdSet],
  );

  const pickerCandidates = useMemo(() => {
    if (!pickerOpen) return [];
    return allEligibleProducts
      .filter((p) => {
        if (pickerCategory === "clearance") {
          if (!isClearanceProduct(p)) return false;
        } else if (pickerCategory) {
          if (isClearanceProduct(p) || p.category !== pickerCategory) return false;
        }
        if (pickerMaterial && (isClearanceProduct(p) || p.material !== pickerMaterial)) return false;
        return matchesPickerSearch(p, pickerSearch, registry);
      })
      .slice(0, 40);
  }, [pickerOpen, pickerSearch, pickerCategory, pickerMaterial, allEligibleProducts, registry]);

  const excludedProducts = useMemo(() => {
    const ids = new Set(filtersV2.excludeIds || []);
    if (!ids.size) return [];
    return products.filter((p) => ids.has(p.id));
  }, [products, filtersV2.excludeIds]);

  const enabledCurrencies = (settings?.currencies || []).filter(
    (c: any) => c.enabled || c.code === currencies.primary || c.code === currencies.secondary,
  );

  // Handlers
  function applyPresetSeed(presetId: string) {
    setLoadedPresetId(presetId);
    setLocalError("");
    clearPdfPreview();
    if (!presetId) return;
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    const nextSource = preset.source === "selected" ? "selected" : "filters";
    setSource(nextSource);
    setFiltersV2(toV2Draft(nextSource, preset.filters, registry));
    setManualIds(Array.isArray(preset.productIds) ? preset.productIds : []);
    if (preset.currencies?.primary && preset.currencies?.secondary) {
      setCurrencies(preset.currencies);
    }
    setPdfExportMode(preset.exportMode === "combined" || nextSource === "selected" ? "combined" : "separate");
    if (preset.templateCategory && categories.some((c: any) => c.key === preset.templateCategory)) {
      setPdfTemplateCategory(preset.templateCategory);
    }
    const suggestedTitle =
      preset.publication?.title ||
      (/^[\x20-\x7E]+$/.test(preset.name || "") ? preset.name : "");
    if (suggestedTitle) {
      setCustomerTitle(suggestedTitle);
      if (!editingPresetId) setPublicTitle(suggestedTitle);
    }
    setPreviewPage(1);
  }

  const updateRules = (nextRules: any[]) => {
    setFiltersV2((prev: any) => ({ ...prev, rules: nextRules }));
    setPreviewPage(1);
    setLocalError("");
    clearPdfPreview();
  };

  const handleExcludeOrRemove = (productId: string) => {
    clearPdfPreview();
    if (source === "selected") {
      setManualIds((prev) => prev.filter((id) => id !== productId));
      return;
    }
    setFiltersV2((prev: any) => {
      if ((prev.includeIds || []).includes(productId)) {
        return { ...prev, includeIds: prev.includeIds.filter((id: string) => id !== productId) };
      }
      return { ...prev, excludeIds: [...new Set([...(prev.excludeIds || []), productId])] };
    });
  };

  const handleToggleManualOne = (productId: string, nextChecked: boolean) => {
    clearPdfPreview();
    setManualIds((prev) =>
      nextChecked ? [...new Set([...prev, productId])] : prev.filter((id) => id !== productId),
    );
  };

  const handleSelectManualBatch = (ids: string[]) => {
    if (!ids.length) return;
    clearPdfPreview();
    setManualIds((prev) => [...new Set([...prev, ...ids])]);
  };

  const handleDeselectManualBatch = (ids: string[]) => {
    if (!ids.length) return;
    const drop = new Set(ids);
    clearPdfPreview();
    setManualIds((prev) => prev.filter((id) => !drop.has(id)));
  };

  const handleAddSingleProduct = (productId: string) => {
    clearPdfPreview();
    if (source === "selected") {
      setManualIds((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
      return;
    }
    setFiltersV2((prev: any) => ({
      ...prev,
      excludeIds: (prev.excludeIds || []).filter((id: string) => id !== productId),
      includeIds: [...new Set([...(prev.includeIds || []), productId])],
    }));
  };

  async function copyText(text: string, type: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(""), 2000);
    } catch {
      onError("无法访问剪贴板，请手动选中复制。");
    }
  }

  // Output Action 1: Save / Publish Public Long-Term Catalog
  async function handleSavePublic(publishAfterSave: boolean) {
    if (working) return;
    setLocalError("");
    if (!catalogName.trim()) {
      setLocalError("请输入画册名称。");
      return;
    }
    if (preview.error || preview.currencyError) {
      setLocalError(preview.error || preview.currencyError);
      return;
    }
    if (publishAfterSave && preview.displayable.length === 0) {
      setLocalError("当前选品没有可展示的商品，无法发布线上链接。");
      return;
    }
    if (source === "selected" && manualIds.length === 0) {
      setLocalError("手工自选清单至少需要包含 1 款产品。");
      return;
    }

    setWorking(true);
    onError("");
    try {
      const payload = {
        name: catalogName.trim(),
        description: catalogDesc.trim(),
        source,
        filters: activeFilters,
        productIds: source === "selected" ? manualIds : [],
        currencies,
        exportMode: pdfExportMode,
        templateCategory: pdfTemplateCategory,
      };
      const isEdit = Boolean(editingPresetId);
      const savedRes = editingPresetId
        ? await catalogApi(`/api/catalog/factory/presets/${editingPresetId}`, jsonBody("PATCH", payload))
        : await catalogApi("/api/catalog/factory/presets", jsonBody("POST", payload));
      const savedPreset = savedRes.preset;

      if (publishAfterSave) {
        const finalTitle =
          publicTitle.trim() ||
          (/^[\x20-\x7E]+$/.test(savedPreset.name) ? savedPreset.name : "ROVON Wholesale Catalog");
        await catalogApi(
          `/api/catalog/factory/presets/${savedPreset.id}/publication`,
          jsonBody("POST", { title: finalTitle, updatedAt: savedPreset.updatedAt }),
        );
      }
      setEditingPresetId(savedPreset.id);
      if (publishAfterSave) setEditingIsPublished(true);
      await onSavedPublic(savedPreset.name, publishAfterSave, isEdit);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setWorking(false);
    }
  }

  // Output Action 2: Generate Customer Exclusive Share Link
  async function handleCreateCustomerShare(event?: React.FormEvent) {
    event?.preventDefault();
    if (working) return;
    setLocalError("");
    if (!customerLabel.trim()) {
      setLocalError("请输入客户标识（用于水印与溯源）。");
      return;
    }
    if (preview.error || preview.currencyError) {
      setLocalError(preview.error || preview.currencyError);
      return;
    }
    if (!preview.displayable.length) {
      setLocalError("当前选品范围没有可展示的商品。");
      return;
    }

    setWorking(true);
    onError("");
    try {
      const { share } = await catalogApi(
        "/api/catalog/factory/shares",
        jsonBody("POST", {
          source,
          filters: activeFilters,
          productIds: source === "selected" ? manualIds : [],
          currencies,
          presetId: loadedPresetId || editingPresetId || null,
          customerLabel: customerLabel.trim(),
          title: customerTitle.trim() || "ROVON Wholesale Bag Catalog",
          customerContact: customerContact.trim(),
          customerId: customer?.id,
          expiresInDays: expiresInDays === "0" ? 0 : Number(expiresInDays),
          password: password.trim() || undefined,
          maxViews: maxViews === "" ? 0 : Number(maxViews),
          showSecondaryCurrency,
          watermarkEnabled,
          watermarkText: customerWatermarkText,
          allowPdfDownload,
          keepDynamic: source === "filters" && keepDynamic,
          lockQuote: !keepDynamic && expiresInDays !== "0" && lockQuote,
          note: customerNote,
        }),
      );
      setCreatedShare({ share, plainPassword: password.trim() });
      setRightView("share-result");
      await onCreatedShare();
      onNotice(`已为「${share.customerLabel}」生成客户专属链接（#${share.shortCode}）。`);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "生成客户专属链接失败");
    } finally {
      setWorking(false);
    }
  }

  // Output Action 3: Generate / Download PDF
  const canCombinePdf = factoryGroups.length > 1 || source === "selected";
  const effectivePdfMode = canCombinePdf && pdfExportMode === "combined" ? "combined" : "separate";
  const catalogLabel = (key: string) =>
    key === "combined" ? "多品类合并手册" : categories.find((c: any) => c.key === key)?.zh || key;

  async function handleGeneratePdf(autoDownload: boolean) {
    if (working) return;
    setLocalError("");
    if (!factoryGroups.length) {
      setLocalError("当前选品中没有常规工厂款（尾货暂不支持 PDF 模板）。");
      return;
    }
    if (pdfIssues.errors.length > 0 || (pdfIssues.warnings.length > 0 && !pdfAllowOmissions)) {
      setLocalError("请先处理出册资料检查项，或勾选确认省略不完整的尺寸／颜色。");
      return;
    }

    setWorking(true);
    try {
      const isSelected = source === "selected";
      const body: Record<string, any> = {
        source: isSelected ? "selected" : "filters",
        ...(isSelected ? { productIds: factoryPdfItems.map((p) => p.id) } : { filters: activeFilters }),
        allowOmissions: pdfAllowOmissions,
        exportMode: effectivePdfMode,
        orderUpdatedAt: orderConfig?.updatedAt ?? null,
        currencies,
        ...(pdfWatermark.trim() ? { watermarkText: pdfWatermark.trim() } : {}),
        ...(effectivePdfMode === "combined"
          ? {
              templateCategory: categories.some((c: any) => c.key === pdfTemplateCategory)
                ? pdfTemplateCategory
                : factoryGroups[0].category.key,
            }
          : {}),
      };
      const files = await streamFactoryPdfs({
        body,
        catalogLabel,
        source: isSelected ? "selected" : "filters",
        onProgress: setPdfProgress,
      });
      clearPdfPreview();
      pdfUrlsRef.current = files.map((f) => f.url);
      setPdfFiles(files);
      setRightView("pdf-result");
      if (autoDownload) {
        for (const pdf of files) downloadPdfFile(pdf);
        onNotice(`已生成并下载 ${files.length} 份 PDF 手册。`);
      } else {
        onNotice(`已生成 ${files.length} 份 PDF 预览。`);
      }
    } catch (e) {
      clearPdfPreview();
      setLocalError(e instanceof Error ? e.message : "PDF 生成失败");
    } finally {
      setWorking(false);
      setPdfProgress("");
    }
  }

  const advancedSummary = [
    watermarkEnabled ? "全屏水印开" : "无水印",
    allowPdfDownload ? "允许下PDF" : "仅在线浏览",
    showSecondaryCurrency ? `${currencies.primary}+${currencies.secondary}` : currencies.primary,
    password.trim() ? "已设密码" : "免密",
    lockQuote && !keepDynamic && expiresInDays !== "0" ? "锁价" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4">
      {/* Top Unified Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={working}
            onClick={onBack}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
          >
            <ArrowLeft className="size-3.5" />
            返回列表
          </button>
          <div className="h-4 w-px bg-slate-200" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="m-0 text-sm font-semibold text-slate-950">画册制作台</h1>
              {editingPresetId && outputMode === "public" && (
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800">
                  正在编辑：{catalogName || "未命名画册"}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Unified 3-Way Output Mode Switcher */}
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
          role="tablist"
          aria-label="选择输出方式"
        >
          {(
            [
              ["public", "长期公开画册", Globe],
              ["customer", "客户专属链接", Link2],
              ["pdf", "导出实体 PDF", FileText],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = outputMode === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={working}
                onClick={() => {
                  setOutputMode(key);
                  setLocalError("");
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                  active
                    ? "bg-[#0f274a] text-white shadow-xs"
                    : "text-slate-600 hover:bg-white hover:text-slate-950"
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Full-Width 2-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.18fr)_minmax(360px,0.82fr)]">
        {/* LEFT COLUMN: Output Config + Shared Scope & Currency + Sticky Action Footer */}
        <div className="space-y-4">
          {/* Card 1: Current Output Mode Config */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            {outputMode === "public" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-semibold text-slate-950">长期公开画册信息</h2>
                  {editingPresetId && editingIsPublished && (
                    <span className="text-[11px] text-slate-500">保存后直接同步原线上链接，网址与浏览数不变</span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">画册名称（内部识别，必填）</span>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={working}
                      placeholder="例如：常规产品手册 / 非洲PU跑量"
                      value={catalogName}
                      onChange={(e) => setCatalogName(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">客户展厅英文标题</span>
                    <input
                      type="text"
                      maxLength={120}
                      disabled={working}
                      placeholder="ROVON Wholesale Catalog"
                      value={publicTitle}
                      onChange={(e) => setPublicTitle(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">内部备注（选填）</span>
                  <input
                    type="text"
                    maxLength={300}
                    disabled={working}
                    placeholder="例如：适合非洲/中东批发新客首推"
                    value={catalogDesc}
                    onChange={(e) => setCatalogDesc(e.target.value)}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-800 outline-none focus:border-[#0f274a] focus:bg-white"
                  />
                </label>
              </div>
            )}

            {outputMode === "customer" && (
              <form onSubmit={handleCreateCustomerShare} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-semibold text-slate-950">客户专属防扩散配置</h2>
                  {customer && (
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800">
                      关联客户档案：{customer.name}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">客户标识（必填，用于水印与溯源）</span>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      disabled={working}
                      placeholder="例如：Lagos Ahmed / Al-Noor"
                      value={customerLabel}
                      onChange={(e) => setCustomerLabel(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">链接有效期</span>
                    <select
                      disabled={working}
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                    >
                      <option value="7">7 天</option>
                      <option value="15">15 天（推荐）</option>
                      <option value="30">30 天</option>
                      <option value="0">长期有效</option>
                    </select>
                  </label>
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-medium text-slate-700">客户页标题（买家可见）</span>
                    <input
                      type="text"
                      maxLength={120}
                      disabled={working}
                      value={customerTitle}
                      onChange={(e) => setCustomerTitle(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                  </label>
                </div>

                {/* Collapsible Advanced Settings */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/50">
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-slate-800">高级防扩散与报价设置</span>
                      <span className="ml-2 text-slate-500">{advancedSummary}</span>
                    </div>
                    {advancedOpen ? (
                      <ChevronUp className="size-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronDown className="size-4 shrink-0 text-slate-400" />
                    )}
                  </button>

                  {advancedOpen && (
                    <div className="space-y-3 border-t border-slate-200/80 bg-white p-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {source === "filters" && (
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-slate-600">款式范围</span>
                            <select
                              value={keepDynamic ? "dynamic" : "fixed"}
                              onChange={(e) => setKeepDynamic(e.target.value === "dynamic")}
                              className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                            >
                              <option value="fixed">固定当前款号（推荐）</option>
                              <option value="dynamic">随产品库与条件动态更新</option>
                            </select>
                          </label>
                        )}
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-600">客户联系方式（仅后台可见）</span>
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="WhatsApp / 微信"
                            value={customerContact}
                            onChange={(e) => setCustomerContact(e.target.value)}
                            className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-600">访问密码（防同行转发）</span>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              maxLength={64}
                              placeholder="留空免密；4–64位"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => setPassword(randomPassword(6))}
                              className="h-8 shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              随机
                            </button>
                          </div>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-600">最大查看次数</span>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            placeholder="留空或 0 表示不限"
                            value={maxViews}
                            onChange={(e) => setMaxViews(e.target.value)}
                            className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={showSecondaryCurrency}
                            onChange={(e) => setShowSecondaryCurrency(e.target.checked)}
                          />
                          <span>
                            同时显示副币种（{currencies.primary} + {currencies.secondary}）
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={lockQuote && !keepDynamic && expiresInDays !== "0"}
                            disabled={keepDynamic || expiresInDays === "0"}
                            onChange={(e) => setLockQuote(e.target.checked)}
                          />
                          <span>有效期内固定报价</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={watermarkEnabled}
                            onChange={(e) => setWatermarkEnabled(e.target.checked)}
                          />
                          <span>全屏客户防抄款水印</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={allowPdfDownload}
                            onChange={(e) => setAllowPdfDownload(e.target.checked)}
                          />
                          <span>允许客户下载带水印 PDF</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {watermarkEnabled && (
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-slate-600">自定义水印文字（选填）</span>
                            <input
                              type="text"
                              maxLength={80}
                              placeholder="留空自动生成：客户 · #溯源码 · 日期"
                              value={customerWatermarkText}
                              onChange={(e) => setCustomerWatermarkText(e.target.value)}
                              className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                            />
                          </label>
                        )}
                        <label className={`block space-y-1 ${watermarkEnabled ? "" : "sm:col-span-2"}`}>
                          <span className="text-xs font-medium text-slate-600">内部备注（客户不可见）</span>
                          <input
                            type="text"
                            maxLength={300}
                            placeholder="例如：广交会新客，重点看 PU 旅行包"
                            value={customerNote}
                            onChange={(e) => setCustomerNote(e.target.value)}
                            className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              </form>
            )}

            {outputMode === "pdf" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-semibold text-slate-950">实体 PDF 排版与水印</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    可出册常规款 <strong className="text-slate-900">{factoryPdfItems.length}</strong> 款 ·{" "}
                    {factoryGroups.length} 个品类 · 约 {totalEstimatedPdfPages} 页
                  </span>
                </div>

                {clearanceSkippedForPdf > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span>
                      当前选品含 {clearanceSkippedForPdf} 款尾货（尾货无 PDF 模板，导出时将自动跳过）。
                    </span>
                    {factoryPdfItems.length === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSource("filters");
                          setFiltersV2(defaultV2Filters("factory"));
                          setLoadedPresetId("");
                          clearPdfPreview();
                        }}
                        className="rounded-md bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                      >
                        切换为常规工厂款
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">出册方式</span>
                    <select
                      disabled={working || !canCombinePdf}
                      value={effectivePdfMode}
                      onChange={(e) => {
                        setPdfExportMode(e.target.value as "separate" | "combined");
                        clearPdfPreview();
                      }}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      <option value="separate">分品类独立 PDF</option>
                      {canCombinePdf && <option value="combined">多品类合并为一本 PDF</option>}
                    </select>
                  </label>

                  {effectivePdfMode === "combined" ? (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">合册封面／介绍／结尾模板</span>
                      <select
                        disabled={working}
                        value={pdfTemplateCategory}
                        onChange={(e) => {
                          setPdfTemplateCategory(e.target.value);
                          clearPdfPreview();
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      >
                        {categories.map((c: any) => (
                          <option key={c.key} value={c.key}>
                            {c.zh}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">PDF 客户专属水印（选填）</span>
                      <input
                        type="text"
                        maxLength={80}
                        disabled={working}
                        placeholder="留空导出原版，如：Lagos Ahmed · 2026-12-17"
                        value={pdfWatermark}
                        onChange={(e) => {
                          setPdfWatermark(e.target.value);
                          clearPdfPreview();
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                      />
                    </label>
                  )}

                  {effectivePdfMode === "combined" && (
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-medium text-slate-700">PDF 客户专属水印（选填）</span>
                      <input
                        type="text"
                        maxLength={80}
                        disabled={working}
                        placeholder="留空导出原版，如：Lagos Ahmed · 2026-12-17"
                        value={pdfWatermark}
                        onChange={(e) => {
                          setPdfWatermark(e.target.value);
                          clearPdfPreview();
                        }}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                      />
                    </label>
                  )}
                </div>

                {pdfPlans.length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                    <summary className="cursor-pointer font-medium text-slate-700">
                      查看品类与材质章节（约 {totalEstimatedPdfPages} 页）
                    </summary>
                    <div className="mt-2 space-y-2 border-t border-slate-200/80 pt-2">
                      {pdfPlans.map(({ category, chapters }: any) => (
                        <div key={category.key}>
                          <div className="font-semibold text-slate-900">{category.zh}</div>
                          <div className="mt-0.5 space-y-0.5">
                            {chapters.map((c: any, idx: number) => (
                              <div key={c.material.key} className="flex justify-between text-slate-600">
                                <span>
                                  {String(idx + 1).padStart(2, "0")} · {c.material.zh} ({c.material.en})
                                </span>
                                <span className="tabular-nums">
                                  {c.items.length} 款 · 约 {c.pages.length} 页
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {(pdfIssues.errors.length > 0 || pdfIssues.warnings.length > 0) && (
                  <div className="f-preflight m-0">
                    <h3 className="mb-1 text-xs font-semibold">出册资料检查</h3>
                    {pdfIssues.errors.map((x, i) => (
                      <p key={`e-${i}`} className="text-xs text-rose-700">
                        {x.sku}：{x.message}
                      </p>
                    ))}
                    {pdfIssues.warnings.map((x, i) => (
                      <p key={`w-${i}`} className="text-xs">
                        {x.sku}：{x.message}
                      </p>
                    ))}
                    {pdfIssues.warnings.length > 0 && (
                      <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-950">
                        <input
                          type="checkbox"
                          disabled={working}
                          checked={pdfAllowOmissions}
                          onChange={(e) => setPdfAllowOmissions(e.target.checked)}
                        />
                        <span>我确认省略未填写完整的尺寸／颜色词条（适用于本次导出）</span>
                      </label>
                    )}
                  </div>
                )}

                {working && pdfProgress && (
                  <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
                    <Loader2 className="size-4 animate-spin" />
                    <span>{pdfProgress}</span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Card 2: Shared Scope & Currency (Always inline — zero secondary modals!) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  disabled={working}
                  onClick={() => {
                    setSource("filters");
                    if (!filtersV2.rules?.length) {
                      setFiltersV2((prev: any) => ({ ...prev, rules: [emptyV2Rule("factory")] }));
                    }
                    setPreviewPage(1);
                    clearPdfPreview();
                  }}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    source === "filters" ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  按规则动态选品
                </button>
                <button
                  type="button"
                  disabled={working}
                  onClick={() => {
                    setSource("selected");
                    setPreviewPage(1);
                    clearPdfPreview();
                  }}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    source === "selected" ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  手工自选清单 ({manualIds.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {presets.length > 0 && !editingPresetId && (
                  <select
                    aria-label="快捷载入已有画册"
                    disabled={working}
                    value={loadedPresetId}
                    onChange={(e) => applyPresetSeed(e.target.value)}
                    className="h-8 max-w-[220px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#0f274a]"
                  >
                    <option value="">快捷载入已有画册…</option>
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        载入：{p.name}
                      </option>
                    ))}
                  </select>
                )}

                {source === "selected" && (
                  <button
                    type="button"
                    disabled={working}
                    onClick={onOpenProductLibraryPick}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="size-3.5" />
                    去产品库挑款
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3.5 space-y-3">
              {source === "filters" ? (
                <>
                  {(filtersV2.rules || [emptyV2Rule("factory")]).map((rule: any, idx: number) => (
                    <RuleCard
                      key={idx}
                      rule={rule}
                      index={idx}
                      totalRules={(filtersV2.rules || []).length}
                      products={products}
                      registry={registry}
                      priceBands={catalogSource?.priceBands ?? null}
                      availableTags={availableTags}
                      hasUnspecifiedGender={hasUnspecifiedGender}
                      currencyPlan={preview.currencyPlan}
                      disabled={working}
                      onChange={(nextRule) => {
                        const next = [...(filtersV2.rules || [])];
                        next[idx] = nextRule;
                        updateRules(next);
                      }}
                      onRemove={() => {
                        const next = (filtersV2.rules || []).filter((_: any, i: number) => i !== idx);
                        updateRules(next.length ? next : [emptyV2Rule("factory")]);
                      }}
                    />
                  ))}

                  <button
                    type="button"
                    disabled={working || (filtersV2.rules || []).length >= 20}
                    onClick={() => updateRules([...(filtersV2.rules || []), emptyV2Rule("factory")])}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-[#0f274a] hover:bg-white hover:text-[#0f274a]"
                  >
                    <Plus className="size-3.5" />
                    添加一组商品规则（求并集，可用于跨材质组合或常规+尾货合册）
                  </button>
                </>
              ) : (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <span className="text-xs font-semibold text-slate-900">跨品类可视挑款台</span>
                      <span className="ml-2 text-[11px] text-slate-500">
                        切换筛选与搜索会全程保留右侧已选清单
                      </span>
                    </div>
                    {manualIds.length > 0 && (
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => {
                          setManualIds([]);
                          clearPdfPreview();
                        }}
                        className="text-xs font-medium text-rose-600 hover:underline"
                      >
                        清空已选 ({manualIds.length})
                      </button>
                    )}
                  </div>

                  <CatalogFilterBar
                    value={manualPickerFilters}
                    onChange={setManualPickerFilters}
                    result={manualPickerResult}
                    registry={registry}
                    availableTags={availableTags}
                    baseline={manualPickerBaseline}
                    showBusinessLine
                    showHideSelected
                    showSelectedBadges
                    viewMode={manualViewMode}
                    onViewModeChange={setManualViewMode}
                    disabled={working}
                    compact
                  />

                  <CatalogVisualPicker
                    items={manualPickerResult.items}
                    selectedSet={manualIdSet}
                    registry={registry}
                    currencyPlan={preview.currencyPlan}
                    viewMode={manualViewMode}
                    disabled={working}
                    columns={3}
                    maxHeightClass="max-h-[540px]"
                    onToggleOne={handleToggleManualOne}
                    onSelectBatch={handleSelectManualBatch}
                    onDeselectBatch={handleDeselectManualBatch}
                  />
                </div>
              )}

              {/* Compact Currency & Sort Strip */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1.15fr)] sm:items-end">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">主货币</span>
                    <select
                      disabled={working}
                      value={currencies.primary}
                      onChange={(e) => {
                        setCurrencies((c) => ({ ...c, primary: e.target.value }));
                        clearPdfPreview();
                      }}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                    >
                      {enabledCurrencies.map((c: any) => (
                        <option
                          key={c.code}
                          value={c.code}
                          disabled={!currencyRateAvailable(c) || c.code === currencies.secondary}
                        >
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={working}
                    onClick={() => {
                      setCurrencies((c) => ({ primary: c.secondary, secondary: c.primary }));
                      clearPdfPreview();
                    }}
                    title="交换主副货币"
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowLeftRight className="size-3.5" />
                  </button>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">副货币</span>
                    <select
                      disabled={working}
                      value={currencies.secondary}
                      onChange={(e) => {
                        setCurrencies((c) => ({ ...c, secondary: e.target.value }));
                        clearPdfPreview();
                      }}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                    >
                      {enabledCurrencies.map((c: any) => (
                        <option
                          key={c.code}
                          value={c.code}
                          disabled={!currencyRateAvailable(c) || c.code === currencies.primary}
                        >
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">展厅默认排序</span>
                    <select
                      disabled={working}
                      value={filtersV2.sortBy || "catalog_order"}
                      onChange={(e) => setFiltersV2((prev: any) => ({ ...prev, sortBy: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                    >
                      {CATALOG_SORT_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.zh}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {preview.currencyError ? (
                  <p className="mt-2 text-xs text-rose-600">{preview.currencyError}</p>
                ) : preview.currencyPlan ? (
                  <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                    1 {preview.currencyPlan.primary.code} = {preview.currencyPlan.primary.rate} CNY（
                    {currencyRuleLabel(preview.currencyPlan.primary)}） · 1 {preview.currencyPlan.secondary.code} ={" "}
                    {preview.currencyPlan.secondary.rate} CNY（{currencyRuleLabel(preview.currencyPlan.secondary)}）
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {/* Sticky Bottom Action Bar */}
          <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-md backdrop-blur">
            <div className="min-w-0 flex-1 text-xs">
              {localError || preview.error || preview.currencyError ? (
                <span className="font-medium text-rose-600">
                  {localError || preview.error || preview.currencyError}
                </span>
              ) : (
                <span className="block truncate text-slate-600">
                  <strong className="text-slate-950 tabular-nums">{preview.displayable.length} 款</strong> ·{" "}
                  {preview.summary}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {outputMode === "public" &&
                (editingPresetId && editingIsPublished ? (
                  <button
                    type="button"
                    disabled={working || !!preview.error || !!preview.currencyError}
                    onClick={() => handleSavePublic(true)}
                    className="f-button primary f-button-sm"
                  >
                    {working ? "正在同步…" : "保存并更新线上链接"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={working || !!preview.error || !!preview.currencyError}
                      onClick={() => handleSavePublic(false)}
                      className="f-button f-button-sm"
                    >
                      {working ? "保存中…" : "存为草稿"}
                    </button>
                    <button
                      type="button"
                      disabled={working || !!preview.error || !!preview.currencyError || !preview.displayable.length}
                      onClick={() => handleSavePublic(true)}
                      className="f-button primary f-button-sm"
                    >
                      {working ? "正在发布…" : "保存并发布长期链接"}
                    </button>
                  </>
                ))}

              {outputMode === "customer" && (
                <button
                  type="button"
                  disabled={
                    working ||
                    !customerLabel.trim() ||
                    !preview.displayable.length ||
                    !!preview.error ||
                    !!preview.currencyError
                  }
                  onClick={() => handleCreateCustomerShare()}
                  className="f-button primary f-button-sm"
                >
                  <Link2 size={14} />
                  {working ? "正在生成…" : "立即生成客户专属链接"}
                </button>
              )}

              {outputMode === "pdf" && (
                <>
                  <button
                    type="button"
                    disabled={
                      working ||
                      !factoryGroups.length ||
                      pdfIssues.errors.length > 0 ||
                      (pdfIssues.warnings.length > 0 && !pdfAllowOmissions)
                    }
                    onClick={() => handleGeneratePdf(false)}
                    className="f-button f-button-sm"
                  >
                    <Eye size={14} />
                    生成预览
                  </button>
                  <button
                    type="button"
                    disabled={
                      working ||
                      !factoryGroups.length ||
                      pdfIssues.errors.length > 0 ||
                      (pdfIssues.warnings.length > 0 && !pdfAllowOmissions)
                    }
                    onClick={() => handleGeneratePdf(true)}
                    className="f-button primary f-button-sm"
                  >
                    <Download size={14} />
                    生成并直接下载
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Full-Height Sticky Live Preview & Generated Results */}
        <aside className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:sticky lg:top-4 lg:h-[calc(100dvh-108px)]">
          {/* Right Pane View Tabs (shown when generated result exists) */}
          {(createdShare || pdfFiles) && (
            <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
              <button
                type="button"
                onClick={() => setRightView("products")}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  rightView === "products" ? "bg-[#0f274a] text-white" : "text-slate-600 hover:bg-white"
                }`}
              >
                商品清单 ({preview.displayable.length})
              </button>
              {createdShare && (
                <button
                  type="button"
                  onClick={() => setRightView("share-result")}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    rightView === "share-result" ? "bg-emerald-700 text-white" : "text-emerald-800 hover:bg-emerald-50"
                  }`}
                >
                  已生成客户链接
                </button>
              )}
              {pdfFiles && (
                <button
                  type="button"
                  onClick={() => setRightView("pdf-result")}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    rightView === "pdf-result" ? "bg-blue-700 text-white" : "text-blue-800 hover:bg-blue-50"
                  }`}
                >
                  PDF 预览 ({pdfFiles.length})
                </button>
              )}
            </div>
          )}

          {/* RIGHT VIEW 1: Live Product List */}
          {rightView === "products" && (
            <>
              <div className="shrink-0 space-y-2.5 border-b border-slate-200 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
                      {preview.displayable.length}
                    </span>
                    <span className="text-xs font-medium text-slate-600">款可展示</span>
                  </div>
                  {preview.missingImageCount > 0 && (
                    <span className="text-[11px] text-amber-700 tabular-nums">
                      另有 {preview.missingImageCount} 款缺主图未展示
                    </span>
                  )}
                </div>

                {preview.categoryBreakdown.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {preview.categoryBreakdown.map((item) => (
                      <span
                        key={item.key}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums"
                      >
                        <span>{item.zh}</span>
                        <strong className="text-slate-950">{item.count}</strong>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative min-w-[140px] flex-1">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={previewSearch}
                      onChange={(e) => {
                        setPreviewSearch(e.target.value);
                        setPreviewPage(1);
                      }}
                      placeholder="按货号/名称/标签搜索预览…"
                      className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pr-2.5 pl-8 text-xs text-slate-900 outline-none focus:border-[#0f274a] focus:bg-white"
                    />
                  </div>
                  {source === "filters" && (
                    <button
                      type="button"
                      onClick={() => {
                        setPickerOpen((v) => !v);
                        setExcludedOpen(false);
                      }}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                        pickerOpen
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <Plus className="size-3.5" />
                      加选单款
                      {(filtersV2.includeIds?.length || 0) > 0 && (
                        <span className="tabular-nums">({filtersV2.includeIds.length})</span>
                      )}
                    </button>
                  )}
                  {source === "filters" && excludedProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setExcludedOpen((v) => !v);
                        setPickerOpen(false);
                      }}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                        excludedOpen
                          ? "border-amber-600 bg-amber-600 text-white"
                          : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                      }`}
                    >
                      已排除 {excludedProducts.length}
                    </button>
                  )}
                </div>

                {source === "filters" && pickerOpen && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-blue-950">额外加选单款（白名单）</span>
                      <button
                        type="button"
                        onClick={() => setPickerOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        收起
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <input
                        type="search"
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        placeholder="搜货号/标题/标签（支持逗号贴多货号）"
                        className="h-7 min-w-[140px] flex-1 rounded-lg border border-blue-200 bg-white px-2 text-xs outline-none focus:border-[#0f274a]"
                      />
                      <select
                        aria-label="加选按品类筛"
                        value={pickerCategory}
                        onChange={(e) => setPickerCategory(e.target.value)}
                        className="h-7 rounded-lg border border-blue-200 bg-white px-1.5 text-[11px] text-slate-700 outline-none focus:border-[#0f274a]"
                      >
                        <option value="">全品类</option>
                        {categories.map((c: any) => (
                          <option key={c.key} value={c.key}>
                            {c.zh}
                          </option>
                        ))}
                        <option value="clearance">尾货专区</option>
                      </select>
                      {pickerCategory !== "clearance" && (
                        <select
                          aria-label="加选按材质筛"
                          value={pickerMaterial}
                          onChange={(e) => setPickerMaterial(e.target.value)}
                          className="h-7 rounded-lg border border-blue-200 bg-white px-1.5 text-[11px] text-slate-700 outline-none focus:border-[#0f274a]"
                        >
                          <option value="">全材质</option>
                          {materials.map((m: any) => (
                            <option key={m.key} value={m.key}>
                              {m.key === "pu" ? "PU" : m.zh}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                      {pickerCandidates.slice(0, 24).map((p) => {
                        const alreadyIn = currentIdSet.has(p.id);
                        const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
                        const price = formatProductPriceRange(p, preview.currencyPlan);
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={factoryImageSrc(p.mainImage, 0, "thumb")}
                                alt={label}
                                loading="lazy"
                                className="size-7 shrink-0 rounded border border-slate-100 bg-white object-contain"
                              />
                              <div className="min-w-0 truncate">
                                <span className="font-mono font-semibold text-slate-900">{label}</span>
                                <span className="ml-1.5 text-[11px] text-slate-500">
                                  {catLabel.get(p.category) || ""}
                                  {!isClearanceProduct(p) && matLabel.get(p.material) ? ` · ${matLabel.get(p.material)}` : ""}
                                </span>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-[11px] text-slate-500 tabular-nums">{price.primary}</span>
                              {alreadyIn ? (
                                <span className="text-[11px] text-emerald-700">已在画册中</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleAddSingleProduct(p.id)}
                                  className="rounded-md bg-[#0f274a] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#173a6e]"
                                >
                                  + 加入
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {pickerCandidates.length === 0 && (
                        <div className="py-3 text-center text-[11px] text-slate-400">无匹配款式</div>
                      )}
                    </div>
                  </div>
                )}

                {source === "filters" && excludedOpen && excludedProducts.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-950">已手动排除的款号</span>
                      <button
                        type="button"
                        onClick={() => setFiltersV2((prev: any) => ({ ...prev, excludeIds: [] }))}
                        className="text-xs text-amber-800 hover:underline"
                      >
                        全部恢复
                      </button>
                    </div>
                    <div className="mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                      {excludedProducts.map((p) => {
                        const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setFiltersV2((prev: any) => ({
                                ...prev,
                                excludeIds: (prev.excludeIds || []).filter((id: string) => id !== p.id),
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-800 hover:bg-amber-100"
                            title="点击恢复到画册"
                          >
                            <span>{label}</span>
                            <RotateCcw className="size-3 text-amber-700" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {preview.error ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    {preview.error}
                  </div>
                ) : pageItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-center text-xs text-slate-400">
                    {preview.displayable.length === 0 ? "当前条件下暂无可展示商品" : "没有匹配搜索词的款号"}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {pageItems.map((p) => {
                      const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
                      const price = formatProductPriceRange(p, preview.currencyPlan);
                      const isManuallyAdded = source === "filters" && (filtersV2.includeIds || []).includes(p.id);
                      return (
                        <div
                          key={p.id}
                          className="group flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 px-2.5 py-1.5 transition hover:border-slate-200 hover:bg-white"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={factoryImageSrc(p.mainImage, 0, "thumb")}
                            alt={label}
                            loading="lazy"
                            className="size-10 shrink-0 rounded-lg border border-slate-200/80 bg-white object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono text-xs font-semibold text-slate-900">{label}</span>
                              {p.isBestSeller && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  <Sparkles className="size-2.5" />
                                  主推
                                </span>
                              )}
                              {isManuallyAdded && (
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                                  加选
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {catLabel.get(p.category) || p.category}
                              {!isClearanceProduct(p) && matLabel.get(p.material) ? ` · ${matLabel.get(p.material)}` : ""}
                              {productTags(p).length > 0 ? ` · ${productTags(p).slice(0, 2).join(" / ")}` : ""}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-xs font-semibold text-slate-900">{price.primary}</div>
                            {price.secondary && <div className="text-[10px] text-slate-400">{price.secondary}</div>}
                          </div>
                          <button
                            type="button"
                            disabled={working}
                            onClick={() => handleExcludeOrRemove(p.id)}
                            aria-label={source === "selected" ? `移除 ${label}` : `从本画册排除 ${label}`}
                            title={source === "selected" ? "移出清单" : "从本画册排除此款"}
                            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {totalPages > 1 && (
                <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-4 py-2 text-xs text-slate-600">
                  <span className="tabular-nums">
                    第 {safePage} / {totalPages} 页（共 {filteredPreviewItems.length} 款）
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-7 items-center rounded-md border border-slate-200 px-2 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronLeft className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex h-7 items-center rounded-md border border-slate-200 px-2 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* RIGHT VIEW 2: Customer Share Result */}
          {rightView === "share-result" && createdShare && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                已为 <strong>{createdShare.share.customerLabel}</strong> 生成专属链接 · 溯源码{" "}
                <strong className="font-mono">#{createdShare.share.shortCode}</strong>
                {createdShare.plainPassword ? ` · 密码：${createdShare.plainPassword}` : " · 免密"}
              </div>

              <WhatsAppChannelBar
                channels={whatsappChannels}
                value={copyWaCode}
                onChange={onCopyWaCode}
                label={
                  customer?.waChannel && copyWaCode.toLowerCase() === customer.waChannel.toLowerCase()
                    ? `归属 WA 号码（已匹配客户主号 ${customer.waChannel}）`
                    : "归属 WA 号码"
                }
              />

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">专属链接（直接发给客户）</span>
                <input
                  type="text"
                  readOnly
                  value={buildShareUrl(createdShare.share.token, publicOrigin, copyWaCode)}
                  onFocus={(e) => e.target.select()}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">英文发客话术（可直接粘贴发 WhatsApp）</span>
                <textarea
                  readOnly
                  rows={7}
                  className="f-textarea"
                  value={buildCustomerMessage(createdShare.share, createdShare.plainPassword, publicOrigin, copyWaCode)}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="f-button primary f-button-sm"
                  onClick={() => copyText(buildShareUrl(createdShare.share.token, publicOrigin, copyWaCode), "url")}
                >
                  {copiedType === "url" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedType === "url" ? "已复制链接" : "复制链接"}
                </button>
                <button
                  type="button"
                  className="f-button f-button-sm"
                  onClick={() =>
                    copyText(
                      buildCustomerMessage(createdShare.share, createdShare.plainPassword, publicOrigin, copyWaCode),
                      "msg",
                    )
                  }
                >
                  {copiedType === "msg" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedType === "msg" ? "已复制话术" : "复制英文话术"}
                </button>
                <a
                  className="f-button f-button-sm"
                  href={appendWhatsAppParam(`/c/${createdShare.share.token}`, copyWaCode)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={14} />
                  预览客户视角
                </a>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setCreatedShare(null);
                    setCustomerLabel("");
                    setRightView("products");
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  继续用当前选品给下一位客户生成 →
                </button>
              </div>
            </div>
          )}

          {/* RIGHT VIEW 3: PDF Preview */}
          {rightView === "pdf-result" && pdfFiles && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {pdfFiles.length > 1 && (
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600">已生成 {pdfFiles.length} 份 PDF</span>
                  <button
                    type="button"
                    onClick={() => pdfFiles.forEach(downloadPdfFile)}
                    className="f-button primary f-button-sm"
                  >
                    <Download size={13} />
                    全部下载
                  </button>
                </div>
              )}
              {pdfFiles.map((pdf) => (
                <div key={pdf.category} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <a
                      href={pdf.url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-xs font-semibold text-blue-700 hover:underline"
                    >
                      {catalogLabel(pdf.category)} · {pdf.fileName}
                    </a>
                    <button
                      type="button"
                      onClick={() => downloadPdfFile(pdf)}
                      className="f-button f-button-sm shrink-0"
                    >
                      <Download size={13} />
                      下载
                    </button>
                  </div>
                  <iframe
                    title={`PDF 预览 · ${catalogLabel(pdf.category)}`}
                    src={pdf.url}
                    className="h-[540px] w-full rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
