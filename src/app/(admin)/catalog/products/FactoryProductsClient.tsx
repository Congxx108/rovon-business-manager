"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Package, Pencil, Plus, Search, Tag, Trash2, X } from "lucide-react";
import { normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import {
  collectCatalogTags,
  defaultFactoryFilters,
  FACTORY_GENDERS,
  factoryFilterSummary,
  factoryGender,
  filterFactoryProducts,
  isFactoryProduct,
  MAX_TAG_LENGTH,
  minimumPrice,
  normalizeFactoryFilters,
  productTags,
  selectCatalogProducts,
  sortFactoryProductsForCatalog,
  usd,
} from "@/lib/catalog/factoryCatalog";
import {
  inspectFactorySelection,
  selectionProblem,
} from "@/lib/catalog/factorySelection";
import { factoryProductLabel, requestedFactoryVariant } from "@/lib/catalog/factorySku";
import { taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import FactoryDeleteDialog from "../FactoryDeleteDialog";
import FactoryFilters from "../FactoryFilters";
import FactoryProductEditor from "../FactoryProductEditor";
import FactorySelectionDialog from "../FactorySelectionDialog";
import ProductImage, { ProductImagePreviewProvider } from "../ProductImage";
import {
  catalogApi,
  jsonBody,
  useBeforeUnloadGuard,
  useCatalogUser,
  useFactoryProductEditor,
  useFactorySelectionStorage,
} from "../catalog-client-helpers";

const labelOf = (list: Array<{ key: string; zh: string }>, key: string) =>
  list.find((x) => x.key === key)?.zh || key;

function safeUsd(value: number, rate: number) {
  try {
    return usd(value, rate);
  } catch {
    return "汇率无效";
  }
}

function PriceCell({ p, rate, search, registry }: { p: any; rate: number; search: string; registry: any }) {
  const selected = requestedFactoryVariant(p, search, registry);
  const price = selected ? Number(selected.priceCny) : minimumPrice(p);
  const from = !selected && p.variants.length === 2;
  if (!Number.isFinite(price) || price <= 0) return <span className="text-slate-400">价格待填写</span>;
  return (
    <div>
      <strong>
        CNY {price.toFixed(2)}
        {from ? " 起" : ""}
      </strong>
      <small className="block text-slate-500">
        USD {safeUsd(price, rate)}
        {from ? " 起 · 双规格" : " / pc"}
        {selected && ` · ${selected.name}`}
      </small>
    </div>
  );
}

export function FactoryProductsClient({
  userId,
  initialProducts,
  initialRawSettings,
  initialTaxonomy,
  initialOrder,
  initialPicking = false,
}: {
  userId: string;
  initialProducts: any[];
  initialRawSettings: any;
  initialTaxonomy: any;
  initialOrder: any;
  initialPicking?: boolean;
}) {
  useCatalogUser(userId);
  const router = useRouter();
  const initialSettings = useMemo(
    () => (initialRawSettings && initialTaxonomy ? normalizeAppearance({ ...initialRawSettings, registry: initialTaxonomy.registry }) : null),
    [initialRawSettings, initialTaxonomy],
  );
  const [products, setProducts] = useState<any[]>(initialProducts);
  const [settings] = useState<any>(initialSettings);
  const [orderConfig] = useState<any>(initialOrder);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState<any>(() => ({
    ...defaultFactoryFilters(initialSettings || undefined),
    search: "",
    status: "listed",
  }));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState("");
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [bulkAddTags, setBulkAddTags] = useState<string[]>([]);
  const [bulkRemoveTags, setBulkRemoveTags] = useState<string[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<any[] | null>(null);
  const [deleteProgress, setDeleteProgress] = useState("");
  const { exportIds, setExportIds, clearExportIds, storageError: selectionStorageError } = useFactorySelectionStorage(userId);
  const [libraryPicking, setLibraryPicking] = useState(initialPicking);
  const [selectionOpen, setSelectionOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const registry = useMemo(() => taxonomyOf(settings), [settings]);
  const catalogSource = useMemo(() => ({ ...registry, catalogOrder: orderConfig }), [registry, orderConfig]);
  const { categories: FACTORY_CATEGORIES, materials: MATERIALS } = registry;
  const exportSet = useMemo(() => new Set(exportIds), [exportIds]);

  const editor = useFactoryProductEditor({
    registry,
    busyRef,
    setBusy,
    setProducts,
    setNotice,
    setError,
  });

  useBeforeUnloadGuard(editor.dirty || busy);

  function updateFilters(next: any) {
    setShown(40);
    setFilters(next);
    setSelectedIds([]);
  }

  const factoryProducts = useMemo(() => products.filter(isFactoryProduct), [products]);
  const orderedProducts = useMemo(() => sortFactoryProductsForCatalog(factoryProducts, catalogSource), [factoryProducts, catalogSource]);
  const availableTags = useMemo(() => collectCatalogTags(factoryProducts), [factoryProducts]);

  const filteredSelection = useMemo(() => {
    try {
      const normalized = normalizeFactoryFilters(filters, registry);
      const candidates = selectCatalogProducts(products, normalized, registry);
      const groups = FACTORY_CATEGORIES.map((category: any) => ({
        category,
        items: candidates.filter((p: any) => p.category === category.key),
      })).filter((g: any) => g.items.length);
      return {
        normalized,
        candidates,
        categoryCounts: Object.fromEntries(groups.map((g: any) => [g.category.key, g.items.length])),
        summary: factoryFilterSummary(normalized, registry),
        error: "",
      };
    } catch (e) {
      return {
        normalized: defaultFactoryFilters(registry),
        candidates: [],
        categoryCounts: {},
        summary: "",
        error: e instanceof Error ? e.message : "筛选条件无效",
      };
    }
  }, [products, registry, FACTORY_CATEGORIES, filters]);

  const visible = useMemo(() => {
    if (filteredSelection.error) return [];
    const matched = filterFactoryProducts(
      orderedProducts,
      { ...filteredSelection.normalized, businessLine: "factory", search: filters.search, status: filters.status },
      registry,
    );
    if (!tagFilter) return matched;
    return matched.filter((p: any) => productTags(p).includes(tagFilter));
  }, [orderedProducts, registry, filteredSelection, filters.search, filters.status, tagFilter]);

  const [shown, setShown] = useState(40);
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const target = more.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setShown(n => n + 40);
    }, { rootMargin: "600px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [shown, visible.length]);

  const pickableVisible = useMemo(() => visible.filter((p: any) => !selectionProblem(p, registry)), [visible, registry]);
  const allVisiblePicked = pickableVisible.length > 0 && pickableVisible.every((p: any) => exportSet.has(p.id));
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedProducts = useMemo(() => visible.filter((p: any) => selectedSet.has(p.id)), [visible, selectedSet]);
  const selectedExistingTags = useMemo(() => collectCatalogTags(selectedProducts), [selectedProducts]);
  const allVisibleSelected = visible.length > 0 && selectedProducts.length === visible.length;

  function openBulkTagDialog() {
    setBulkTagInput("");
    setBulkAddTags([]);
    setBulkRemoveTags([]);
    setBulkTagOpen(true);
  }

  function appendBulkTagInput(raw: string) {
    const pieces = raw
      .split(/[,，、\n]/)
      .map((s) => s.replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH))
      .filter(Boolean);
    if (!pieces.length) return;
    setBulkAddTags((prev) => [...new Set([...prev, ...pieces])]);
    setBulkRemoveTags((prev) => prev.filter((t) => !pieces.includes(t)));
    setBulkTagInput("");
  }

  async function submitBulkTags() {
    if (busyRef.current || !selectedProducts.length) return;
    const pendingInput = bulkTagInput
      .split(/[,，、\n]/)
      .map((s) => s.replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH))
      .filter(Boolean);
    const addTags = [...new Set([...bulkAddTags, ...pendingInput])];
    const removeTags = bulkRemoveTags.filter((t) => !addTags.includes(t));
    if (!addTags.length && !removeTags.length) {
      setError("请至少添加一个标签或选择一个要移除的标签。");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await catalogApi(
        "/api/catalog/factory/products",
        jsonBody("PATCH", {
          action: "tags",
          ids: selectedProducts.map((p: any) => p.id),
          addTags,
          removeTags,
        }),
      );
      const updatedById = new Map<string, any>((res.products || []).map((p: any) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedById.get(p.id) || p));
      setBulkTagOpen(false);
      setNotice(`已批量更新 ${res.updatedCount || updatedById.size} 款产品的商业标签。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "批量打标失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const manualSelection = useMemo(() => inspectFactorySelection(products, exportIds, registry), [products, exportIds, registry]);
  const selectionEntries = useMemo(() => {
    if (!selectionOpen || manualSelection.entries.length < 2) return manualSelection.entries;
    const ranks = new Map(sortFactoryProductsForCatalog(products, catalogSource).map((p: any, i: number) => [p.id, i]));
    return [...manualSelection.entries].sort(
      (a: any, b: any) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity),
    );
  }, [manualSelection, products, catalogSource, selectionOpen]);

  function updateExportIds(ids: string[], add = false) {
    if (busyRef.current) return;
    const removing = new Set(ids);
    const next = add ? [...new Set([...exportIds, ...ids])] : exportIds.filter((id) => !removing.has(id));
    setExportIds(next);
    setNotice("");
    setError("");
  }

  async function refreshProducts() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      setProducts(await catalogApi("/api/catalog/factory/products?businessLine=all"));
      setNotice("已刷新产品状态。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "刷新失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function toggleListed(p: any) {
    setBusy(true);
    setError("");
    try {
      const updated = await catalogApi(`/api/catalog/factory/products/${p.id}`, jsonBody("PATCH", { action: "status", listed: !p.listed, updatedAt: p.updatedAt }));
      setProducts((items) => items.map((x) => (x.id === p.id ? updated : x)));
      setNotice(`${p.sku || p.title || "未完成款式"} 已${updated.listed ? "上架" : "下架"}，资料仍保留。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function toggleBestSeller(p: any) {
    setBusy(true);
    setError("");
    try {
      const updated = await catalogApi(`/api/catalog/factory/products/${p.id}`, jsonBody("PATCH", { action: "bestseller", isBestSeller: !p.isBestSeller, updatedAt: p.updatedAt }));
      setProducts((items) => items.map((x) => (x.id === p.id ? updated : x)));
      setNotice(`${factoryProductLabel(p, registry) || p.title || "该款式"} 已${updated.isBestSeller ? "设为 Best Seller" : "取消 Best Seller"}。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function askDelete(items: any[]) {
    if (busyRef.current || !items.length) return;
    setError("");
    setNotice("");
    setDeleteTargets(items.map((p) => ({ ...p })));
    setDeleteProgress("");
  }

  async function confirmDelete() {
    if (busyRef.current || !deleteTargets?.length) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const deleted: string[] = [];
    const failed: any[] = [];
    try {
      for (let i = 0; i < deleteTargets.length; i += 5) {
        setDeleteProgress(`正在处理 ${i + 1}–${Math.min(i + 5, deleteTargets.length)} / ${deleteTargets.length} 款…`);
        const result = await catalogApi(
          "/api/catalog/factory/products",
          jsonBody("DELETE", { items: deleteTargets.slice(i, i + 5).map((p) => ({ id: p.id, updatedAt: p.updatedAt })) }),
        );
        deleted.push(...result.deleted);
        failed.push(...result.failed);
        const done = new Set(result.deleted);
        setProducts((items) => items.filter((p) => !done.has(p.id)));
      }
    } catch (e) {
      setError(`请求中断：${e instanceof Error ? e.message : "网络错误"} 请刷新列表核对，仍保留的款式可重试删除。`);
    } finally {
      try {
        setProducts(await catalogApi("/api/catalog/factory/products?businessLine=all"));
      } catch {
        setError((prev) => `${prev ? prev + " " : ""}列表刷新失败，请刷新页面核对删除结果。`);
      }
      setSelectedIds(failed.map((p) => p.id));
      setDeleteTargets(null);
      setNotice(`已永久删除 ${deleted.length} 款${failed.length ? `；${failed.length} 款未完成，可选中重试` : ""}。`);
      if (failed.length) {
        setError((prev) => `${prev ? prev + " " : ""}${failed.map((p) => `${factoryProductLabel(p, registry)}：${p.message}`).join("；")}`);
      }
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (!settings) {
    return (
      <div className="factory-app">
        <p role="alert" className="f-alert">
          暂时无法加载工厂产品库配置，请刷新重试。
        </p>
      </div>
    );
  }

  async function handleExportCsv() {
    if (exportingCsv || busy) return;
    setExportingCsv(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/catalog/factory/products/export", { cache: "no-store" });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || "导出款式表格失败，请稍后重试。");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `rovon-factory-products-${new Date().toISOString().slice(0, 10)}.csv`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`已导出 ${factoryProducts.length} 款工厂产品表格（${filename}）。`);
    } catch (e: any) {
      setError(e?.message || "导出款式表格失败，请稍后重试。");
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <ProductImagePreviewProvider enabled={!busy && !editor.draft && !deleteTargets && !selectionOpen} scope="library">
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
        {selectionStorageError && (
          <p className="f-alert" role="alert">
            浏览器暂时无法保存自选清单，本次选款仍可导出；刷新页面可能丢失。
          </p>
        )}
        {busy && (
          <div role="status" className="f-progress">
            <Loader2 size={16} className="animate-spin" />
            正在保存／处理图片…
          </div>
        )}

        <div className="f-title">
          <div>
            <p>FACTORY COLLECTION</p>
            <h1>工厂产品库</h1>
            <span>一款一个固定货号，长期维护规格与报价。</span>
          </div>
          <div className="f-actions">
            <button
              className="f-button"
              onClick={handleExportCsv}
              disabled={busy || exportingCsv || !factoryProducts.length}
              title="导出全部工厂产品纯文字字段表格（不含图片）"
            >
              {exportingCsv ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              {exportingCsv ? "正在导出…" : "导出表格"}
            </button>
            <button
              className="f-button"
              aria-pressed={libraryPicking}
              onClick={() => {
                if (libraryPicking) setLibraryPicking(false);
                else {
                  setLibraryPicking(true);
                  setSelectedIds([]);
                }
              }}
              disabled={busy}
            >
              {libraryPicking ? "返回产品管理" : "自选出册"}
            </button>
            <button className="f-button primary" onClick={() => editor.openEditor()} disabled={busy}>
              <Plus size={17} />
              新增产品
            </button>
          </div>
        </div>

        {(libraryPicking || exportIds.length > 0) && (
          <div className="f-panel f-selection-bar" aria-label="自选出册操作栏">
            <div aria-live="polite">
              <strong>已选 {exportIds.length} 款</strong>
              <span>
                涉及 {new Set(manualSelection.items.map((p: any) => p.category)).size} 个品类、
                {new Set(manualSelection.items.map((p: any) => p.material)).size} 种材质
                {manualSelection.invalid.length > 0 && ` · ${manualSelection.invalid.length} 款失效`}
              </span>
            </div>
            <div className="f-actions">
              <button className="f-button" disabled={busy} onClick={() => setSelectionOpen(true)}>
                查看已选清单
              </button>
              <button
                className="f-button primary"
                disabled={busy || !exportIds.length}
                onClick={() => router.push("/catalog/shares?source=selected")}
              >
                去生成手册
              </button>
            </div>
            {libraryPicking && <p className="f-help">逐款勾选加入出册清单；切换筛选或搜索会保留已选产品，数量不限。</p>}
          </div>
        )}

        <div className="f-panel f-section f-library-filters">
          <FactoryFilters
            registry={registry}
            value={filters}
            onChange={(next: any) => {
              if (!busyRef.current) {
                updateFilters(next);
                setNotice("");
                setError("");
              }
            }}
            disabled={busy}
            error={filteredSelection.error}
            summary={filteredSelection.summary}
            categoryCounts={filteredSelection.categoryCounts}
          />
          <div className="f-filters f-management-filters">
            <label className="f-search">
              <Search size={17} />
              <input
                aria-label="搜索货号或名称"
                disabled={busy}
                placeholder="搜索货号 / 产品名称"
                value={filters.search}
                onChange={(e) => updateFilters({ ...filters, search: e.target.value })}
              />
            </label>
            <label className="f-field">
              目录状态
              <select
                disabled={busy}
                value={filters.status}
                onChange={(e) => updateFilters({ ...filters, status: e.target.value })}
              >
                <option value="listed">已上架</option>
                <option value="unlisted">未上架</option>
                <option value="all">全部状态</option>
              </select>
            </label>
            {availableTags.length > 0 && (
              <label className="f-field">
                商业标签
                <select
                  disabled={busy}
                  value={tagFilter}
                  onChange={(e) => {
                    setTagFilter(e.target.value);
                    setShown(40);
                    setSelectedIds([]);
                  }}
                >
                  <option value="">全部标签</option>
                  {availableTags.map((item) => (
                    <option key={item.tag} value={item.tag}>
                      {item.tag} ({item.count})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              className="f-button"
              disabled={busy}
              onClick={() => {
                setTagFilter("");
                updateFilters({ ...filters, search: "", status: "all" });
              }}
            >
              清除搜索和状态
            </button>
          </div>
          <div className="f-library-results">
            <p className="f-result">
              工厂产品总数 <strong>{factoryProducts.length}</strong> 款 · 已上架{" "}
              {factoryProducts.filter((p) => p.listed && !p.deletionPending).length} · 未上架{" "}
              {factoryProducts.filter((p) => !p.listed && !p.deletionPending).length}
              {factoryProducts.some((p) => p.deletionPending) &&
                ` · 待完成删除 ${factoryProducts.filter((p) => p.deletionPending).length}`}
              ；管理查询找到 <strong>{visible.length}</strong> 款；当前组合筛选匹配已上架{" "}
              <strong>{filteredSelection.candidates.length}</strong> 款。
            </p>
            {!libraryPicking && (
              <button
                className="f-button"
                disabled={busy || !!filteredSelection.error}
                onClick={() => router.push("/catalog/shares")}
              >
                前往在线画册与分享（{filteredSelection.candidates.length} 款已上架）
              </button>
            )}
          </div>
        </div>

        <div className="f-panel">
          {libraryPicking ? (
            <div className="f-bulk-actions" aria-label="自选出册选款操作">
              <label>
                <input
                  type="checkbox"
                  aria-label="将当前结果全部加入出册清单"
                  checked={allVisiblePicked}
                  disabled={busy || !pickableVisible.length}
                  onChange={(e) => updateExportIds(pickableVisible.map((p: any) => p.id), e.target.checked)}
                />
                当前结果全部加入
              </label>
              <span>
                本次可选 {pickableVisible.length} 款 · 已选清单共 {exportIds.length} 款
              </span>
              <button
                className="f-button"
                disabled={busy || !visible.some((p: any) => exportSet.has(p.id))}
                onClick={() => updateExportIds(visible.map((p: any) => p.id))}
              >
                移除当前结果
              </button>
              <button className="f-button" disabled={busy || !exportIds.length} onClick={clearExportIds}>
                清空出册清单
              </button>
            </div>
          ) : (
            <div className="f-bulk-actions">
              <label>
                <input
                  type="checkbox"
                  aria-label="全选当前筛选结果"
                  checked={allVisibleSelected}
                  ref={(node) => {
                    if (node) node.indeterminate = selectedProducts.length > 0 && !allVisibleSelected;
                  }}
                  disabled={busy || !visible.length}
                  onChange={(e) => setSelectedIds(e.target.checked ? visible.map((p: any) => p.id) : [])}
                />
                全选当前筛选结果
              </label>
              <span>已选 {selectedProducts.length} 款</span>
              <button className="f-button" disabled={busy || !selectedProducts.length} onClick={openBulkTagDialog}>
                <Tag size={14} />
                批量打标签
              </button>
              <button className="f-button danger" disabled={busy || !selectedProducts.length} onClick={() => askDelete(selectedProducts)}>
                <Trash2 size={15} />
                批量删除
              </button>
              <button className="f-button" disabled={busy || !selectedProducts.length} onClick={() => setSelectedIds([])}>
                取消选择
              </button>
            </div>
          )}

          <div className="f-table-wrap">
            <table className="f-table">
              <thead>
                <tr>
                  <th>{libraryPicking ? "加入出册" : "选择"}</th>
                  <th>主图 / 真实货号</th>
                  <th>品类</th>
                  <th>材质</th>
                  <th>款式适用</th>
                  <th>人民币 / 美元</th>
                  <th>目录状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, shown).map((p: any) => (
                  <tr key={p.id}>
                    <td>
                      {libraryPicking ? (
                        <input
                          type="checkbox"
                          aria-label={`加入出册清单 ${p.numbered ? factoryProductLabel(p, registry) : p.sku || p.id}`}
                          title={selectionProblem(p, registry) || "加入自选出册清单"}
                          checked={exportSet.has(p.id)}
                          disabled={busy || (!exportSet.has(p.id) && !!selectionProblem(p, registry))}
                          onChange={(e) => updateExportIds([p.id], e.target.checked)}
                        />
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`选择产品 ${p.numbered ? factoryProductLabel(p, registry) : p.sku || p.id}`}
                          checked={selectedSet.has(p.id)}
                          disabled={busy}
                          onChange={(e) =>
                            setSelectedIds((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id)))
                          }
                        />
                      )}
                    </td>
                    <td>
                      <div className="f-product">
                        {!p.deletionPending && <ProductImage src={p.mainImage} label={factoryProductLabel(p, registry)} />}
                        <div>
                          <strong>
                            {factoryProductLabel(p, registry)}
                            {p.isBestSeller && (
                              <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold tracking-wide text-amber-900">
                                Best Seller
                              </span>
                            )}
                          </strong>
                          <small>
                            {p.numbered
                              ? p.title || (p.variants.length === 2 ? "双规格" : "单规格")
                              : [p.sku && p.title, "待发号"].filter(Boolean).join(" · ")}
                          </small>
                          {productTags(p).length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {productTags(p).map((tag: string) => (
                                <span
                                  key={tag}
                                  className="inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800 border border-indigo-200/70"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>{labelOf(FACTORY_CATEGORIES, p.category)}</td>
                    <td>{labelOf(MATERIALS, p.material)}</td>
                    <td>{labelOf(FACTORY_GENDERS, factoryGender(p))}</td>
                    <td>
                      <PriceCell p={p} rate={settings.exchangeRate} search={filters.search} registry={registry} />
                    </td>
                    <td>
                      <span className={p.listed && !p.deletionPending ? "f-badge" : "f-badge off"}>
                        {p.deletionPending ? "待完成删除" : p.listed ? "已上架" : "未上架"}
                      </span>
                    </td>
                    <td>
                      <div className="f-actions">
                        <button className="f-button" onClick={() => editor.openEditor(p)} disabled={busy || p.deletionPending}>
                          <Pencil size={14} />
                          编辑
                        </button>
                        <button className="f-button" onClick={() => toggleListed(p)} disabled={busy || p.deletionPending}>
                          {p.listed ? "下架" : "上架"}
                        </button>
                        <button className="f-button" onClick={() => toggleBestSeller(p)} disabled={busy || p.deletionPending}>
                          {p.isBestSeller ? "取消主推" : "设为主推"}
                        </button>
                        {!libraryPicking && (
                          <button className="f-button danger" onClick={() => askDelete([p])} disabled={busy}>
                            <Trash2 size={14} />
                            {p.deletionPending ? "重试删除" : "删除"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length > shown && (
              <button type="button" className="f-button my-3" ref={more} onClick={() => setShown(n => n + 40)}>
                加载更多（已显示 {shown} / {visible.length} 款）
              </button>
            )}
            {!visible.length && (
              <div className="f-empty">
                <Package size={30} />
                <h3>当前筛选没有产品</h3>
                <p>新增真实款式，或切换状态查看未上架产品。</p>
              </div>
            )}
          </div>
        </div>

        {editor.draft && (
          <FactoryProductEditor
            draft={editor.draft}
            creatingProduct={editor.creatingProduct}
            settings={settings}
            existingTags={availableTags}
            dirty={editor.dirty}
            busy={busy}
            error={error}
            editorRef={editor.editorRef}
            closeEditor={editor.closeEditor}
            change={editor.change}
            variant={editor.variant}
            upload={editor.uploadProductImages}
            save={editor.save}
            moveColor={editor.moveColor}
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
            onRefresh={refreshProducts}
            onClose={() => setSelectionOpen(false)}
            onContinue={() => {
              setSelectionOpen(false);
              setLibraryPicking(true);
            }}
            onCatalog={() => {
              setSelectionOpen(false);
              router.push("/catalog/shares?source=selected");
            }}
          />
        )}
        {bulkTagOpen && (
          <div className="f-overlay" onClick={() => !busy && setBulkTagOpen(false)}>
            <div className="f-panel f-section w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
              <div className="f-modal-head">
                <h2>
                  <span className="f-heading-icon">
                    <Tag size={15} />
                  </span>
                  批量管理商业标签（已选 {selectedProducts.length} 款）
                </h2>
                <button type="button" className="f-button f-button-sm" disabled={busy} onClick={() => setBulkTagOpen(false)}>
                  <X size={14} />
                  关闭
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <span className="block text-xs font-semibold text-slate-800">批量添加标签</span>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      maxLength={MAX_TAG_LENGTH * 2}
                      placeholder="输入标签后按回车，如：非洲跑量、广交会新品"
                      value={bulkTagInput}
                      onChange={(e) => setBulkTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          appendBulkTagInput(bulkTagInput);
                        }
                      }}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                    />
                    <button
                      type="button"
                      className="f-button f-button-sm"
                      disabled={!bulkTagInput.trim()}
                      onClick={() => appendBulkTagInput(bulkTagInput)}
                    >
                      <Plus size={13} />
                      添加
                    </button>
                  </div>

                  {bulkAddTags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {bulkAddTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-900"
                        >
                          + {tag}
                          <button
                            type="button"
                            onClick={() => setBulkAddTags((prev) => prev.filter((t) => t !== tag))}
                            className="text-indigo-500 hover:text-indigo-900"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {availableTags.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">快捷点选：</span>
                      {availableTags.slice(0, 20).map((item) => {
                        const chosen = bulkAddTags.includes(item.tag);
                        return (
                          <button
                            key={item.tag}
                            type="button"
                            onClick={() =>
                              setBulkAddTags((prev) =>
                                prev.includes(item.tag) ? prev.filter((t) => t !== item.tag) : [...prev, item.tag],
                              )
                            }
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                              chosen
                                ? "border-[#0f274a] bg-[#0f274a] text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300"
                            }`}
                          >
                            {item.tag}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedExistingTags.length > 0 && (
                  <div className="border-t border-slate-100 pt-3">
                    <span className="block text-xs font-semibold text-slate-800">批量移除标签（点击标记为移除）</span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedExistingTags.map((item) => {
                        const marked = bulkRemoveTags.includes(item.tag);
                        return (
                          <button
                            key={item.tag}
                            type="button"
                            onClick={() =>
                              setBulkRemoveTags((prev) =>
                                prev.includes(item.tag) ? prev.filter((t) => t !== item.tag) : [...prev, item.tag],
                              )
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                              marked
                                ? "border-rose-300 bg-rose-50 text-rose-800 line-through"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-200"
                            }`}
                          >
                            {item.tag}
                            <span className="text-[10px] opacity-70 tabular-nums">({item.count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <button type="button" className="f-button f-button-sm" disabled={busy} onClick={() => setBulkTagOpen(false)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="f-button primary f-button-sm"
                    disabled={busy || (!bulkAddTags.length && !bulkTagInput.trim() && !bulkRemoveTags.length)}
                    onClick={submitBulkTags}
                  >
                    {busy ? "正在保存…" : `确认应用到 ${selectedProducts.length} 款`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {deleteTargets && (
          <FactoryDeleteDialog
            products={deleteTargets}
            registry={registry}
            busy={busy}
            progress={deleteProgress}
            cancel={() => setDeleteTargets(null)}
            confirm={confirmDelete}
          />
        )}
      </div>
    </ProductImagePreviewProvider>
  );
}
