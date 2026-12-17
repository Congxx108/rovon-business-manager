"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Download,
  Eye,
  FileText,
  Loader2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { hasContents } from "@/lib/catalog/factoryAppearance";
import {
  catalogIssuesForItems,
  catalogPlanForItems,
  defaultV2Filters,
  isClearanceProduct,
} from "@/lib/catalog/factoryCatalog";
import {
  DEFAULT_CURRENCY_SELECTION,
  currencyRateAvailable,
} from "@/lib/catalog/factoryCurrencies";
import { downloadPdfFile, streamFactoryPdfs } from "../catalog-client-helpers";
import type { CatalogDraftPayload } from "./CatalogEditorDrawer";
import { resolveCatalogScopePreview, toV2Draft } from "./catalog-share-utils";

export function PdfExportDrawer({
  open,
  presets,
  initialPresetId,
  customScope,
  products,
  settings,
  registry,
  orderConfig,
  catalogSource,
  onEditCustomScope,
  onClose,
  onNotice,
}: {
  open: boolean;
  presets: any[];
  initialPresetId?: string;
  customScope: CatalogDraftPayload | null;
  products: any[];
  settings: any;
  registry: any;
  orderConfig: any;
  catalogSource: any;
  onEditCustomScope: (seedDraft: CatalogDraftPayload) => void;
  onClose: () => void;
  onNotice: (msg: string) => void;
}) {
  const categories = useMemo(() => registry?.categories || [], [registry]);
  const defaultTemplateKey = categories.some((c: any) => c.key === "travel")
    ? "travel"
    : categories[0]?.key || "travel";

  const initialPreset =
    (initialPresetId && presets.find((p) => p.id === initialPresetId)) || presets[0] || null;
  const [scopeMode, setScopeMode] = useState<"preset" | "custom">(
    customScope ? "custom" : presets.length > 0 ? "preset" : "custom",
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(initialPreset?.id || "");
  const [currencies, setCurrencies] = useState<{ primary: string; secondary: string }>(
    () => customScope?.currencies || initialPreset?.currencies || DEFAULT_CURRENCY_SELECTION,
  );
  const [exportMode, setExportMode] = useState<"separate" | "combined">(() => {
    if (customScope) return customScope.source === "selected" ? "combined" : customScope.exportMode || "separate";
    if (initialPreset) return initialPreset.exportMode === "combined" || initialPreset.source === "selected" ? "combined" : "separate";
    return "separate";
  });
  const [templateCategory, setTemplateCategory] = useState<string>(() => {
    if (customScope?.templateCategory && categories.some((c: any) => c.key === customScope.templateCategory)) {
      return customScope.templateCategory;
    }
    if (initialPreset?.templateCategory && categories.some((c: any) => c.key === initialPreset.templateCategory)) {
      return initialPreset.templateCategory;
    }
    return defaultTemplateKey;
  });
  const [watermarkText, setWatermarkText] = useState("");
  const [allowOmissions, setAllowOmissions] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [previewFiles, setPreviewFiles] = useState<any[] | null>(null);
  const previewUrlsRef = useRef<string[]>([]);

  function clearPreview() {
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current = [];
    setPreviewFiles(null);
  }

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    };
  }, []);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || presets[0] || null,
    [presets, selectedPresetId],
  );

  const resolvedPayload = useMemo(() => {
    if (scopeMode === "preset" && activePreset) {
      return {
        source: activePreset.source === "selected" ? ("selected" as const) : ("filters" as const),
        filters: activePreset.filters || defaultV2Filters("factory"),
        productIds: activePreset.productIds || [],
      };
    }
    if (customScope) {
      return {
        source: customScope.source,
        filters: customScope.filters,
        productIds: customScope.productIds,
      };
    }
    return {
      source: "filters" as const,
      filters: defaultV2Filters("factory"),
      productIds: [],
    };
  }, [scopeMode, activePreset, customScope]);

  const preview = useMemo(
    () =>
      resolveCatalogScopePreview({
        products,
        source: resolvedPayload.source,
        filters: resolvedPayload.filters,
        productIds: resolvedPayload.productIds,
        currencies,
        settings,
        registry,
        catalogSource,
      }),
    [products, resolvedPayload, currencies, settings, registry, catalogSource],
  );

  const factoryItems = useMemo(
    () => preview.rawMatched.filter((p) => !isClearanceProduct(p)),
    [preview.rawMatched],
  );
  const clearanceSkippedCount = preview.rawMatched.length - factoryItems.length;

  const factoryGroups = useMemo(
    () =>
      categories
        .map((category: any) => ({
          category,
          items: factoryItems.filter((p: any) => p.category === category.key),
        }))
        .filter((g: any) => g.items.length > 0),
    [categories, factoryItems],
  );

  const plans = useMemo(
    () =>
      factoryGroups.map(({ category, items }: any) => ({
        category,
        chapters: catalogPlanForItems(items, hasContents(settings || {}, category.key) ? 4 : 3, catalogSource),
      })),
    [factoryGroups, settings, catalogSource],
  );

  const totalEstimatedPages = useMemo(
    () =>
      plans.reduce(
        (sum: number, g: any) => sum + 3 + g.chapters.reduce((s: number, c: any) => s + c.pages.length, 0),
        0,
      ),
    [plans],
  );

  const issues = useMemo(() => {
    const out: { errors: any[]; warnings: any[] } = { errors: [], warnings: [] };
    if (settings?.colors) {
      for (const { category, items } of factoryGroups) {
        const check = catalogIssuesForItems(items, settings, currencies);
        out.errors.push(...check.errors.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
        out.warnings.push(...check.warnings.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
      }
    }
    return out;
  }, [factoryGroups, settings, currencies]);

  if (!open) return null;

  const canCombine = factoryGroups.length > 1 || resolvedPayload.source === "selected";
  const effectiveMode = canCombine && exportMode === "combined" ? "combined" : "separate";

  const catalogLabel = (key: string) =>
    key === "combined"
      ? "多品类合并手册"
      : categories.find((c: any) => c.key === key)?.zh || key;

  const openEditorWithCurrent = () => {
    const seed: CatalogDraftPayload = {
      name: activePreset?.name || "PDF 导出范围",
      publicTitle: activePreset?.publication?.title || "ROVON Wholesale Catalog",
      description: "",
      source: resolvedPayload.source,
      filters: toV2Draft(resolvedPayload.source, resolvedPayload.filters, registry),
      productIds: resolvedPayload.productIds,
      currencies,
      exportMode,
      templateCategory,
    };
    onEditCustomScope(seed);
  };

  async function generatePdf(autoDownload: boolean) {
    if (busy) return;
    setError("");
    if (!factoryGroups.length) {
      setError("当前选品范围中没有可导出 PDF 的常规工厂款（尾货暂不支持 PDF 模板）。");
      return;
    }
    if (issues.errors.length > 0 || (issues.warnings.length > 0 && !allowOmissions)) {
      setError("请先处理下方出册资料检查项，或勾选确认省略不完整的尺寸／颜色。");
      return;
    }

    setBusy(true);
    try {
      const isSelected = resolvedPayload.source === "selected";
      const safeProductIds = isSelected
        ? factoryItems.map((p) => p.id)
        : undefined;
      const body: Record<string, any> = {
        source: isSelected ? "selected" : "filters",
        ...(isSelected ? { productIds: safeProductIds } : { filters: resolvedPayload.filters }),
        allowOmissions,
        exportMode: effectiveMode,
        orderUpdatedAt: orderConfig?.updatedAt ?? null,
        currencies,
        ...(watermarkText.trim() ? { watermarkText: watermarkText.trim() } : {}),
        ...(effectiveMode === "combined"
          ? {
              templateCategory: categories.some((c: any) => c.key === templateCategory)
                ? templateCategory
                : factoryGroups[0].category.key,
            }
          : {}),
      };

      const files = await streamFactoryPdfs({
        body,
        catalogLabel,
        source: isSelected ? "selected" : "filters",
        onProgress: setProgress,
      });
      clearPreview();
      previewUrlsRef.current = files.map((f) => f.url);
      setPreviewFiles(files);
      if (autoDownload) {
        for (const pdf of files) downloadPdfFile(pdf);
        onNotice(`已生成并下载 ${files.length} 份 PDF 手册。`);
      } else {
        onNotice(`已生成 ${files.length} 份 PDF 预览。`);
      }
    } catch (e) {
      clearPreview();
      setError(e instanceof Error ? e.message : "PDF 生成失败");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  const enabledCurrencies = (settings?.currencies || []).filter(
    (c: any) => c.enabled || c.code === currencies.primary || c.code === currencies.secondary,
  );

  return (
    <div
      className="fixed inset-0 z-80 flex items-center justify-end bg-slate-950/45 p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-[calc(100dvh-32px)] sm:rounded-2xl sm:border sm:border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="f-heading-icon">
              <FileText size={15} />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-950">导出实体 PDF 手册</h2>
              <p className="text-xs text-slate-500">支持常规工厂款分品类独立导出或合册导出。</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <X className="size-4" />
            关闭
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Source picker */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                {presets.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setScopeMode("preset");
                      clearPreview();
                    }}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      scopeMode === "preset" ? "bg-[#0f274a] text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    选择已有长期画册
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setScopeMode("custom");
                    clearPreview();
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    scopeMode === "custom" ? "bg-[#0f274a] text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  自定义选品
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={openEditorWithCurrent}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <SlidersHorizontal className="size-3.5" />
                调整选品范围
              </button>
            </div>

            {scopeMode === "preset" && presets.length > 0 && (
              <select
                disabled={busy}
                value={activePreset?.id || ""}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedPresetId(id);
                  const found = presets.find((p) => p.id === id);
                  if (found?.currencies) setCurrencies(found.currencies);
                  clearPreview();
                }}
                className="mt-2.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 outline-none focus:border-[#0f274a]"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                常规工厂款 <strong className="text-slate-950 tabular-nums">{factoryItems.length} 款</strong> ·{" "}
                {factoryGroups.length} 个品类 · 约 {totalEstimatedPages} 页
              </span>
              {clearanceSkippedCount > 0 && (
                <span className="text-amber-700">已自动跳过 {clearanceSkippedCount} 款尾货（尾货无 PDF 模板）</span>
              )}
            </div>
          </div>

          {/* Compact Currency + Binding Options */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-700">导出币种</span>
              <div className="flex items-center gap-1.5">
                <select
                  disabled={busy}
                  value={currencies.primary}
                  onChange={(e) => {
                    setCurrencies((c) => ({ ...c, primary: e.target.value }));
                    clearPreview();
                  }}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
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
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setCurrencies((c) => ({ primary: c.secondary, secondary: c.primary }));
                    clearPreview();
                  }}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 text-slate-600 hover:bg-slate-100"
                  title="交换主副货币"
                >
                  <ArrowLeftRight className="size-3.5" />
                </button>
                <select
                  disabled={busy}
                  value={currencies.secondary}
                  onChange={(e) => {
                    setCurrencies((c) => ({ ...c, secondary: e.target.value }));
                    clearPreview();
                  }}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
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
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">出册方式</span>
              <select
                disabled={busy || !canCombine}
                value={effectiveMode}
                onChange={(e) => {
                  setExportMode(e.target.value as "separate" | "combined");
                  clearPreview();
                }}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
              >
                <option value="separate">分品类独立 PDF</option>
                {canCombine && <option value="combined">多品类合并为一本 PDF</option>}
              </select>
            </label>

            {effectiveMode === "combined" && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">合册封面／介绍／结尾模板</span>
                <select
                  disabled={busy}
                  value={templateCategory}
                  onChange={(e) => {
                    setTemplateCategory(e.target.value);
                    clearPreview();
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
            )}

            <label className={`block space-y-1 ${effectiveMode === "combined" ? "" : "sm:col-span-2"}`}>
              <span className="text-xs font-medium text-slate-700">PDF 客户专属水印（选填，留空导出原版）</span>
              <input
                type="text"
                maxLength={80}
                disabled={busy}
                placeholder="例如：Lagos Ahmed · 2026-12-17"
                value={watermarkText}
                onChange={(e) => {
                  setWatermarkText(e.target.value);
                  clearPreview();
                }}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
              />
            </label>
          </div>

          {/* Chapters Breakdown */}
          {plans.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700">
                查看品类与材质章节（{factoryGroups.length} 个品类 · 约 {totalEstimatedPages} 页）
              </summary>
              <div className="mt-2.5 space-y-2.5 border-t border-slate-200/80 pt-2.5">
                {plans.map(({ category, chapters }: any) => (
                  <div key={category.key}>
                    <div className="font-semibold text-slate-900">{category.zh}</div>
                    <div className="mt-1 space-y-1">
                      {chapters.map((c: any, idx: number) => (
                        <div key={c.material.key} className="flex items-center justify-between text-slate-600">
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

          {/* Preflight issues (only shown when non-empty) */}
          {(issues.errors.length > 0 || issues.warnings.length > 0) && (
            <div className="f-preflight m-0">
              <h3 className="mb-1.5 text-xs font-semibold">出册资料检查</h3>
              {issues.errors.map((x, i) => (
                <p key={`e-${i}`} className="text-xs text-rose-700">
                  {x.sku}：{x.message}
                </p>
              ))}
              {issues.warnings.map((x, i) => (
                <p key={`w-${i}`} className="text-xs">
                  {x.sku}：{x.message}
                </p>
              ))}
              {issues.warnings.length > 0 && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-950">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={allowOmissions}
                    onChange={(e) => setAllowOmissions(e.target.checked)}
                  />
                  <span>我确认省略未填写完整的尺寸／颜色词条（适用于本次导出）</span>
                </label>
              )}
            </div>
          )}

          {busy && (
            <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-800">
              <Loader2 className="size-4 animate-spin" />
              <span>{progress || "正在生成 PDF…"}</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 whitespace-pre-wrap">
              {error}
            </div>
          )}

          {/* Inline Preview */}
          {previewFiles && (
            <div className="space-y-4">
              {previewFiles.map((pdf) => (
                <div key={pdf.category} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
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
                      className="f-button f-button-sm"
                    >
                      <Download size={13} />
                      下载
                    </button>
                  </div>
                  <iframe
                    title={`PDF 预览 · ${catalogLabel(pdf.category)}`}
                    src={pdf.url}
                    className="h-[520px] w-full rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose} className="f-button f-button-sm">
            关闭
          </button>
          <button
            type="button"
            disabled={
              busy ||
              !factoryGroups.length ||
              issues.errors.length > 0 ||
              (issues.warnings.length > 0 && !allowOmissions)
            }
            onClick={() => generatePdf(false)}
            className="f-button f-button-sm"
          >
            <Eye size={14} />
            生成预览
          </button>
          <button
            type="button"
            disabled={
              busy ||
              !factoryGroups.length ||
              issues.errors.length > 0 ||
              (issues.warnings.length > 0 && !allowOmissions)
            }
            onClick={() => generatePdf(true)}
            className="f-button primary f-button-sm"
          >
            <Download size={14} />
            生成并直接下载
          </button>
        </div>
      </div>
    </div>
  );
}
