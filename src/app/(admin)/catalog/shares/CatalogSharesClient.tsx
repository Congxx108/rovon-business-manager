"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ArrowUpDown,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Inbox,
  Link2,
  Loader2,
  Lock,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { normalizeAppearance } from "@/lib/catalog/factoryAppearance";
import { defaultV2Filters, isV2Filters } from "@/lib/catalog/factoryCatalog";
import { DEFAULT_CURRENCY_SELECTION } from "@/lib/catalog/factoryCurrencies";
import { taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import { appendWhatsAppParam } from "@/lib/catalog/whatsappChannels";
import { CatalogInquiriesPanel, type CatalogInquiryRecord } from "../CatalogInquiriesPanel";
import { ProductImagePreviewProvider } from "../ProductImage";
import {
  catalogApi,
  jsonBody,
  useBeforeUnloadGuard,
  useCatalogUser,
  useCopyWaCode,
  useFactorySelectionStorage,
} from "../catalog-client-helpers";
import { CatalogEditorDrawer, type CatalogDraftPayload } from "./CatalogEditorDrawer";
import { CustomerShareDrawer, WhatsAppChannelBar } from "./CustomerShareDrawer";
import { PdfExportDrawer } from "./PdfExportDrawer";
import {
  buildCustomerMessage,
  buildShareUrl,
  formatDateTime,
  resolveCatalogScopePreview,
  sortOptionLabel,
  toV2Draft,
} from "./catalog-share-utils";

const FactoryOrderEditor = dynamic(() => import("../FactoryOrderEditor"), {
  loading: () => (
    <div className="f-overlay">
      <p className="f-panel f-section">正在打开展厅排序…</p>
    </div>
  ),
});

type MainTab = "public" | "customer" | "inquiries";

const SHARE_STATUS_META: Record<string, { label: string; cls: string }> = {
  active: { label: "有效", cls: "f-badge" },
  revoked: { label: "已作废", cls: "f-badge f-badge-danger" },
  expired: { label: "已过期", cls: "f-badge f-badge-warning" },
  exhausted: { label: "次数用尽", cls: "f-badge off" },
  scope_unavailable: { label: "范围失效 · 请重建", cls: "f-badge f-badge-danger" },
};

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
    () =>
      initialRawSettings && initialTaxonomy
        ? normalizeAppearance({ ...initialRawSettings, registry: initialTaxonomy.registry })
        : null,
    [initialRawSettings, initialTaxonomy],
  );

  const [products, setProducts] = useState<any[]>(initialProducts);
  const [settings, setSettings] = useState<any>(initialSettings);
  const [orderConfig, setOrderConfig] = useState<any>(initialOrder);
  const [presets, setPresets] = useState<any[]>(initialPresets);
  const [shares, setShares] = useState<any[]>(initialShares);
  const [inquiries, setInquiries] = useState<CatalogInquiryRecord[]>(initialInquiries);

  const [activeTab, setActiveTab] = useState<MainTab>(() => {
    if (shareCustomer) return "customer";
    return "public";
  });

  const { exportIds, clearExportIds } = useFactorySelectionStorage(userId);
  const [pickedBannerDismissed, setPickedBannerDismissed] = useState(initialSource !== "selected");

  const { savedWhatsAppChannels, activeCopyWaCode, changeCopyWaCode } = useCopyWaCode(settings);
  const registry = useMemo(() => taxonomyOf(settings), [settings]);
  const catalogSource = useMemo(() => ({ ...registry, catalogOrder: orderConfig }), [registry, orderConfig]);

  // Global status banners
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  // Order editor
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderDirty, setOrderDirty] = useState(false);
  useBeforeUnloadGuard(orderDirty || busy);

  // Catalog Editor Drawer
  const [editorState, setEditorState] = useState<{
    open: boolean;
    mode: "public" | "scope-picker";
    targetCaller?: "customer" | "pdf";
    isPublished?: boolean;
    draft: CatalogDraftPayload;
  } | null>(null);

  // Customer Share Drawer
  const [customerDrawer, setCustomerDrawer] = useState<{
    open: boolean;
    presetId?: string;
    customScope: CatalogDraftPayload | null;
  }>({
    open: Boolean(shareCustomer),
    presetId: initialPresets[0]?.id,
    customScope: null,
  });

  // PDF Export Drawer
  const [pdfDrawer, setPdfDrawer] = useState<{
    open: boolean;
    presetId?: string;
    customScope: CatalogDraftPayload | null;
  }>({
    open: false,
    presetId: initialPresets[0]?.id,
    customScope: null,
  });

  // Open menu for preset card "..."
  const [openMenuId, setOpenMenuId] = useState<string>("");
  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = () => setOpenMenuId("");
    window.addEventListener("click", handleOutside);
    return () => window.removeEventListener("click", handleOutside);
  }, [openMenuId]);

  // Customer shares tab filters
  const [shareSearch, setShareSearch] = useState("");
  const [shareStatusFilter, setShareStatusFilter] = useState<"all" | "active" | "revoked" | "expired">("all");
  const [workingShareId, setWorkingShareId] = useState("");

  // Compute live preview info for every long-term catalog card
  const presetPreviews = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveCatalogScopePreview>>();
    for (const preset of presets) {
      map.set(
        preset.id,
        resolveCatalogScopePreview({
          products,
          source: preset.source === "selected" ? "selected" : "filters",
          filters: preset.filters || {},
          productIds: preset.productIds || [],
          currencies: preset.currencies || DEFAULT_CURRENCY_SELECTION,
          settings,
          registry,
          catalogSource,
        }),
      );
    }
    return map;
  }, [presets, products, settings, registry, catalogSource]);

  const inquiryCountByShareId = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inquiries) {
      if (row.shareId) map.set(row.shareId, (map.get(row.shareId) || 0) + 1);
    }
    return map;
  }, [inquiries]);

  const newInquiriesCount = useMemo(
    () => inquiries.filter((row) => row.status === "new").length,
    [inquiries],
  );

  const filteredShares = useMemo(() => {
    const q = shareSearch.trim().toLowerCase();
    return shares.filter((s) => {
      if (shareStatusFilter === "active" && s.status !== "active") return false;
      if (shareStatusFilter === "revoked" && s.status !== "revoked") return false;
      if (shareStatusFilter === "expired" && s.status !== "expired" && s.status !== "exhausted") return false;
      if (!q) return true;
      return `${s.customerLabel || ""} ${s.shortCode || ""} ${s.customerContact || ""} ${s.note || ""} ${s.title || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [shares, shareSearch, shareStatusFilter]);

  async function refreshPresets() {
    const data = await catalogApi("/api/catalog/factory/presets");
    setPresets(data.presets || []);
  }

  async function refreshShares() {
    const data = await catalogApi("/api/catalog/factory/shares");
    setShares(data.shares || []);
  }

  async function refreshInquiries() {
    const data = await catalogApi("/api/catalog/factory/inquiries");
    setInquiries(data.inquiries || []);
  }

  async function copyText(text: string, key: string, label: string) {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setNotice(`已复制${label}。`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 1800);
    } catch {
      setError("无法访问剪贴板，请手动复制。");
    }
  }

  function defaultDraft(line: "factory" | "clearance" = initialBusinessLine): CatalogDraftPayload {
    return {
      name: "",
      publicTitle: "ROVON Wholesale Catalog",
      description: "",
      source: "filters",
      filters: defaultV2Filters(line),
      productIds: [],
      currencies: DEFAULT_CURRENCY_SELECTION,
      exportMode: "separate",
      templateCategory: registry.categories[0]?.key || "travel",
    };
  }

  function draftFromPreset(preset: any, asCopy = false): CatalogDraftPayload {
    return {
      id: asCopy ? undefined : preset.id,
      name: asCopy ? `${preset.name}（副本）` : preset.name,
      publicTitle:
        preset.publication?.title ||
        (/^[\x20-\x7E]+$/.test(preset.name || "") ? preset.name : "ROVON Wholesale Catalog"),
      description: preset.description || "",
      source: preset.source === "selected" ? "selected" : "filters",
      filters: toV2Draft(preset.source === "selected" ? "selected" : "filters", preset.filters, registry),
      productIds: Array.isArray(preset.productIds) ? preset.productIds : [],
      currencies: preset.currencies || DEFAULT_CURRENCY_SELECTION,
      exportMode: preset.exportMode === "combined" ? "combined" : "separate",
      templateCategory: preset.templateCategory || registry.categories[0]?.key || "travel",
    };
  }

  function openNewPublicCatalog(seed?: Partial<CatalogDraftPayload>) {
    setEditorState({
      open: true,
      mode: "public",
      isPublished: false,
      draft: { ...defaultDraft(), ...seed },
    });
  }

  function openEditPublicCatalog(preset: any, asCopy = false) {
    setEditorState({
      open: true,
      mode: "public",
      isPublished: !asCopy && Boolean(preset.publication),
      draft: draftFromPreset(preset, asCopy),
    });
  }

  async function handleSavePublicCatalog(draft: CatalogDraftPayload, publishAfterSave: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const payload = {
        name: draft.name,
        description: draft.description,
        source: draft.source,
        filters: draft.filters,
        productIds: draft.productIds,
        currencies: draft.currencies,
        exportMode: draft.exportMode,
        templateCategory: draft.templateCategory,
      };
      const savedRes = draft.id
        ? await catalogApi(`/api/catalog/factory/presets/${draft.id}`, jsonBody("PATCH", payload))
        : await catalogApi("/api/catalog/factory/presets", jsonBody("POST", payload));
      const savedPreset = savedRes.preset;

      if (publishAfterSave) {
        await catalogApi(
          `/api/catalog/factory/presets/${savedPreset.id}/publication`,
          jsonBody("POST", {
            title: draft.publicTitle || "ROVON Wholesale Catalog",
            updatedAt: savedPreset.updatedAt,
          }),
        );
      }

      await refreshPresets();
      setEditorState(null);
      setActiveTab("public");
      setNotice(
        publishAfterSave
          ? draft.id
            ? `已保存并同步更新「${savedPreset.name}」线上长期链接。`
            : `已发布长期公开画册「${savedPreset.name}」，可直接复制链接发客。`
          : `已保存画册草稿「${savedPreset.name}」。`,
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function quickPublishDraft(preset: any) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const title =
        preset.publication?.title ||
        (/^[\x20-\x7E]+$/.test(preset.name || "") ? preset.name : "ROVON Wholesale Catalog");
      await catalogApi(
        `/api/catalog/factory/presets/${preset.id}/publication`,
        jsonBody("POST", { title, updatedAt: preset.updatedAt }),
      );
      await refreshPresets();
      setNotice(`已发布长期公开画册「${preset.name}」，可复制链接发给客户。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "发布失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function togglePublicationPaused(preset: any, paused: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await catalogApi(
        `/api/catalog/factory/presets/${preset.id}/publication`,
        jsonBody("PATCH", { paused }),
      );
      await refreshPresets();
      setNotice(paused ? `已暂停「${preset.name}」的公开链接（原地址保留，随时可恢复）。` : `已恢复「${preset.name}」的公开链接。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "状态更新失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function deleteDraftPreset(preset: any) {
    if (busyRef.current) return;
    if (!window.confirm(`确认删除画册草稿「${preset.name}」？`)) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await catalogApi(`/api/catalog/factory/presets/${preset.id}`, { method: "DELETE" });
      await refreshPresets();
      setNotice(`已删除「${preset.name}」。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function patchCustomerShare(share: any, body: Record<string, any>, successMsg: string) {
    if (workingShareId || busyRef.current) return;
    setWorkingShareId(share.id);
    setError("");
    try {
      await catalogApi(`/api/catalog/factory/shares/${share.id}`, jsonBody("PATCH", body));
      await refreshShares();
      setNotice(successMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setWorkingShareId("");
    }
  }

  async function removeCustomerShare(share: any) {
    if (workingShareId || busyRef.current) return;
    if (!window.confirm(`确认永久删除发给「${share.customerLabel}」的专属链接（#${share.shortCode}）及其浏览记录？`)) return;
    setWorkingShareId(share.id);
    setError("");
    try {
      await catalogApi(`/api/catalog/factory/shares/${share.id}`, { method: "DELETE" });
      await refreshShares();
      setNotice(`已删除「${share.customerLabel}」的专属链接。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setWorkingShareId("");
    }
  }

  async function saveOrder(changes: any, updatedAt: any) {
    if (busyRef.current) throw new Error("正在处理，请稍后再保存。");
    busyRef.current = true;
    setBusy(true);
    try {
      const saved = await catalogApi("/api/catalog/factory/catalog-order", jsonBody("PUT", { changes, updatedAt }));
      setOrderConfig(saved);
      setNotice("展厅与出册顺序已保存并同步。");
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

  const allOrderCandidates = products.filter((p) => p.listed && !p.deletionPending);

  return (
    <ProductImagePreviewProvider
      enabled={!busy && !orderOpen && !editorState?.open && !customerDrawer.open && !pdfDrawer.open}
      scope="catalog"
    >
      <div className="factory-app">
        {/* Global Alerts */}
        {error && (
          <div role="alert" className="f-alert">
            <span>{error}</span>
            <button aria-label="关闭错误" onClick={() => setError("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="f-notice flex items-center justify-between gap-3">
            <span>{notice}</span>
            <button aria-label="关闭提示" onClick={() => setNotice("")} className="text-emerald-700 hover:text-emerald-950">
              <X size={15} />
            </button>
          </div>
        )}
        {busy && (
          <div role="status" className="f-progress">
            <Loader2 size={16} className="animate-spin" />
            正在处理…
          </div>
        )}

        {/* Page Title & Clean Top Actions */}
        <div className="f-title">
          <div>
            <p>WHOLESALE CATALOG &amp; SHOWROOM</p>
            <h1>在线画册与分享</h1>
            <span>集中管理长期公开在线展厅、客户专属防扩散链接、展厅回流询盘及实体 PDF 导出。</span>
          </div>
          <div className="f-actions">
            <button
              type="button"
              className="f-button f-button-sm"
              disabled={busy || !orderConfig || !allOrderCandidates.length}
              onClick={() => setOrderOpen(true)}
            >
              <ArrowUpDown size={14} />
              调整展厅排序
            </button>
            <button
              type="button"
              className="f-button f-button-sm"
              disabled={busy}
              onClick={() => setPdfDrawer({ open: true, presetId: presets[0]?.id, customScope: null })}
            >
              <FileText size={14} />
              导出 PDF
            </button>
            <button
              type="button"
              className="f-button f-button-sm"
              disabled={busy}
              onClick={() => setCustomerDrawer({ open: true, presetId: presets[0]?.id, customScope: null })}
            >
              <Link2 size={14} />
              发客户专属链接
            </button>
            <button
              type="button"
              className="f-button primary f-button-sm"
              disabled={busy}
              onClick={() => openNewPublicCatalog()}
            >
              <Plus size={14} />
              新建长期画册
            </button>
          </div>
        </div>

        {/* Product Library Picked Banner (when jumping from /catalog/products?pick=1) */}
        {!pickedBannerDismissed && exportIds.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-xs">
            <div>
              <strong className="text-sm text-blue-950">已从产品库带入自选 {exportIds.length} 款产品</strong>
              <p className="mt-0.5 text-blue-800">可直接基于这批自选款式发送客户专属链接、存为长期画册或导出 PDF。</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="f-button primary f-button-sm"
                onClick={() => {
                  const scope: CatalogDraftPayload = {
                    ...defaultDraft(),
                    name: `自选 ${exportIds.length} 款`,
                    source: "selected",
                    productIds: exportIds,
                  };
                  setCustomerDrawer({ open: true, customScope: scope });
                }}
              >
                发客户专属链接
              </button>
              <button
                type="button"
                className="f-button f-button-sm"
                onClick={() =>
                  openNewPublicCatalog({
                    name: `自选画册（${exportIds.length} 款）`,
                    source: "selected",
                    productIds: exportIds,
                  })
                }
              >
                新建长期画册
              </button>
              <button
                type="button"
                className="f-button f-button-sm"
                onClick={() => {
                  const scope: CatalogDraftPayload = {
                    ...defaultDraft(),
                    name: `自选 ${exportIds.length} 款`,
                    source: "selected",
                    productIds: exportIds,
                    exportMode: "combined",
                  };
                  setPdfDrawer({ open: true, customScope: scope });
                }}
              >
                导出 PDF
              </button>
              <button
                type="button"
                className="text-slate-500 hover:text-slate-800"
                onClick={() => {
                  clearExportIds();
                  setPickedBannerDismissed(true);
                }}
              >
                清空
              </button>
              <button
                type="button"
                aria-label="收起自选提示"
                className="text-slate-400 hover:text-slate-700"
                onClick={() => setPickedBannerDismissed(true)}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* Top-Level 3-Tab Switcher */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "public"}
              onClick={() => setActiveTab("public")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
                activeTab === "public"
                  ? "bg-[#0f274a] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
              }`}
            >
              <Globe size={14} />
              <span>长期公开画册</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                  activeTab === "public" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {presets.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "customer"}
              onClick={() => setActiveTab("customer")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
                activeTab === "customer"
                  ? "bg-[#0f274a] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
              }`}
            >
              <Link2 size={14} />
              <span>客户专属链接</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                  activeTab === "customer" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {shares.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "inquiries"}
              onClick={() => setActiveTab("inquiries")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
                activeTab === "inquiries"
                  ? "bg-[#0f274a] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
              }`}
            >
              <Inbox size={14} />
              <span>展厅回流询盘 #INQ</span>
              {newInquiriesCount > 0 ? (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                  {newInquiriesCount}
                </span>
              ) : (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    activeTab === "inquiries" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {inquiries.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Single Global WA Bar for Public & Customer Link Tabs */}
        {(activeTab === "public" || activeTab === "customer") && savedWhatsAppChannels.length > 1 && (
          <div className="mb-4">
            <WhatsAppChannelBar
              channels={savedWhatsAppChannels}
              value={activeCopyWaCode}
              onChange={changeCopyWaCode}
            />
          </div>
        )}

        {/* TAB 1: Long-Term Public Catalogs (70% Workflow) */}
        {activeTab === "public" && (
          <div>
            {presets.length === 0 ? (
              <div className="f-panel flex flex-col items-center justify-center px-6 py-16 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                  <BookOpen size={22} />
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900">还没有长期公开画册</h2>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                  创建常用商品组合并发布为长期在线展厅链接，所有客户均可随时打开看图选款，后续产品上新、下架与调价将自动同步。
                </p>
                <button
                  type="button"
                  className="f-button primary mt-5"
                  onClick={() => openNewPublicCatalog()}
                >
                  <Plus size={15} />
                  新建第一本长期画册
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {presets.map((preset) => {
                  const preview = presetPreviews.get(preset.id);
                  const publication = preset.publication;
                  const isActivePublic = Boolean(publication && !publication.revokedAt);
                  const isPaused = Boolean(publication && publication.revokedAt);
                  const hasPendingUpdate =
                    publication && publication.publishedPresetUpdatedAt !== preset.updatedAt;
                  const pair =
                    preset.currencies?.primary && preset.currencies?.secondary
                      ? `${preset.currencies.primary} / ${preset.currencies.secondary}`
                      : "USD / CNY";
                  const sortLabel = isV2Filters(preset.filters) ? sortOptionLabel(preset.filters.sortBy) : "";
                  const linkedInquiries = publication?.id ? inquiryCountByShareId.get(publication.id) || 0 : 0;

                  return (
                    <article
                      key={preset.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition hover:border-slate-300 hover:shadow-sm"
                    >
                      <div>
                        {/* Card Top: Name + Status + Live Count */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h2 className="truncate text-[15px] font-semibold text-slate-950">
                                {preset.name}
                              </h2>
                              {isActivePublic ? (
                                <span className="f-badge">公开中</span>
                              ) : isPaused ? (
                                <span className="f-badge f-badge-warning">已暂停</span>
                              ) : (
                                <span className="f-badge off">草稿</span>
                              )}
                              {hasPendingUpdate && (
                                <span className="f-badge f-badge-info">有未同步修改</span>
                              )}
                            </div>
                            {preset.description && (
                              <p className="mt-1 line-clamp-1 text-xs text-slate-500">{preset.description}</p>
                            )}
                          </div>

                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-xl leading-none font-bold text-slate-950">
                              {preview?.displayable.length ?? 0}
                              <span className="ml-0.5 text-xs font-normal text-slate-500">款</span>
                            </div>
                          </div>
                        </div>

                        {/* Category Breakdown Chips */}
                        {preview && preview.categoryBreakdown.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {preview.categoryBreakdown.map((cat) => (
                              <span
                                key={cat.key}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums"
                              >
                                {cat.zh}
                                <strong className="text-slate-900">{cat.count}</strong>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Rule Summary & Meta */}
                        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                          {preview?.summary || (preset.source === "selected" ? `手工自选 ${preset.productIds?.length || 0} 款` : "全部商品")}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                          <span className="font-mono font-medium text-slate-700">{pair}</span>
                          {sortLabel && <span>{sortLabel}</span>}
                          {publication && (
                            <span>
                              浏览 <strong className="text-slate-800">{publication.viewCount ?? 0}</strong> 次
                            </span>
                          )}
                          {linkedInquiries > 0 && (
                            <span className="text-blue-700">
                              回流 <strong>{linkedInquiries}</strong> 条询盘
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Card Footer Actions */}
                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isActivePublic ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  copyText(
                                    buildShareUrl(publication.token, publicOrigin, activeCopyWaCode),
                                    `pub-${preset.id}`,
                                    activeCopyWaCode
                                      ? `「${preset.name}」长期链接（WA ${activeCopyWaCode}）`
                                      : `「${preset.name}」长期链接`,
                                  )
                                }
                                className="f-button primary f-button-sm"
                              >
                                {copiedKey === `pub-${preset.id}` ? <Check size={13} /> : <Copy size={13} />}
                                {copiedKey === `pub-${preset.id}` ? "已复制" : `复制链接${activeCopyWaCode ? ` (${activeCopyWaCode})` : ""}`}
                              </button>
                              <a
                                href={buildShareUrl(publication.token, publicOrigin, activeCopyWaCode)}
                                target="_blank"
                                rel="noreferrer"
                                className="f-button f-button-sm"
                              >
                                <ExternalLink size={13} />
                                客户页
                              </a>
                            </>
                          ) : isPaused ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => togglePublicationPaused(preset, false)}
                              className="f-button primary f-button-sm"
                            >
                              <PlayCircle size={13} />
                              恢复链接
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || (preview?.displayable.length ?? 0) === 0}
                              onClick={() => quickPublishDraft(preset)}
                              className="f-button primary f-button-sm"
                            >
                              <Globe size={13} />
                              发布长期链接
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditPublicCatalog(preset)}
                            className="f-button f-button-sm"
                          >
                            <SlidersHorizontal size={13} />
                            编辑
                          </button>
                        </div>

                        {/* Secondary "..." Menu */}
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label="更多操作"
                            onClick={() => setOpenMenuId((prev) => (prev === preset.id ? "" : preset.id))}
                            className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <MoreHorizontal size={15} />
                          </button>

                          {openMenuId === preset.id && (
                            <div className="absolute right-0 bottom-9 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-lg">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId("");
                                  setCustomerDrawer({ open: true, presetId: preset.id, customScope: null });
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Link2 size={13} className="text-blue-600" />
                                发客户专属版
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId("");
                                  setPdfDrawer({ open: true, presetId: preset.id, customScope: null });
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <FileText size={13} className="text-slate-500" />
                                导出此画册 PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId("");
                                  openEditPublicCatalog(preset, true);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Copy size={13} className="text-slate-500" />
                                复制新建画册
                              </button>
                              {hasPendingUpdate && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId("");
                                    quickPublishDraft(preset);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-blue-700 hover:bg-blue-50"
                                >
                                  <RefreshCw size={13} />
                                  立即同步线上链接
                                </button>
                              )}
                              {isActivePublic && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId("");
                                    togglePublicationPaused(preset, true);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-amber-700 hover:bg-amber-50"
                                >
                                  <PauseCircle size={13} />
                                  暂停公开链接
                                </button>
                              )}
                              {!publication && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId("");
                                    deleteDraftPreset(preset);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 size={13} />
                                  删除草稿
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Customer Exclusive Links (20% Workflow) */}
        {activeTab === "customer" && (
          <div className="f-panel f-section">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <h2 className="m-0 flex items-center gap-2 text-base font-semibold text-slate-950">
                  <span className="f-heading-icon">
                    <Link2 size={15} />
                  </span>
                  已发出的客户专属链接（{shares.length}）
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  追踪单个客户打开次数、重点查看款号与询盘回流；发现同行转发可随时一键作废。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="f-button f-button-sm"
                  disabled={busy || !!workingShareId}
                  onClick={refreshShares}
                >
                  <RefreshCw size={13} />
                  刷新数据
                </button>
                <button
                  type="button"
                  className="f-button primary f-button-sm"
                  disabled={busy}
                  onClick={() => setCustomerDrawer({ open: true, presetId: presets[0]?.id, customScope: null })}
                >
                  <Plus size={13} />
                  新建客户专属链接
                </button>
              </div>
            </div>

            {shares.length > 0 && (
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", "全部"],
                      ["active", "有效"],
                      ["expired", "已过期/用尽"],
                      ["revoked", "已作废"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setShareStatusFilter(key)}
                      className={`h-8 rounded-lg border px-2.5 text-xs font-medium transition ${
                        shareStatusFilter === key
                          ? "border-[#0f274a] bg-[#0f274a] text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="relative flex w-full max-w-xs items-center">
                  <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={shareSearch}
                    onChange={(e) => setShareSearch(e.target.value)}
                    placeholder="搜索客户标识 / #溯源码 / 备注"
                    className="h-8 w-full rounded-lg border border-slate-300 bg-white pr-2.5 pl-8 text-xs text-slate-900 outline-none focus:border-[#0f274a]"
                  />
                </label>
              </div>
            )}

            {shares.length === 0 ? (
              <div className="f-empty-inline mt-4">
                尚未发出客户专属链接。点击上方「新建客户专属链接」，可基于任意长期画册一键套上客户水印与有效期发出。
              </div>
            ) : filteredShares.length === 0 ? (
              <div className="f-empty-inline mt-4">当前筛选条件下没有匹配的客户链接。</div>
            ) : (
              <div className="f-table-wrap mt-4">
                <table className="f-table">
                  <thead>
                    <tr>
                      <th>客户 / 溯源码</th>
                      <th>状态与权限</th>
                      <th>范围与币种</th>
                      <th>查看与意向反馈</th>
                      <th>有效期 / 创建时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredShares.map((share) => {
                      const statusInfo = SHARE_STATUS_META[share.status] || SHARE_STATUS_META.active;
                      const disabled = busy || workingShareId === share.id;
                      const pair =
                        share.showSecondaryCurrency && share.currencies?.secondary
                          ? `${share.currencies.primary} + ${share.currencies.secondary}`
                          : share.currencies?.primary || "USD";
                      return (
                        <tr key={share.id}>
                          <td>
                            <strong className="block text-slate-950">{share.customerLabel}</strong>
                            <small className="text-slate-500">
                              <span className="font-mono">#{share.shortCode}</span>
                              {share.customerContact ? ` · ${share.customerContact}` : ""}
                            </small>
                            {share.note && <small className="block text-slate-400">{share.note}</small>}
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              <span className={statusInfo.cls}>{statusInfo.label}</span>
                              {share.hasPassword && (
                                <span className="f-badge f-badge-info">
                                  <Lock size={11} />
                                  密码
                                </span>
                              )}
                              <span className={share.allowPdfDownload ? "f-badge f-badge-info" : "f-badge off"}>
                                {share.allowPdfDownload ? "可下PDF" : "仅在线"}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="text-slate-800">
                              {share.source === "selected" ? `固定 ${share.productIds.length} 款` : "动态规则组合"}
                            </div>
                            <small className="text-slate-500">
                              {pair}
                              {share.quoteLocked ? " · 锁价" : ""}
                              {share.watermarkEnabled ? " · 水印开" : ""}
                            </small>
                          </td>
                          <td>
                            <div className="tabular-nums">
                              打开 <strong>{share.viewCount}</strong> 次
                              {share.stats?.whatsappInquiries > 0 && ` · WA点击 ${share.stats.whatsappInquiries}`}
                              {share.stats?.pdfDownloads > 0 && ` · 下PDF ${share.stats.pdfDownloads}`}
                            </div>
                            <small className="block text-slate-500">
                              最近查看：{formatDateTime(share.lastViewedAt)}
                            </small>
                            {share.stats?.topClickedSkus?.length > 0 && (
                              <small className="block text-blue-700">
                                常看款：
                                {share.stats.topClickedSkus
                                  .slice(0, 3)
                                  .map((x: any) => `${x.sku}(${x.count})`)
                                  .join("、")}
                              </small>
                            )}
                          </td>
                          <td>
                            <div>{share.expiresAt ? `${String(share.expiresAt).slice(0, 10)} 截止` : "长期有效"}</div>
                            <small className="text-slate-500">{formatDateTime(share.createdAt)}</small>
                          </td>
                          <td>
                            <div className="f-actions">
                              <button
                                type="button"
                                className="f-button f-button-sm"
                                disabled={disabled}
                                onClick={() =>
                                  copyText(
                                    buildShareUrl(share.token, publicOrigin, activeCopyWaCode),
                                    `share-url-${share.id}`,
                                    activeCopyWaCode ? `专属链接（WA ${activeCopyWaCode}）` : "专属链接",
                                  )
                                }
                              >
                                {copiedKey === `share-url-${share.id}` ? <Check size={13} /> : <Copy size={13} />}
                                链接
                              </button>
                              <button
                                type="button"
                                className="f-button f-button-sm"
                                disabled={disabled}
                                onClick={() =>
                                  copyText(
                                    buildCustomerMessage(share, "", publicOrigin, activeCopyWaCode),
                                    `share-msg-${share.id}`,
                                    activeCopyWaCode ? `英文发客话术（WA ${activeCopyWaCode}）` : "英文发客话术",
                                  )
                                }
                              >
                                {copiedKey === `share-msg-${share.id}` ? <Check size={13} /> : <Copy size={13} />}
                                话术
                              </button>
                              <a
                                className="f-button f-button-sm"
                                href={appendWhatsAppParam(`/c/${share.token}`, activeCopyWaCode)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <ExternalLink size={13} />
                                预览
                              </a>
                              <button
                                type="button"
                                className="f-button f-button-sm"
                                disabled={disabled}
                                onClick={() =>
                                  patchCustomerShare(
                                    share,
                                    { allowPdfDownload: !share.allowPdfDownload },
                                    share.allowPdfDownload
                                      ? "已关闭该链接的 PDF 下载权限。"
                                      : "已开启该链接的带水印 PDF 下载权限。",
                                  )
                                }
                              >
                                {share.allowPdfDownload ? "关闭PDF" : "允许PDF"}
                              </button>
                              {share.revokedAt ? (
                                <button
                                  type="button"
                                  className="f-button f-button-sm"
                                  disabled={disabled}
                                  onClick={() =>
                                    patchCustomerShare(
                                      share,
                                      { action: "restore" },
                                      `已恢复「${share.customerLabel}」的专属链接。`,
                                    )
                                  }
                                >
                                  恢复
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="f-button f-button-sm danger"
                                  disabled={disabled}
                                  onClick={() =>
                                    patchCustomerShare(
                                      share,
                                      { action: "revoke" },
                                      `已作废「${share.customerLabel}」的专属链接，客户将无法继续打开。`,
                                    )
                                  }
                                >
                                  <ShieldOff size={13} />
                                  作废
                                </button>
                              )}
                              <button
                                type="button"
                                className="f-button f-button-sm danger"
                                aria-label="删除分享链接"
                                disabled={disabled}
                                onClick={() => removeCustomerShare(share)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Showroom Inquiries (#INQ) */}
        {activeTab === "inquiries" && (
          <CatalogInquiriesPanel
            inquiries={inquiries}
            busy={busy}
            onRefresh={refreshInquiries}
            onNotice={setNotice}
            onError={setError}
          />
        )}

        {/* DRAWER A: Catalog Editor (Long-Term Catalog or Custom Scope Picker) */}
        {editorState?.open && (
          <CatalogEditorDrawer
            open={editorState.open}
            mode={editorState.mode}
            initialDraft={editorState.draft}
            isPublished={editorState.isPublished}
            products={products}
            settings={settings}
            registry={registry}
            catalogSource={catalogSource}
            saving={busy}
            onClose={() => setEditorState(null)}
            onOpenProductLibraryPick={() => {
              setEditorState(null);
              router.push("/catalog/products?pick=1");
            }}
            onSavePublic={handleSavePublicCatalog}
            onConfirmScope={(draft) => {
              const caller = editorState.targetCaller;
              setEditorState(null);
              if (caller === "customer") {
                setCustomerDrawer({ open: true, customScope: draft });
              } else if (caller === "pdf") {
                setPdfDrawer({ open: true, customScope: draft });
              }
            }}
          />
        )}

        {/* DRAWER B: Customer Exclusive Link Drawer */}
        {customerDrawer.open && (
          <CustomerShareDrawer
            open={customerDrawer.open}
            customer={shareCustomer}
            presets={presets}
            initialPresetId={customerDrawer.presetId}
            customScope={customerDrawer.customScope}
            products={products}
            settings={settings}
            registry={registry}
            catalogSource={catalogSource}
            publicOrigin={publicOrigin}
            whatsappChannels={savedWhatsAppChannels}
            copyWaCode={activeCopyWaCode}
            onCopyWaCode={changeCopyWaCode}
            onEditCustomScope={(seed) => {
              setCustomerDrawer((prev) => ({ ...prev, open: false }));
              setEditorState({
                open: true,
                mode: "scope-picker",
                targetCaller: "customer",
                draft: seed,
              });
            }}
            onClose={() => setCustomerDrawer((prev) => ({ ...prev, open: false }))}
            onCreated={async () => {
              await refreshShares();
              setActiveTab("customer");
            }}
            onNotice={setNotice}
            onError={setError}
          />
        )}

        {/* DRAWER C: PDF Export Drawer (10% Workflow) */}
        {pdfDrawer.open && (
          <PdfExportDrawer
            open={pdfDrawer.open}
            presets={presets}
            initialPresetId={pdfDrawer.presetId}
            customScope={pdfDrawer.customScope}
            products={products}
            settings={settings}
            registry={registry}
            orderConfig={orderConfig}
            catalogSource={catalogSource}
            onEditCustomScope={(seed) => {
              setPdfDrawer((prev) => ({ ...prev, open: false }));
              setEditorState({
                open: true,
                mode: "scope-picker",
                targetCaller: "pdf",
                draft: seed,
              });
            }}
            onClose={() => setPdfDrawer((prev) => ({ ...prev, open: false }))}
            onNotice={setNotice}
          />
        )}

        {/* Order Editor Modal */}
        {orderOpen && orderConfig && (
          <FactoryOrderEditor
            products={products}
            candidates={allOrderCandidates}
            registry={registry}
            config={orderConfig}
            busy={busy}
            onSave={saveOrder}
            onReload={reloadOrder}
            onClose={() => setOrderOpen(false)}
            onDirty={setOrderDirty}
          />
        )}
      </div>
    </ProductImagePreviewProvider>
  );
}
