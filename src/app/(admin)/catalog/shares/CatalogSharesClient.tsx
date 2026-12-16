"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Download, Eye, Link2, Loader2, X } from "lucide-react";
import { hasContents, normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import {
  catalogIssues,
  catalogIssuesForItems,
  catalogPlanForItems,
  catalogTargets,
  CLEARANCE_CATEGORY,
  defaultFactoryFilters,
  FACTORY_GENDERS,
  factoryFiltersForCategory,
  factoryFilterSummary,
  factoryGender,
  isClearanceProduct,
  normalizeFactoryFilters,
  selectCatalogProducts,
  sortFactoryProductsForCatalog,
} from "@/lib/catalog/factoryCatalog";
import { DEFAULT_CURRENCY_SELECTION, formatCurrencyPrice, resolveCurrencyPlan } from "@/lib/catalog/factoryCurrencies";
import {
  inspectFactorySelection,
  resolveFactoryExportScope,
} from "@/lib/catalog/factorySelection";
import { factoryOrderCode, factoryProductLabel, factoryVariantLabel } from "@/lib/catalog/factorySku";
import { reconcileFactoryFilters, taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import { CatalogInquiriesPanel, type CatalogInquiryRecord } from "../CatalogInquiriesPanel";
import { CatalogPresetsBar, CatalogShareModal, CatalogSharesPanel } from "../CatalogPresetsShares";
import { CurrencyPlanSummary, FactoryCurrencySelection } from "../FactoryCurrencies";
import FactoryFilters from "../FactoryFilters";
import FactorySelectionDialog from "../FactorySelectionDialog";
import ProductImage, { ProductImagePreviewProvider } from "../ProductImage";
import {
  catalogApi,
  downloadPdfFile,
  jsonBody,
  streamFactoryPdfs,
  useBeforeUnloadGuard,
  useCatalogUser,
  useCopyWaCode,
  useFactorySelectionStorage,
} from "../catalog-client-helpers";

const FactoryOrderEditor = dynamic(() => import("../FactoryOrderEditor"), {
  loading: () => (
    <div className="f-overlay">
      <p className="f-panel f-section">正在打开出册顺序…</p>
    </div>
  ),
});

const labelOf = (list: Array<{ key: string; zh: string }>, key: string) =>
  list.find((x) => x.key === key)?.zh || key;

function VariantQuotes({ p, plan, copy }: { p: any; plan: any; copy: (code: string) => void }) {
  return (
    <div>
      {p.variants.map((v: any, i: number) => {
        let quotes: string[] | undefined;
        try {
          if (plan) quotes = [plan.primary, plan.secondary].map((c: any) => `${c.code} ${formatCurrencyPrice(v.priceCny, c)} / pc`);
        } catch {}
        const code = factoryOrderCode(p, v) || p.sku || "";
        return (
          <div key={v.suffix || i} className="f-candidate-variant">
            <strong>
              {factoryVariantLabel(p, v) || `尺寸 ${i + 1}`} · {quotes?.[0] || "报价待完善"}
            </strong>
            <small className="block text-slate-500">
              {quotes?.[1]}
              {v.l && v.h && v.w ? ` · L${v.l} × H${v.h} × W${v.w} cm` : ""}
            </small>
            <small className="block text-slate-500">
              原价：{Number(v.priceCny) > 0 ? `CNY ${Number(v.priceCny).toFixed(2)} / pc` : "价格待填写"}
            </small>
            <div className="f-actions">
              {code && (
                <button type="button" className="f-button f-order-code" aria-label={`复制下单货号 ${code}`} onClick={() => copy(code)}>
                  {code}
                </button>
              )}
              {code && (
                <>
                  <a
                    className="f-button"
                    href={"/orders/new?product=" + encodeURIComponent(p.id) + "&suffix=" + (v.suffix || 0)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    新增订单
                  </a>
                  <a
                    className="f-button"
                    href={"/trade-documents/new?type=pi&product=" + encodeURIComponent(p.id) + "&suffix=" + (v.suffix || 0)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    制作 PI
                  </a>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CatalogSharesClient({
  userId,
  publicOrigin,
  shareCustomer,
  initialSource = "filters",
  initialBusinessLine = "factory",
  initialProducts,
  initialRawSettings,
  initialTaxonomy,
  initialOrder,
  initialPresets,
  initialShares,
  initialInquiries = [],
}: {
  userId: string;
  publicOrigin: string;
  shareCustomer: { id: string; name: string; contact: string | null } | null;
  initialSource?: "filters" | "selected";
  initialBusinessLine?: "factory" | "clearance";
  initialProducts: any[];
  initialRawSettings: any;
  initialTaxonomy: any;
  initialOrder: any;
  initialPresets: any[];
  initialShares: any[];
  initialInquiries?: CatalogInquiryRecord[];
}) {
  useCatalogUser(userId);
  const router = useRouter();

  const initialSettings = useMemo(
    () => (initialRawSettings && initialTaxonomy ? normalizeAppearance({ ...initialRawSettings, registry: initialTaxonomy.registry }) : null),
    [initialRawSettings, initialTaxonomy],
  );
  const initialCategories = initialTaxonomy?.registry?.categories || [];
  const defaultCategoryKey = initialCategories.some((c: any) => c.key === "travel")
    ? "travel"
    : initialCategories[0]?.key || "travel";

  const [products, setProducts] = useState<any[]>(initialProducts);
  const [settings, setSettings] = useState<any>(initialSettings);
  const [orderConfig, setOrderConfig] = useState<any>(initialOrder);
  const [presets, setPresets] = useState<any[]>(initialPresets);
  const [shares, setShares] = useState<any[]>(initialShares);
  const [inquiries, setInquiries] = useState<CatalogInquiryRecord[]>(initialInquiries);
  const [activePresetId, setActivePresetId] = useState("");
  const [shareModalOpen, setShareModalOpen] = useState(Boolean(shareCustomer));
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderDirty, setOrderDirty] = useState(false);
  const [selectionOpen, setSelectionOpen] = useState(false);

  const [exportSource, setExportSource] = useState<"filters" | "selected">(initialSource);
  const { exportIds, setExportIds, clearExportIds } = useFactorySelectionStorage(userId);
  const [filters, setFilters] = useState<any>(() => ({
    ...defaultFactoryFilters(initialSettings || undefined),
    ...(initialBusinessLine === "clearance" ? { businessLine: "clearance" } : {}),
  }));
  const [exportMode, setExportMode] = useState<"separate" | "combined">(initialSource === "selected" ? "combined" : "separate");
  const [exportCurrencies, setExportCurrencies] = useState(DEFAULT_CURRENCY_SELECTION);
  const [combinedTemplateCategory, setCombinedTemplateCategory] = useState<string>(defaultCategoryKey);
  const [pdfWatermark, setPdfWatermark] = useState("");
  const [omissions, setOmissions] = useState(false);
  const [preview, setPreview] = useState<any[] | null>(null);
  const previewRef = useRef<string[] | null>(null);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useBeforeUnloadGuard(orderDirty || busy);

  useEffect(() => {
    return () => {
      for (const url of previewRef.current || []) URL.revokeObjectURL(url);
    };
  }, []);

  const { savedWhatsAppChannels, activeCopyWaCode, changeCopyWaCode } = useCopyWaCode(settings);
  const registry = useMemo(() => taxonomyOf(settings), [settings]);
  const catalogSource = useMemo(() => ({ ...registry, catalogOrder: orderConfig }), [registry, orderConfig]);
  const { categories: FACTORY_CATEGORIES, materials: MATERIALS } = registry;
  const customSelection = exportSource === "selected";
  const clearanceMode = !customSelection && filters.businessLine === "clearance";
  const combining = (customSelection || !filters.category) && exportMode === "combined";
  const perCategoryPrices = !customSelection && !clearanceMode && !filters.category && filters.priceMode === "perCategory";

  const catalogLabel = useCallback(
    (key: string) =>
      key === "combined" ? "多品类合并手册" : key === "clearance" ? CLEARANCE_CATEGORY.zh : labelOf(FACTORY_CATEGORIES, key),
    [FACTORY_CATEGORIES],
  );

  function clearPdf() {
    for (const url of previewRef.current || []) URL.revokeObjectURL(url);
    previewRef.current = null;
    setPreview(null);
  }

  const filteredCatalogSelection = useMemo(() => {
    try {
      const normalized: any = normalizeFactoryFilters(filters, registry);
      const candidates = selectCatalogProducts(products, normalized, registry);
      const groups =
        normalized.businessLine === "clearance"
          ? candidates.length
            ? [{ category: CLEARANCE_CATEGORY, items: candidates }]
            : []
          : FACTORY_CATEGORIES.map((category: any) => ({
              category,
              items: candidates.filter((p: any) => p.category === category.key),
            })).filter((g: any) => g.items.length);
      return {
        normalized,
        candidates,
        groups,
        categoryCounts: Object.fromEntries(groups.map((g: any) => [g.category.key, g.items.length])),
        targets: groups.map((g: any) => g.category),
        summary: factoryFilterSummary(normalized, registry),
        error: "",
      };
    } catch (e) {
      return {
        normalized: defaultFactoryFilters(registry),
        candidates: [],
        groups: [],
        categoryCounts: {},
        targets: [],
        summary: "",
        error: e instanceof Error ? e.message : "筛选无效",
      };
    }
  }, [products, registry, FACTORY_CATEGORIES, filters]);

  const manualSelection = useMemo(() => inspectFactorySelection(products, exportIds, registry), [products, exportIds, registry]);
  const selectionEntries = useMemo(() => {
    const ranks = new Map(sortFactoryProductsForCatalog(products, catalogSource).map((p: any, i: number) => [p.id, i]));
    return [...manualSelection.entries].sort(
      (a: any, b: any) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity),
    );
  }, [manualSelection, products, catalogSource]);

  const selection = useMemo(() => {
    if (!customSelection) return filteredCatalogSelection;
    const candidates = manualSelection.items;
    const groups = FACTORY_CATEGORIES.map((category: any) => ({
      category,
      items: candidates.filter((p: any) => p.category === category.key),
    })).filter((g: any) => g.items.length);
    const clearanceItems = candidates.filter(isClearanceProduct);
    if (clearanceItems.length) groups.push({ category: CLEARANCE_CATEGORY, items: clearanceItems });
    return {
      normalized: normalizeFactoryFilters({}, registry),
      candidates,
      groups,
      categoryCounts: {},
      targets: groups.map((g: any) => g.category),
      summary: `自选 ${exportIds.length} 款`,
      error: manualSelection.invalid.length ? `自选清单中有 ${manualSelection.invalid.length} 款失效产品，请查看已选清单并处理。` : "",
    };
  }, [customSelection, filteredCatalogSelection, manualSelection, registry, exportIds.length, FACTORY_CATEGORIES]);

  const { candidates } = selection;
  const contentsPattern = FACTORY_CATEGORIES.map((c: any) => (hasContents(settings || {}, c.key) ? "1" : "0")).join("");
  const plans = useMemo(
    () =>
      selection.groups.map(({ category, items }: any) => ({
        category,
        chapters: catalogPlanForItems(
          items,
          contentsPattern[FACTORY_CATEGORIES.findIndex((c: any) => c.key === category.key)] === "1" ? 4 : 3,
          catalogSource,
        ),
      })),
    [selection.groups, contentsPattern, FACTORY_CATEGORIES, catalogSource],
  );

  const currencySelection = useMemo(() => {
    if (!settings) return { plan: null, error: "" };
    try {
      return { plan: resolveCurrencyPlan(settings, exportCurrencies, candidates), error: "" };
    } catch (e) {
      return { plan: null, error: e instanceof Error ? e.message : "汇率配置无效" };
    }
  }, [settings, exportCurrencies, candidates]);

  const issues = useMemo(() => {
    const result: { errors: any[]; warnings: any[] } = { errors: [], warnings: [] };
    if (settings?.colors) {
      for (const { category, items } of selection.groups) {
        const check = catalogIssuesForItems(items, settings, exportCurrencies);
        result.errors.push(...check.errors.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
        result.warnings.push(...check.warnings.map((x: any) => ({ ...x, message: `${category.zh}：${x.message}` })));
      }
    }
    return result;
  }, [selection.groups, settings, exportCurrencies]);

  const currentCatalogPresetPayload = useMemo(
    () => ({
      source: exportSource,
      filters: filteredCatalogSelection.normalized || defaultFactoryFilters(registry),
      productIds: exportIds,
      currencies: exportCurrencies,
      exportMode,
      templateCategory: combinedTemplateCategory,
    }),
    [exportSource, filteredCatalogSelection.normalized, registry, exportIds, exportCurrencies, exportMode, combinedTemplateCategory],
  );

  function changeFilters(next: any) {
    if (busyRef.current) return;
    setFilters(next);
    if (!customSelection) {
      if (next.category) setExportMode("separate");
      clearPdf();
      setOmissions(false);
    }
    setNotice("");
    setError("");
  }

  function changeExportSource(next: "filters" | "selected") {
    if (busyRef.current) return;
    setExportSource(next);
    setExportMode(next === "selected" ? "combined" : "separate");
    clearPdf();
    setOmissions(false);
    setNotice("");
    setError("");
  }

  function updateExportIds(ids: string[], add = false) {
    if (busyRef.current) return;
    const removing = new Set(ids);
    const next = add ? [...new Set([...exportIds, ...ids])] : exportIds.filter((id) => !removing.has(id));
    setExportIds(next);
    clearPdf();
    setOmissions(false);
    setNotice("");
    setError("");
  }

  async function refreshSelection() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      setProducts(await catalogApi("/api/catalog/factory/products?businessLine=all"));
      clearPdf();
      setOmissions(false);
      setNotice("已刷新产品状态，请核对自选清单。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "刷新失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function refreshPresets(nextActiveId?: string) {
    const data = await catalogApi("/api/catalog/factory/presets");
    setPresets(data.presets || []);
    if (nextActiveId !== undefined) setActivePresetId(nextActiveId);
  }

  async function refreshShares() {
    const data = await catalogApi("/api/catalog/factory/shares");
    setShares(data.shares || []);
  }

  async function refreshInquiries() {
    const data = await catalogApi("/api/catalog/factory/inquiries");
    setInquiries(data.inquiries || []);
  }

  function applyPreset(preset: any) {
    if (busyRef.current) return;
    setActivePresetId(preset.id);
    if (preset.source === "selected") {
      setExportSource("selected");
      setExportIds(Array.isArray(preset.productIds) ? preset.productIds : []);
    } else {
      setExportSource("filters");
      setFilters(normalizeFactoryFilters(preset.filters || {}, registry));
    }
    if (preset.currencies?.primary && preset.currencies?.secondary) {
      setExportCurrencies({ primary: preset.currencies.primary, secondary: preset.currencies.secondary });
    }
    setExportMode(preset.exportMode === "combined" ? "combined" : "separate");
    if (preset.templateCategory && FACTORY_CATEGORIES.some((c: any) => c.key === preset.templateCategory)) {
      setCombinedTemplateCategory(preset.templateCategory);
    }
    clearPdf();
    setOmissions(false);
    setError("");
    setNotice(`已套用预设「${preset.name}」。`);
  }

  async function copyOrderCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`已复制下单货号 ${code}。`);
    } catch {
      setError(`无法访问剪贴板，请复制下单货号 ${code}。`);
    }
  }

  async function makePdf(all = false, category = filters.category, allowOmissions = omissions) {
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const isSelected = exportSource === "selected";
      const scope = resolveFactoryExportScope(products, settings, {
        source: exportSource,
        ...(isSelected ? { productIds: exportIds } : { filters }),
      });
      const activeFilters = scope.filters;
      const fixedFilters = isSelected
        ? activeFilters
        : all
          ? normalizeFactoryFilters({ ...activeFilters, category: "" }, settings)
          : category
            ? factoryFiltersForCategory(activeFilters, category, settings)
            : activeFilters;
      const mode = !fixedFilters.category && exportMode === "combined" ? "combined" : "separate";
      const targets = catalogTargets(scope.products, fixedFilters, settings);
      if (!targets.length) throw new Error("当前筛选没有匹配的已上架产品，未生成手册。");
      for (const c of targets) {
        const check = catalogIssues(scope.products, c.key, settings, fixedFilters, exportCurrencies);
        if (check.errors.length || (check.warnings.length && !allowOmissions)) {
          throw new Error(
            `${c.zh}：请处理本次入选资料或确认省略尺寸／颜色。\n${[...check.errors, ...check.warnings]
              .map((x: any) => `${x.sku}: ${x.message}`)
              .join("\n")}`,
          );
        }
      }
      const files = await streamFactoryPdfs({
        body: {
          source: exportSource,
          ...(isSelected ? { productIds: exportIds } : { filters: fixedFilters }),
          allowOmissions,
          exportMode: mode,
          orderUpdatedAt: orderConfig?.updatedAt ?? null,
          currencies: exportCurrencies,
          ...(pdfWatermark.trim() ? { watermarkText: pdfWatermark.trim() } : {}),
          ...(mode === "combined" ? { templateCategory: combinedTemplateCategory } : {}),
        },
        catalogLabel,
        source: exportSource,
        onProgress: setProgress,
      });
      clearPdf();
      previewRef.current = files.map((p) => p.url);
      setPreview(files);
      if (all) {
        for (const pdf of files) downloadPdfFile(pdf);
        setNotice(`已生成并下载 ${files.length} 份 PDF 手册。`);
      } else {
        setNotice(`已生成 ${files.length} 份实际 PDF；预览与下载使用相同字节。`);
      }
    } catch (e) {
      clearPdf();
      setError(e instanceof Error ? e.message : "PDF 生成失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
      setProgress("");
    }
  }

  async function saveOrder(changes: any, updatedAt: any) {
    if (busyRef.current) throw new Error("正在处理，请稍后再保存。");
    busyRef.current = true;
    setBusy(true);
    try {
      const saved = await catalogApi("/api/catalog/factory/catalog-order", jsonBody("PUT", { changes, updatedAt }));
      setOrderConfig(saved);
      clearPdf();
      setNotice("出册顺序已保存，产品库和手册候选清单已同步。");
      return saved;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function reloadOrder() {
    if (busyRef.current) throw new Error("正在处理，请稍后再载入。");
    busyRef.current = true;
    setBusy(true);
    try {
      const [order, items, taxonomy] = await Promise.all([
        catalogApi("/api/catalog/factory/catalog-order"),
        catalogApi("/api/catalog/factory/products?businessLine=all"),
        catalogApi("/api/catalog/factory/taxonomy"),
      ]);
      setOrderConfig(order);
      setProducts(items);
      setSettings((s: any) => ({ ...s, registry: taxonomy.registry }));
      setFilters((f: any) => reconcileFactoryFilters(f, registry, taxonomy.registry));
      clearPdf();
      return order;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (!settings) {
    return (
      <div className="factory-app">
        <p role="alert" className="f-alert">
          暂时无法加载画册配置，请刷新重试。
        </p>
      </div>
    );
  }

  return (
    <ProductImagePreviewProvider enabled={!busy && !orderOpen && !selectionOpen} scope="catalog">
      <div className="factory-app">
        {error && (
          <div role="alert" className="f-alert">
            {error}
            <button aria-label="关闭错误" onClick={() => setError("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="f-notice">
            {notice}
          </div>
        )}
        {busy && (
          <div role="status" className="f-progress">
            <Loader2 size={16} className="animate-spin" />
            {progress || "正在处理…"}
          </div>
        )}

        <div className="f-title">
          <div>
            <p>WHOLESALE CATALOG &amp; SHOWROOM</p>
            <h1>在线画册与分享</h1>
            <span>一键发布长期在线展厅、生成客户防扩散专属链接，并支持常规工厂款分品类或合册 PDF 导出。</span>
          </div>
          {!clearanceMode && (
            <button
              className="f-button"
              disabled={busy || !orderConfig || !candidates.length || !!selection.error}
              onClick={() => setOrderOpen(true)}
            >
              调整出册顺序
            </button>
          )}
        </div>

        <div className="f-catalog-actions f-panel">
          <div>
            <strong>{candidates.length} 款可用</strong>
            <span className="f-help">
              {" "}
              · {clearanceMode ? "尾货专区" : `${selection.targets.length} 个品类`} · {exportCurrencies.primary} +{" "}
              {exportCurrencies.secondary}
            </span>
            {shareCustomer && <div className="f-help">关联客户：{shareCustomer.name}</div>}
          </div>
          <div className="f-actions">
            {!clearanceMode && (
              <button
                className="f-button"
                disabled={busy || !!selection.error || !candidates.length || !!issues.errors.length || (!!issues.warnings.length && !omissions)}
                onClick={() => makePdf()}
              >
                <Eye size={16} />
                生成 PDF 预览
              </button>
            )}
            <button
              type="button"
              className="f-button primary"
              disabled={busy || !!selection.error || !candidates.length}
              onClick={() => setShareModalOpen(true)}
            >
              <Link2 size={16} />
              生成客户分享链接
            </button>
          </div>
        </div>

        <CatalogPresetsBar
          presets={presets}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          activePresetId={activePresetId}
          currentPayload={currentCatalogPresetPayload}
          busy={busy}
          onApply={applyPreset}
          onChanged={refreshPresets}
          onNotice={setNotice}
          onError={setError}
        />

        <div className="f-panel f-section">
          <div className="f-export-source">
            <label className="f-field">
              产品来源
              <select
                disabled={busy}
                value={exportSource}
                onChange={(e) => changeExportSource(e.target.value as "filters" | "selected")}
              >
                <option value="filters">按条件筛选</option>
                <option value="selected">自选产品</option>
              </select>
            </label>
            {!customSelection && (
              <label className="f-field">
                产品线
                <select
                  disabled={busy}
                  value={filters.businessLine || "factory"}
                  onChange={(e) => {
                    const nextLine = e.target.value;
                    changeFilters({
                      ...filters,
                      businessLine: nextLine,
                      category: nextLine === "clearance" ? "" : filters.category,
                      priceMode: nextLine === "clearance" ? "uniform" : filters.priceMode,
                    });
                  }}
                >
                  <option value="factory">常规工厂款</option>
                  <option value="clearance">尾货专区</option>
                </select>
              </label>
            )}
            {customSelection && (
              <div className="f-actions">
                <button className="f-button" disabled={busy} onClick={() => setSelectionOpen(true)}>
                  查看已选清单（{exportIds.length} 款）
                </button>
                <button className="f-button" disabled={busy} onClick={() => router.push("/catalog/products?pick=1")}>
                  继续选款
                </button>
                <button className="f-button" disabled={busy} onClick={refreshSelection}>
                  刷新产品状态
                </button>
              </div>
            )}
          </div>

          {customSelection ? (
            <>
              <p className="f-help">只导出自选清单中的产品。产品库的品类、材质、价格和搜索条件不会缩减本次名单。</p>
              {selection.error && (
                <p className="f-alert" role="alert">
                  {selection.error}
                </p>
              )}
            </>
          ) : clearanceMode ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="f-field">
                  最低价（CNY）
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={busy}
                    placeholder="不限"
                    value={filters.priceMin ?? ""}
                    onChange={(e) => changeFilters({ ...filters, priceMin: e.target.value })}
                  />
                </label>
                <label className="f-field">
                  最高价（CNY）
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={busy}
                    placeholder="不限"
                    value={filters.priceMax ?? ""}
                    onChange={(e) => changeFilters({ ...filters, priceMax: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="f-button"
                  disabled={busy}
                  onClick={() => changeFilters({ ...filters, priceMin: "", priceMax: "" })}
                >
                  重置价格
                </button>
              </div>
              <p className="f-help mt-2">
                当前按「尾货专区」筛选，可直接保存预设、发布长期在线展厅链接或生成客户专属防扩散链接。
              </p>
            </div>
          ) : (
            <FactoryFilters
              registry={registry}
              value={filters}
              onChange={changeFilters}
              disabled={busy}
              error={selection.error}
              summary={selection.summary}
              categoryCounts={selection.categoryCounts}
            />
          )}

          <FactoryCurrencySelection
            currencies={settings.currencies}
            value={exportCurrencies}
            onChange={(next: any) => {
              if (!busyRef.current) {
                setExportCurrencies(next);
                clearPdf();
                setNotice("");
                setError("");
              }
            }}
            plan={currencySelection.plan}
            error={currencySelection.error}
            busy={busy}
          />

          {!clearanceMode && (customSelection || !filters.category) && (
            <>
              <div className="f-grid f-export-options">
                <label className="f-field">
                  出册方式
                  <select
                    disabled={busy}
                    value={exportMode}
                    onChange={(e) => {
                      const next = e.target.value as "separate" | "combined";
                      setExportMode(next);
                      if (next === "combined") setCombinedTemplateCategory(selection.targets[0]?.key || "travel");
                      clearPdf();
                    }}
                  >
                    <option value="separate">分品类独立 PDF</option>
                    <option value="combined">{customSelection ? "自选产品合并为一份 PDF" : "全部品类合并为一份 PDF"}</option>
                  </select>
                </label>
                {combining && (
                  <label className="f-field">
                    合册封面／介绍／结尾模板
                    <select
                      disabled={busy}
                      value={combinedTemplateCategory}
                      onChange={(e) => {
                        setCombinedTemplateCategory(e.target.value);
                        clearPdf();
                      }}
                    >
                      {FACTORY_CATEGORIES.map((c: any) => (
                        <option key={c.key} value={c.key}>
                          {c.zh}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </>
          )}

          <p className="f-result" data-testid="catalog-count">
            {customSelection ? "自选清单" : clearanceMode ? "尾货专区已上架" : "匹配已上架"}{" "}
            <strong>{customSelection ? exportIds.length : candidates.length}</strong> 款
            {customSelection &&
              manualSelection.invalid.length > 0 &&
              `（有效 ${candidates.length} 款，失效 ${manualSelection.invalid.length} 款）`}
          </p>

          {!clearanceMode && (
            <details className="f-candidates">
              <summary>查看品类与材质章节</summary>
              <div className="f-material-counts">
                {MATERIALS.map((m: any) => (
                  <span key={m.key}>
                    {m.zh}：<strong>{candidates.filter((p: any) => p.material === m.key).length}</strong> 款
                  </span>
                ))}
              </div>
              <div className="f-chapters">
                {plans.map(({ category, chapters }: any) => (
                  <section key={category.key}>
                    <h3>{category.zh}</h3>
                    {chapters.map((c: any, i: number) => (
                      <div key={c.material.key}>
                        <strong>
                          {String(i + 1).padStart(2, "0")}　{c.material.en}
                        </strong>
                        <span>
                          {c.items.length} 款 · 正常四款布局约 {c.pages.length} 页
                        </span>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            </details>
          )}

          <details className="f-candidates">
            <summary>查看候选产品清单（{candidates.length} 款）</summary>
            <div className="f-table-wrap">
              <table className="f-table">
                <thead>
                  <tr>
                    <th>主图 / 货号</th>
                    <th>品类</th>
                    <th>材质</th>
                    <th>款式适用</th>
                    <th>全部规格 / 导出报价</th>
                  </tr>
                </thead>
                <tbody>
                  {(clearanceMode ? candidates : plans.flatMap(({ chapters }: any) => chapters.flatMap((c: any) => c.items))).map((p: any) => (
                    <tr key={p.id}>
                      <td>
                        <div className="f-product">
                          <ProductImage src={p.mainImage} label={isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry)} />
                          <strong>{isClearanceProduct(p) ? p.sku : factoryProductLabel(p, registry)}</strong>
                        </div>
                      </td>
                      <td>{isClearanceProduct(p) ? CLEARANCE_CATEGORY.zh : labelOf(FACTORY_CATEGORIES, p.category)}</td>
                      <td>{isClearanceProduct(p) ? "现货尾货" : labelOf(MATERIALS, p.material)}</td>
                      <td>{labelOf(FACTORY_GENDERS, factoryGender(p))}</td>
                      <td>
                        <VariantQuotes p={p} plan={currencySelection.plan} copy={copyOrderCode} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          {(issues.errors.length > 0 || issues.warnings.length > 0) && (
            <div className="f-preflight">
              <h3>出册资料检查</h3>
              {issues.errors.map((x, i) => (
                <p key={"e" + i} className="text-red-700">
                  {x.sku}：{x.message}
                </p>
              ))}
              {issues.warnings.map((x, i) => (
                <p key={"w" + i}>
                  {x.sku}：{x.message}
                </p>
              ))}
              {issues.warnings.length > 0 && (
                <label>
                  <input type="checkbox" disabled={busy} checked={omissions} onChange={(e) => setOmissions(e.target.checked)} />{" "}
                  我确认省略未填写完整的尺寸／颜色词条（适用于本次导出）
                </label>
              )}
            </div>
          )}

          {!clearanceMode && (
            <>
              <div className="f-watermark-row">
                <label className="f-field">
                  PDF 客户专属水印（选填，防同行转发；留空则导出原版 PDF）
                  <input
                    type="text"
                    maxLength={80}
                    disabled={busy}
                    placeholder="例如：Lagos Ahmed · 2026-12-12"
                    value={pdfWatermark}
                    onChange={(e) => {
                      setPdfWatermark(e.target.value);
                      clearPdf();
                    }}
                  />
                </label>
              </div>
              <div className="f-actions">
                <button className="f-button" disabled={busy || !preview} onClick={() => preview?.forEach(downloadPdfFile)}>
                  <Download size={16} />
                  下载当前预览
                </button>
                <button
                  className="f-button"
                  disabled={
                    busy ||
                    !!selection.error ||
                    (customSelection && (!candidates.length || !!issues.errors.length || (!!issues.warnings.length && !omissions)))
                  }
                  onClick={() => {
                    if (customSelection) {
                      void makePdf(true);
                      return;
                    }
                    const allow = filters.category ? false : omissions;
                    if (filters.category) changeFilters({ ...filters, category: "", priceMode: "uniform" });
                    void makePdf(true, "", allow);
                  }}
                >
                  {customSelection
                    ? `导出自选 ${exportIds.length} 款`
                    : `${perCategoryPrices ? "导出当前组合" : combining ? "合并全部品类导出" : "全部品类导出"} · 保留价格/材质/款式`}
                </button>
              </div>
            </>
          )}
        </div>

        {preview && (
          <div className="f-pdf-files">
            {preview.map((pdf) => (
              <div className="f-panel f-preview" key={pdf.category}>
                <div className="f-actions">
                  <a href={pdf.url} target="_blank" rel="noreferrer">
                    {catalogLabel(pdf.category)} · {pdf.fileName}
                  </a>
                  <button className="f-button" onClick={() => downloadPdfFile(pdf)}>
                    {pdf.category === "combined" ? "下载合并手册" : "下载此品类"}
                  </button>
                </div>
                {pdf.currencyPlan && <CurrencyPlanSummary plan={pdf.currencyPlan} />}
                <iframe title={`实际生成的产品 PDF · ${catalogLabel(pdf.category)}`} src={pdf.url} />
              </div>
            ))}
          </div>
        )}

        <CatalogInquiriesPanel
          inquiries={inquiries}
          busy={busy}
          onRefresh={refreshInquiries}
          onNotice={setNotice}
          onError={setError}
        />

        <CatalogSharesPanel
          shares={shares}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          busy={busy}
          onRefresh={refreshShares}
          onNotice={setNotice}
          onError={setError}
        />

        <CatalogShareModal
          key={shareCustomer?.id || "no-customer"}
          customer={shareCustomer}
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          currentPayload={currentCatalogPresetPayload}
          matchedCount={candidates.length}
          activePresetId={activePresetId}
          publicOrigin={publicOrigin}
          whatsappChannels={savedWhatsAppChannels}
          copyWaCode={activeCopyWaCode}
          onCopyWaCode={changeCopyWaCode}
          onCreated={refreshShares}
          onNotice={setNotice}
          onError={setError}
        />

        {orderOpen && orderConfig && (
          <FactoryOrderEditor
            products={products}
            candidates={candidates}
            registry={registry}
            config={orderConfig}
            busy={busy}
            onSave={saveOrder}
            onReload={reloadOrder}
            onClose={() => setOrderOpen(false)}
            onDirty={setOrderDirty}
          />
        )}

        {selectionOpen && (
          <FactorySelectionDialog
            entries={selectionEntries}
            registry={registry}
            busy={busy}
            error={error}
            onRemove={updateExportIds}
            onClear={clearExportIds}
            onRefresh={refreshSelection}
            onClose={() => setSelectionOpen(false)}
            onContinue={() => {
              setSelectionOpen(false);
              router.push("/catalog/products?pick=1");
            }}
            onCatalog={() => {
              setSelectionOpen(false);
              changeExportSource("selected");
            }}
          />
        )}
      </div>
    </ProductImagePreviewProvider>
  );
}
