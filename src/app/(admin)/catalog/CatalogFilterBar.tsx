"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { LayoutGrid, List, RotateCcw, Search, X } from "lucide-react";
import { CATALOG_SORT_OPTIONS, FACTORY_GENDERS } from "@/lib/catalog/factoryCatalog";
import {
  defaultPickerFilters,
  hasActivePickerFilters,
  toggleNullableChip,
  type PickerBusinessLine,
  type PickerFilterResult,
  type PickerFilterState,
  type PickerSortBy,
  type PickerStatus,
  type PickerViewMode,
} from "./catalog-picker-utils";

export function CatalogFilterBar({
  value,
  onChange,
  result,
  registry,
  availableTags = [],
  baseline,
  showBusinessLine = false,
  showStatus = false,
  showHideSelected = false,
  showSelectedBadges = false,
  viewMode,
  onViewModeChange,
  disabled = false,
  searchPlaceholder = "搜货号 / 名称 / 标签（支持逗号或空格批量贴多货号）",
  compact = false,
}: {
  value: PickerFilterState;
  onChange: (next: PickerFilterState) => void;
  result: PickerFilterResult;
  registry: any;
  availableTags?: Array<{ tag: string; count: number }>;
  baseline?: Partial<PickerFilterState>;
  showBusinessLine?: boolean;
  showStatus?: boolean;
  showHideSelected?: boolean;
  showSelectedBadges?: boolean;
  viewMode?: PickerViewMode;
  onViewModeChange?: (mode: PickerViewMode) => void;
  disabled?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
}) {
  const categories = registry?.categories || [];
  const materials = registry?.materials || [];
  const isClearance = value.businessLine === "clearance";
  const dirty = hasActivePickerFilters(value, baseline);

  const patch = (updates: Partial<PickerFilterState>) => onChange({ ...value, ...updates });

  const handleReset = () => {
    onChange(defaultPickerFilters(baseline));
  };

  const handleLineChange = (nextLine: PickerBusinessLine) => {
    if (nextLine === value.businessLine) return;
    if (nextLine === "clearance") {
      patch({
        businessLine: nextLine,
        categories: null,
        materials: null,
        genders: null,
        priceBands: null,
      });
    } else {
      patch({ businessLine: nextLine });
    }
  };

  const handlePriceInput = (field: "priceMin" | "priceMax", raw: string) => {
    const nextMin = field === "priceMin" ? raw : value.priceMin;
    const nextMax = field === "priceMax" ? raw : value.priceMax;
    if (nextMin.trim() || nextMax.trim()) {
      patch({ [field]: raw, priceBands: null });
    } else {
      patch({ [field]: raw });
    }
  };

  const handleToggleBand = (label: string) => {
    patch({
      priceBands: toggleNullableChip(value.priceBands, label),
      priceMin: "",
      priceMax: "",
    });
  };

  const selectedMaterial = value.materials && value.materials.length === 1 ? value.materials[0] : "";
  const selectedGender = value.genders && value.genders.length === 1 ? value.genders[0] : "";
  const selectedTag = value.tags && value.tags.length === 1 ? value.tags[0] : "";

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3"}>
      {/* Row 1: Search + Business line / Status + Quick switches + View toggle + Reset */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            disabled={disabled}
            placeholder={searchPlaceholder}
            value={value.search}
            onChange={(e) => patch({ search: e.target.value })}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-7 pl-8 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#0f274a]"
          />
          {value.search && (
            <button
              type="button"
              disabled={disabled}
              aria-label="清空搜索"
              onClick={() => patch({ search: "" })}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {showBusinessLine && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                { key: "factory", label: "常规款", count: result.lineCounts.factory },
                { key: "clearance", label: "尾货", count: result.lineCounts.clearance },
                { key: "all", label: "全部", count: result.lineCounts.all },
              ] as const
            ).map((opt) => {
              const active = value.businessLine === opt.key;
              const clearPicked = opt.key === "clearance" && showSelectedBadges ? result.selectedByCategory.clearance || 0 : 0;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleLineChange(opt.key)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                    active ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                    {opt.count}
                  </span>
                  {clearPicked > 0 && (
                    <span className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${active ? "bg-white/20 text-white" : "bg-blue-50 text-[#0f274a]"}`}>
                      已选{clearPicked}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {showStatus && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                { key: "listed", label: "已上架", count: result.statusCounts.listed },
                { key: "unlisted", label: "未上架", count: result.statusCounts.unlisted },
                { key: "all", label: "全部", count: result.statusCounts.all },
              ] as Array<{ key: PickerStatus; label: string; count: number }>
            ).map((opt) => {
              const active = value.status === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ status: opt.key })}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                    active ? "bg-[#0f274a] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`tabular-nums text-[11px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          disabled={disabled}
          aria-pressed={value.onlyBestSellers}
          onClick={() => patch({ onlyBestSellers: !value.onlyBestSellers })}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
            value.onlyBestSellers
              ? "border-amber-500 bg-amber-50 text-amber-800"
              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
          }`}
        >
          <span>仅主推</span>
        </button>

        {showHideSelected && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={value.hideSelected}
            onClick={() => patch({ hideSelected: !value.hideSelected })}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              value.hideSelected
                ? "border-[#0f274a] bg-[#0f274a]/10 text-[#0f274a]"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <span>隐藏已选</span>
          </button>
        )}

        {viewMode && onViewModeChange && (
          <div className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              disabled={disabled}
              title="视觉大图网格"
              aria-pressed={viewMode === "grid"}
              onClick={() => onViewModeChange("grid")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-xs font-medium transition ${
                viewMode === "grid" ? "bg-white text-[#0f274a] shadow-xs" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <LayoutGrid className="size-3.5" />
              <span className="hidden sm:inline">大图</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              title="紧凑列表"
              aria-pressed={viewMode === "list"}
              onClick={() => onViewModeChange("list")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-xs font-medium transition ${
                viewMode === "list" ? "bg-white text-[#0f274a] shadow-xs" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <List className="size-3.5" />
              <span className="hidden sm:inline">列表</span>
            </button>
          </div>
        )}

        {dirty && (
          <button
            type="button"
            disabled={disabled}
            onClick={handleReset}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            <RotateCcw className="size-3" />
            <span>重置筛选</span>
          </button>
        )}
      </div>

      {/* Row 2: Category pills (with live count & per-category picked badge) */}
      {!isClearance && categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => patch({ categories: null })}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              value.categories === null
                ? "border-[#0f274a] bg-[#0f274a] text-white"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
            }`}
          >
            全部品类
          </button>
          {categories.map((c: any) => {
            const active = Array.isArray(value.categories) && value.categories.includes(c.key);
            const count = result.categoryCounts[c.key] ?? 0;
            const picked = showSelectedBadges ? result.selectedByCategory[c.key] ?? 0 : 0;
            return (
              <button
                key={c.key}
                type="button"
                disabled={disabled}
                onClick={() => patch({ categories: toggleNullableChip(value.categories, c.key) })}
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
                {picked > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-blue-50 text-[#0f274a]"
                    }`}
                  >
                    已选{picked}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Row 3: Compact refinement controls (Material, Price Bands + Manual CNY, Gender, Tag, Sort) */}
      <div className="flex flex-wrap items-center gap-2">
        {!isClearance && (
          <select
            aria-label="按材质筛选"
            disabled={disabled}
            value={selectedMaterial}
            onChange={(e) => patch({ materials: e.target.value ? [e.target.value] : null })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none transition hover:border-slate-300 focus:border-[#0f274a]"
          >
            <option value="">全部材质</option>
            {materials.map((m: any) => (
              <option key={m.key} value={m.key}>
                {m.key === "pu" ? "PU" : m.zh}
              </option>
            ))}
          </select>
        )}

        {!isClearance && result.availableBandLabels.length > 0 && (
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50/70 px-1.5 py-0.5">
            {result.availableBandLabels.map((label) => {
              const active =
                !value.priceMin.trim() &&
                !value.priceMax.trim() &&
                Array.isArray(value.priceBands) &&
                value.priceBands.includes(label);
              const count = result.priceBandCounts[label] ?? 0;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleBand(label)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    active ? "bg-[#0f274a] text-white" : "text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <span>{label}</span>
                  <span className={`tabular-nums text-[10px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="inline-flex items-center gap-1">
          <input
            type="text"
            inputMode="decimal"
            aria-label="最低价 CNY"
            disabled={disabled}
            placeholder="最低¥"
            value={value.priceMin}
            onChange={(e) => handlePriceInput("priceMin", e.target.value)}
            className="h-8 w-16 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
          />
          <span className="text-[11px] text-slate-400">—</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="最高价 CNY"
            disabled={disabled}
            placeholder="最高¥"
            value={value.priceMax}
            onChange={(e) => handlePriceInput("priceMax", e.target.value)}
            className="h-8 w-16 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 tabular-nums outline-none placeholder:text-slate-400 focus:border-[#0f274a]"
          />
        </div>

        {!isClearance && (
          <select
            aria-label="按款式适用筛选"
            disabled={disabled}
            value={selectedGender}
            onChange={(e) => patch({ genders: e.target.value ? [e.target.value] : null })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none transition hover:border-slate-300 focus:border-[#0f274a]"
          >
            <option value="">全部适用</option>
            {FACTORY_GENDERS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.zh}
              </option>
            ))}
          </select>
        )}

        {availableTags.length > 0 && (
          <select
            aria-label="按商业标签筛选"
            disabled={disabled}
            value={selectedTag}
            onChange={(e) => patch({ tags: e.target.value ? [e.target.value] : null })}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none transition hover:border-slate-300 focus:border-[#0f274a]"
          >
            <option value="">全部标签</option>
            {availableTags.map((t) => (
              <option key={t.tag} value={t.tag}>
                {t.tag} ({t.count})
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="排序方式"
          disabled={disabled}
          value={value.sortBy}
          onChange={(e) => patch({ sortBy: e.target.value as PickerSortBy })}
          className="ml-auto h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none transition hover:border-slate-300 focus:border-[#0f274a]"
        >
          {CATALOG_SORT_OPTIONS.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.zh}
            </option>
          ))}
        </select>
      </div>

      {result.priceError && <p className="text-xs text-rose-600">{result.priceError}</p>}
    </div>
  );
}
