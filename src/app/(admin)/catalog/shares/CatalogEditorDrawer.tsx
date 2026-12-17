"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  CATALOG_RECENT_DAYS_OPTIONS,
  CATALOG_SORT_OPTIONS,
  CLEARANCE_CATEGORY,
  FACTORY_GENDERS,
  collectCatalogTags,
  emptyV2Rule,
  factoryGender,
  isClearanceProduct,
  isShowroomEligible,
  productTags,
} from "@/lib/catalog/factoryCatalog";
import { currencyRateAvailable, currencyRuleLabel } from "@/lib/catalog/factoryCurrencies";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { factoryProductLabel } from "@/lib/catalog/factorySku";
import {
  computeRuleFacetCounts,
  formatConvertedPricePreview,
  formatProductPriceRange,
  resolveCatalogScopePreview,
  toV2Draft,
} from "./catalog-share-utils";

const PAGE_SIZE = 24;

export type CatalogDraftPayload = {
  id?: string;
  name: string;
  publicTitle: string;
  description: string;
  source: "filters" | "selected";
  filters: any;
  productIds: string[];
  currencies: { primary: string; secondary: string };
  exportMode: "separate" | "combined";
  templateCategory: string;
};

function toggleChipList(current: string[] | null, key: string): string[] | null {
  if (current === null) return [key];
  if (current.includes(key)) {
    const next = current.filter((k) => k !== key);
    return next.length === 0 ? null : next;
  }
  return [...current, key];
}

function RuleCard({
  rule,
  index,
  totalRules,
  products,
  registry,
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
  availableTags: Array<{ tag: string; count: number }>;
  hasUnspecifiedGender: boolean;
  currencyPlan: any;
  disabled: boolean;
  onChange: (nextRule: any) => void;
  onRemove: () => void;
}) {
  const categories = registry?.categories || [];
  const materials = registry?.materials || [];
  const line = rule.businessLine || "factory";
  const isClearance = line === "clearance";

  const facets = useMemo(
    () => computeRuleFacetCounts(products, rule, registry),
    [products, rule, registry],
  );

  const visibleGenders = useMemo(
    () => FACTORY_GENDERS.filter((g) => g.key !== "unspecified" || hasUnspecifiedGender || rule.genders?.includes("unspecified")),
    [hasUnspecifiedGender, rule.genders],
  );

  const visibleTags = useMemo(() => {
    const list = availableTags.map((t) => t.tag);
    for (const selected of rule.tags || []) {
      if (!list.includes(selected)) list.push(selected);
    }
    return list;
  }, [availableTags, rule.tags]);

  const convertedHint = formatConvertedPricePreview(rule.priceMin, rule.priceMax, currencyPlan);

  const patch = (updates: Record<string, any>) => onChange({ ...rule, ...updates });

  const switchLine = (nextLine: "factory" | "clearance") => {
    if (nextLine === line) return;
    if (nextLine === "clearance") {
      onChange({
        ...emptyV2Rule("clearance"),
        tags: rule.tags ?? null,
        priceMin: rule.priceMin ?? "",
        priceMax: rule.priceMax ?? "",
        onlyBestSellers: rule.onlyBestSellers === true,
        recentDays: rule.recentDays ?? null,
      });
    } else {
      onChange({
        ...emptyV2Rule("factory"),
        tags: rule.tags ?? null,
        priceMin: rule.priceMin ?? "",
        priceMax: rule.priceMax ?? "",
        onlyBestSellers: rule.onlyBestSellers === true,
        recentDays: rule.recentDays ?? null,
      });
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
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
            title="重置本组条件"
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
              title="删除此规则组"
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
            {/* 品类多选 Chips */}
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
                      onClick={() => patch({ categories: toggleChipList(rule.categories ?? null, c.key) })}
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

            {/* 材质多选 Chips */}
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

            {/* 适用款式多选 Chips */}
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

        {/* 商业标签多选 Chips（库内存在标签或已选标签时显示） */}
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

        {/* 价格区间 + 优选开关 */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-600">价格 (CNY)</span>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              placeholder="最低"
              value={rule.priceMin ?? ""}
              onChange={(e) => patch({ priceMin: e.target.value })}
              className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none focus:border-[#0f274a]"
            />
            <span className="text-xs text-slate-400">—</span>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              placeholder="最高"
              value={rule.priceMax ?? ""}
              onChange={(e) => patch({ priceMax: e.target.value })}
              className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none focus:border-[#0f274a]"
            />
            {convertedHint && (
              <span className="text-[11px] text-slate-500 tabular-nums">{convertedHint}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
    </div>
  );
}

export function CatalogEditorDrawer({
  open,
  mode,
  initialDraft,
  isPublished = false,
  products,
  settings,
  registry,
  catalogSource,
  saving = false,
  onClose,
  onOpenProductLibraryPick,
  onSavePublic,
  onConfirmScope,
}: {
  open: boolean;
  mode: "public" | "scope-picker";
  initialDraft: CatalogDraftPayload;
  isPublished?: boolean;
  products: any[];
  settings: any;
  registry: any;
  catalogSource: any;
  saving?: boolean;
  onClose: () => void;
  onOpenProductLibraryPick?: () => void;
  onSavePublic?: (draft: CatalogDraftPayload, publishAfterSave: boolean) => Promise<void>;
  onConfirmScope?: (draft: CatalogDraftPayload) => void;
}) {
  const [name, setName] = useState(initialDraft.name);
  const [publicTitle, setPublicTitle] = useState(initialDraft.publicTitle);
  const [description, setDescription] = useState(initialDraft.description);
  const [source, setSource] = useState<"filters" | "selected">(initialDraft.source);
  const [filtersV2, setFiltersV2] = useState<any>(() =>
    toV2Draft(initialDraft.source, initialDraft.filters, registry),
  );
  const [manualIds, setManualIds] = useState<string[]>(initialDraft.productIds || []);
  const [currencies, setCurrencies] = useState(initialDraft.currencies);

  // Preview pane state
  const [previewSearch, setPreviewSearch] = useState("");
  const [previewPage, setPreviewPage] = useState(1);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [excludedOpen, setExcludedOpen] = useState(false);
  const [localError, setLocalError] = useState("");

  const categories = useMemo(() => registry?.categories || [], [registry]);
  const materials = useMemo(() => registry?.materials || [], [registry]);
  const catLabel = useMemo(
    () => new Map<string, string>([...categories.map((c: any) => [c.key, c.zh] as [string, string]), [CLEARANCE_CATEGORY.key, CLEARANCE_CATEGORY.zh]]),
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

  const pickerCandidates = useMemo(() => {
    if (!pickerOpen && source !== "selected") return [];
    const q = pickerSearch.trim().toLowerCase();
    const list = q
      ? allEligibleProducts.filter((p) => {
          const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
          const cat = catLabel.get(p.category) || "";
          return `${label || ""} ${p.sku || ""} ${p.title || ""} ${cat}`.toLowerCase().includes(q);
        })
      : allEligibleProducts;
    return list.slice(0, 40);
  }, [pickerOpen, source, pickerSearch, allEligibleProducts, registry, catLabel]);

  const excludedProducts = useMemo(() => {
    const ids = new Set(filtersV2.excludeIds || []);
    if (!ids.size) return [];
    return products.filter((p) => ids.has(p.id));
  }, [products, filtersV2.excludeIds]);

  if (!open) return null;

  const updateRules = (nextRules: any[]) => {
    setFiltersV2((prev: any) => ({ ...prev, rules: nextRules }));
    setPreviewPage(1);
    setLocalError("");
  };

  const handleExcludeOrRemove = (productId: string) => {
    if (source === "selected") {
      setManualIds((prev) => prev.filter((id) => id !== productId));
      return;
    }
    setFiltersV2((prev: any) => {
      const inInclude = (prev.includeIds || []).includes(productId);
      if (inInclude) {
        return { ...prev, includeIds: prev.includeIds.filter((id: string) => id !== productId) };
      }
      const nextExclude = [...new Set([...(prev.excludeIds || []), productId])];
      return { ...prev, excludeIds: nextExclude };
    });
  };

  const handleRestoreExcluded = (productId: string) => {
    setFiltersV2((prev: any) => ({
      ...prev,
      excludeIds: (prev.excludeIds || []).filter((id: string) => id !== productId),
    }));
  };

  const handleAddSingleProduct = (productId: string) => {
    if (source === "selected") {
      setManualIds((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
      return;
    }
    setFiltersV2((prev: any) => {
      const nextExclude = (prev.excludeIds || []).filter((id: string) => id !== productId);
      const nextInclude = [...new Set([...(prev.includeIds || []), productId])];
      return { ...prev, excludeIds: nextExclude, includeIds: nextInclude };
    });
  };

  const buildDraftPayload = (): CatalogDraftPayload => ({
    id: initialDraft.id,
    name: name.trim(),
    publicTitle: publicTitle.trim() || (/^[\x20-\x7E]+$/.test(name.trim()) ? name.trim() : "ROVON Wholesale Catalog"),
    description: description.trim(),
    source,
    filters: activeFilters,
    productIds: source === "selected" ? manualIds : [],
    currencies,
    exportMode: initialDraft.exportMode || "separate",
    templateCategory: initialDraft.templateCategory || categories[0]?.key || "travel",
  });

  const handleSubmitPublic = async (publishAfterSave: boolean) => {
    setLocalError("");
    if (!name.trim()) {
      setLocalError("请输入画册名称。");
      return;
    }
    if (preview.error || preview.currencyError) {
      setLocalError(preview.error || preview.currencyError);
      return;
    }
    if (publishAfterSave && preview.displayable.length === 0) {
      setLocalError("当前条件下没有可展示的商品，无法发布线上链接。");
      return;
    }
    if (source === "selected" && manualIds.length === 0) {
      setLocalError("手工自选模式至少需要选择 1 款产品。");
      return;
    }
    try {
      await onSavePublic?.(buildDraftPayload(), publishAfterSave);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "保存失败");
    }
  };

  const handleConfirm = () => {
    setLocalError("");
    if (preview.error || preview.currencyError) {
      setLocalError(preview.error || preview.currencyError);
      return;
    }
    if (preview.displayable.length === 0) {
      setLocalError("当前条件下没有可展示的商品。");
      return;
    }
    onConfirmScope?.(buildDraftPayload());
  };

  const enabledCurrencies = (settings?.currencies || []).filter(
    (c: any) => c.enabled || c.code === currencies.primary || c.code === currencies.secondary,
  );

  return (
    <div
      className="fixed inset-0 z-80 flex items-center justify-end bg-slate-950/45 p-0 sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        className="flex h-full w-full max-w-6xl flex-col overflow-hidden bg-slate-50 shadow-2xl sm:h-[calc(100dvh-32px)] sm:rounded-2xl sm:border sm:border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              {mode === "public"
                ? initialDraft.id
                  ? `编辑长期画册 · ${initialDraft.name}`
                  : "新建长期公开画册"
                : "自定义选品范围与币种"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {mode === "public"
                ? "动态规则自动同步上新、下架与调价；也可随时手工加选或排除个别款号。"
                : "选定商品范围与报价币种后，将带入下一步操作。"}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <X className="size-4" />
            关闭
          </button>
        </div>

        {/* 2-Column Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.9fr)]">
          {/* Left: Rule Configuration */}
          <div className="overflow-y-auto border-b border-slate-200 p-4 sm:p-5 lg:border-r lg:border-b-0">
            <div className="space-y-4">
              {mode === "public" && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">画册名称（内部识别，必填）</span>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        disabled={saving}
                        placeholder="例如：常规产品手册 / 非洲PU跑量"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">客户展厅英文标题</span>
                      <input
                        type="text"
                        maxLength={120}
                        disabled={saving}
                        placeholder="ROVON Wholesale Catalog"
                        value={publicTitle}
                        onChange={(e) => setPublicTitle(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                      />
                    </label>
                  </div>
                  <label className="mt-2.5 block space-y-1">
                    <span className="text-xs font-medium text-slate-600">内部备注（选填）</span>
                    <input
                      type="text"
                      maxLength={300}
                      disabled={saving}
                      placeholder="例如：适合非洲/中东批发新客首推"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-800 outline-none focus:border-[#0f274a] focus:bg-white"
                    />
                  </label>
                </div>
              )}

              {/* Source Mode Switch */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setSource("filters");
                      if (!filtersV2.rules?.length) {
                        setFiltersV2((prev: any) => ({ ...prev, rules: [emptyV2Rule("factory")] }));
                      }
                      setPreviewPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      source === "filters" ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-950"
                    }`}
                  >
                    按规则动态选品
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setSource("selected");
                      setPreviewPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      source === "selected" ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-950"
                    }`}
                  >
                    手工自选固定清单 ({manualIds.length})
                  </button>
                </div>

                {source === "selected" && onOpenProductLibraryPick && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onOpenProductLibraryPick}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="size-3.5" />
                    去产品库挑款
                  </button>
                )}
              </div>

              {/* Rule Groups or Manual Picker */}
              {source === "filters" ? (
                <div className="space-y-3">
                  {(filtersV2.rules || [emptyV2Rule("factory")]).map((rule: any, idx: number) => (
                    <RuleCard
                      key={idx}
                      rule={rule}
                      index={idx}
                      totalRules={(filtersV2.rules || []).length}
                      products={products}
                      registry={registry}
                      availableTags={availableTags}
                      hasUnspecifiedGender={hasUnspecifiedGender}
                      currencyPlan={preview.currencyPlan}
                      disabled={saving}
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
                    disabled={saving || (filtersV2.rules || []).length >= 20}
                    onClick={() => updateRules([...(filtersV2.rules || []), emptyV2Rule("factory")])}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-[#0f274a] hover:bg-white hover:text-[#0f274a]"
                  >
                    <Plus className="size-3.5" />
                    添加一组商品规则（求并集，可用于分品类设价或常规+尾货合册）
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">快速搜索并勾选产品</span>
                    {manualIds.length > 0 && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setManualIds([])}
                        className="text-xs text-rose-600 hover:underline"
                      >
                        清空已选 ({manualIds.length})
                      </button>
                    )}
                  </div>
                  <div className="relative mt-2">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="输入货号、品类或名称搜索上架产品…"
                      className="h-8 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                  </div>
                  <div className="mt-2.5 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {pickerCandidates.map((p) => {
                      const picked = manualIdSet.has(p.id);
                      const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
                      const price = formatProductPriceRange(p, preview.currencyPlan);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleAddSingleProduct(p.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left transition ${
                            picked
                              ? "border-blue-300 bg-blue-50/70"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          <span
                            className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                              picked ? "border-[#0f274a] bg-[#0f274a] text-white" : "border-slate-300 bg-white"
                            }`}
                          >
                            {picked && <Check className="size-3" />}
                          </span>
                          <img
                            src={factoryImageSrc(p.mainImage, 0, "thumb")}
                            alt={label}
                            loading="lazy"
                            className="size-9 shrink-0 rounded border border-slate-100 bg-white object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono text-xs font-semibold text-slate-900">{label}</div>
                            <div className="truncate text-[11px] text-slate-500">
                              {catLabel.get(p.category) || p.category}
                              {!isClearanceProduct(p) && matLabel.get(p.material) ? ` · ${matLabel.get(p.material)}` : ""}
                            </div>
                          </div>
                          <div className="text-right text-xs font-medium text-slate-800 tabular-nums">
                            {price.primary}
                          </div>
                        </button>
                      );
                    })}
                    {!pickerCandidates.length && (
                      <p className="py-6 text-center text-xs text-slate-400">没有匹配的上架产品</p>
                    )}
                  </div>
                </div>
              )}

              {/* Compact Currency + Sort Bar */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1.1fr)] sm:items-end">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">主货币</span>
                    <select
                      disabled={saving}
                      value={currencies.primary}
                      onChange={(e) => setCurrencies((c) => ({ ...c, primary: e.target.value }))}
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
                    disabled={saving}
                    onClick={() => setCurrencies((c) => ({ primary: c.secondary, secondary: c.primary }))}
                    title="交换主副货币"
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowLeftRight className="size-3.5" />
                  </button>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600">副货币</span>
                    <select
                      disabled={saving}
                      value={currencies.secondary}
                      onChange={(e) => setCurrencies((c) => ({ ...c, secondary: e.target.value }))}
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
                      disabled={saving}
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
          </div>

          {/* Right: Live Count, Breakdown & Paginated Product Preview */}
          <div className="flex min-h-0 flex-col bg-white">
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

              {/* Preview Search + Include / Exclude Controls */}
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
                    placeholder="按货号/名称筛选预览…"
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

              {/* Inline Add Single Product Drawer */}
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
                  <input
                    type="search"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="搜索货号或标题加入画册…"
                    className="mt-1.5 h-8 w-full rounded-lg border border-blue-200 bg-white px-2.5 text-xs outline-none focus:border-[#0f274a]"
                  />
                  <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                    {pickerCandidates.slice(0, 15).map((p) => {
                      const alreadyIn = currentIdSet.has(p.id);
                      const label = isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry);
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1 text-xs"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-mono font-semibold text-slate-900">{label}</span>
                            <span className="ml-1.5 text-[11px] text-slate-500">{catLabel.get(p.category) || ""}</span>
                          </div>
                          {alreadyIn ? (
                            <span className="shrink-0 text-[11px] text-emerald-700">已在画册中</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleAddSingleProduct(p.id)}
                              className="shrink-0 rounded-md bg-[#0f274a] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#173a6e]"
                            >
                              + 加入
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Inline Excluded List */}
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
                          onClick={() => handleRestoreExcluded(p.id)}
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

            {/* Paginated Product List */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {preview.error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  {preview.error}
                </div>
              ) : pageItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-slate-400">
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
                          disabled={saving}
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

            {/* Pagination */}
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
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3">
          <div className="min-w-0 flex-1 text-xs">
            {localError ? (
              <span className="font-medium text-rose-600">{localError}</span>
            ) : (
              <span className="block truncate text-slate-500">{preview.summary || "请设置选品范围"}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="f-button f-button-sm"
            >
              取消
            </button>
            {mode === "public" ? (
              isPublished ? (
                <button
                  type="button"
                  disabled={saving || !!preview.error || !!preview.currencyError}
                  onClick={() => handleSubmitPublic(true)}
                  className="f-button primary f-button-sm"
                >
                  {saving ? "正在同步…" : "保存并更新线上链接"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={saving || !!preview.error || !!preview.currencyError}
                    onClick={() => handleSubmitPublic(false)}
                    className="f-button f-button-sm"
                  >
                    {saving ? "保存中…" : "存为草稿"}
                  </button>
                  <button
                    type="button"
                    disabled={saving || !!preview.error || !!preview.currencyError || preview.displayable.length === 0}
                    onClick={() => handleSubmitPublic(true)}
                    className="f-button primary f-button-sm"
                  >
                    {saving ? "正在发布…" : "保存并发布长期链接"}
                  </button>
                </>
              )
            ) : (
              <button
                type="button"
                disabled={saving || !!preview.error || !!preview.currencyError || preview.displayable.length === 0}
                onClick={handleConfirm}
                className="f-button primary f-button-sm"
              >
                确认选品范围（{preview.displayable.length} 款）
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
