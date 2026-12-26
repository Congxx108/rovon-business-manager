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
import { defaultV2Filters, isV2Filters } from "@/lib/catalog/factoryCatalog";
import { DEFAULT_CURRENCY_SELECTION } from "@/lib/catalog/factoryCurrencies";
import { taxonomyOf } from "@/lib/catalog/factoryTaxonomy";
import { appendWhatsAppParam } from "@/lib/catalog/whatsappChannels";
import { CatalogInquiriesPanel } from "../CatalogInquiriesPanel";
import { ProductImagePreviewProvider } from "../ProductImage";
import {
  catalogApi,
  jsonBody,
  useBeforeUnloadGuard,
  useCatalogUser,
  useCopyWaCode,
  useFactorySelectionStorage,
} from "../catalog-client-helpers";
import { useCatalogData, useCatalogSharesData } from "../CatalogDataProvider";
import {
  CatalogComposerWorkspace,
  WhatsAppChannelBar,
  type ComposerInitialConfig,
  type OutputMode,
} from "./CatalogComposerWorkspace";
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
  shareCustomer,
  initialSource = "filters",
  initialBusinessLine = "factory",
}: {
  shareCustomer: {
    id: string;
    name: string;
    contact: string | null;
    waChannel?: string | null;
    country?: string | null;
  } | null;
  initialSource?: "filters" | "selected";
  initialBusinessLine?: "factory" | "clearance";
}) {
  const {
    userId,
    publicOrigin,
    products,
    settings,
    order: orderConfig,
    analytics,
    setProducts,
    setTaxonomy,
    setOrder: setOrderConfig,
  } = useCatalogData();
  const {
    presets,
    shares,
    inquiries,
    loading: sharesLoading,
    setPresets,
    setShares,
    setInquiries,
  } = useCatalogSharesData();
  const initialPriceBands = analytics?.priceBands ?? null;

  useCatalogUser(userId);
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<MainTab>(() => (shareCustomer ? "customer" : "public"));

  const { exportIds, clearExportIds } = useFactorySelectionStorage(userId);
  const [pickedBannerDismissed, setPickedBannerDismissed] = useState(initialSource !== "selected");

  const { savedWhatsAppChannels, activeCopyWaCode, changeCopyWaCode } = useCopyWaCode(settings);
  const customerMatchedWaCode = useMemo(() => {
    const raw = String(shareCustomer?.waChannel ?? "").trim().toLowerCase();
    if (!raw) return "";
    const found = savedWhatsAppChannels.find(
      (c: { code: string }) => String(c.code || "").toLowerCase() === raw,
    );
    return found ? String(found.code) : "";
  }, [shareCustomer?.waChannel, savedWhatsAppChannels]);
  const [waOverride, setWaOverride] = useState<string | null>(null);
  const effectiveCopyWaCode = waOverride ?? (customerMatchedWaCode || activeCopyWaCode);
  const handleCopyWaCodeChange = (code: string) => {
    setWaOverride(code);
    changeCopyWaCode(code);
  };
  const registry = useMemo(() => taxonomyOf(settings), [settings]);
  const catalogSource = useMemo(
    () => ({ ...registry, catalogOrder: orderConfig, priceBands: initialPriceBands }),
    [registry, orderConfig, initialPriceBands],
  );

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

  // Unified In-Page Composer State (replaces all 3 separate drawers/modals!)
  const [composer, setComposer] = useState<{ key: number; config: ComposerInitialConfig } | null>(() => {
    if (typeof window !== "undefined") {
      const lineParam = new URLSearchParams(window.location.search).get("line");
      if (lineParam === "clearance") {
        return {
          key: 1,
          config: {
            mode: "customer",
            sourcePresetId: null,
            source: "filters",
            filters: defaultV2Filters("clearance"),
            productIds: [],
            currencies: DEFAULT_CURRENCY_SELECTION,
            publicTitle: "ROVON Clearance Stock Catalog",
          },
        };
      }
    }
    if (shareCustomer) {
      const firstPreset = presets[0] || null;
      return {
        key: 1,
        config: {
          mode: "customer",
          sourcePresetId: firstPreset?.id || null,
          source: firstPreset?.source === "selected" ? "selected" : "filters",
          filters: firstPreset?.filters || defaultV2Filters("factory"),
          productIds: firstPreset?.productIds || [],
          currencies: firstPreset?.currencies || DEFAULT_CURRENCY_SELECTION,
          publicTitle: firstPreset?.publication?.title || "ROVON Wholesale Bag Catalog",
        },
      };
    }
    return null;
  });

  // Inline edit modal for existing customer share parameters (uses existing PATCH /shares/[id])
  const [editingShare, setEditingShare] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCustomerLabel, setEditCustomerLabel] = useState("");
  const [editMaxViews, setEditMaxViews] = useState("");
  const [editAllowPdf, setEditAllowPdf] = useState(true);
  const [editPasscode, setEditPasscode] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  function openEditShareModal(share: any) {
    setEditingShare(share);
    setEditTitle(String(share.title || ""));
    setEditCustomerLabel(String(share.customerLabel || ""));
    setEditMaxViews(share.maxViews ? String(share.maxViews) : "");
    setEditAllowPdf(share.allowPdfDownload !== false);
    setEditPasscode("");
  }

  async function saveEditShareModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingShare || editSaving) return;
    setEditSaving(true);
    try {
      const patch: Record<string, unknown> = {
        title: editTitle.trim(),
        customerLabel: editCustomerLabel.trim(),
        maxViews: editMaxViews.trim() ? Number(editMaxViews.trim()) : null,
        allowPdfDownload: editAllowPdf,
      };
      if (editPasscode.trim()) patch.passcode = editPasscode.trim();
      await patchCustomerShare(editingShare, patch, "已更新专属画册链接参数。");
      setEditingShare(null);
    } finally {
      setEditSaving(false);
    }
  }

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

  function openComposer(config: ComposerInitialConfig) {
    setError("");
    setComposer({ key: Date.now(), config });
  }

  function openComposerFromPreset(preset: any, mode: OutputMode, options: { edit?: boolean; copy?: boolean } = {}) {
    const presetSource = preset.source === "selected" ? "selected" : "filters";
    openComposer({
      mode,
      editingPresetId: options.edit ? preset.id : null,
      editingIsPublished: options.edit && Boolean(preset.publication),
      sourcePresetId: options.edit ? null : preset.id,
      name: options.copy ? `${preset.name}（副本）` : preset.name,
      publicTitle:
        preset.publication?.title ||
        (/^[\x20-\x7E]+$/.test(preset.name || "") ? preset.name : "ROVON Wholesale Catalog"),
      description: preset.description || "",
      source: presetSource,
      filters: toV2Draft(presetSource, preset.filters, registry),
      productIds: Array.isArray(preset.productIds) ? preset.productIds : [],
      currencies: preset.currencies || DEFAULT_CURRENCY_SELECTION,
      exportMode: preset.exportMode === "combined" ? "combined" : "separate",
      templateCategory: preset.templateCategory || registry.categories[0]?.key || "travel",
    });
  }

  function openFreshComposer(mode: OutputMode) {
    if (mode === "customer" && presets.length > 0) {
      openComposerFromPreset(presets[0], "customer");
      return;
    }
    if (mode === "pdf") {
      // Smart default: pick first preset that actually has factory items, otherwise fresh factory rule
      const factoryPreset = presets.find((p) => (presetPreviews.get(p.id)?.factoryDisplayableCount ?? 0) > 0);
      if (factoryPreset) {
        openComposerFromPreset(factoryPreset, "pdf");
        return;
      }
    }
    openComposer({
      mode,
      source: "filters",
      filters: defaultV2Filters(mode === "pdf" ? "factory" : initialBusinessLine),
      productIds: [],
      currencies: DEFAULT_CURRENCY_SELECTION,
      publicTitle: "ROVON Wholesale Catalog",
      exportMode: "separate",
      templateCategory: registry.categories[0]?.key || "travel",
    });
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
      setNotice(
        paused
          ? `已暂停「${preset.name}」的公开链接（原地址保留，随时可恢复）。`
          : `已恢复「${preset.name}」的公开链接。`,
      );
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
      setTaxonomy(taxonomy);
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

  if (sharesLoading) {
    return (
      <div className="factory-app space-y-4">
        <div className="f-progress" role="status">
          <Loader2 size={16} className="animate-spin" />
          正在载入画册与分享记录…
        </div>
      </div>
    );
  }

  const allOrderCandidates = products.filter((p) => p.listed && !p.deletionPending);

  return (
    <ProductImagePreviewProvider enabled={!busy && !orderOpen && !composer} scope="catalog">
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

        {/* VIEW SWITCH: Either Unified Full-Width Composer OR Calm 3-Tab Management View */}
        {composer ? (
          <CatalogComposerWorkspace
            key={composer.key}
            initialConfig={composer.config}
            customer={shareCustomer}
            presets={presets}
            products={products}
            settings={settings}
            registry={registry}
            orderConfig={orderConfig}
            catalogSource={catalogSource}
            publicOrigin={publicOrigin}
            whatsappChannels={savedWhatsAppChannels}
            copyWaCode={effectiveCopyWaCode}
            onCopyWaCode={handleCopyWaCodeChange}
            onBack={() => setComposer(null)}
            onOpenProductLibraryPick={() => router.push("/catalog/products?pick=1")}
            onSavedPublic={async (savedName, published, isEdit) => {
              await refreshPresets();
              setComposer(null);
              setActiveTab("public");
              setNotice(
                published
                  ? isEdit
                    ? `已保存并同步更新「${savedName}」线上长期链接。`
                    : `已发布长期公开画册「${savedName}」，可直接复制链接发客。`
                  : `已保存画册草稿「${savedName}」。`,
              );
            }}
            onCreatedShare={async () => {
              await refreshShares();
            }}
            onNotice={setNotice}
            onError={setError}
          />
        ) : (
          <>
            {/* Page Title & Simplified Header Actions (Only 2 buttons!) */}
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
                  className="f-button primary f-button-sm"
                  disabled={busy}
                  onClick={() => openFreshComposer("public")}
                >
                  <Plus size={14} />
                  制作画册
                </button>
              </div>
            </div>

            {/* Product Library Picked Banner */}
            {!pickedBannerDismissed && exportIds.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-xs">
                <div>
                  <strong className="text-sm text-blue-950">已从产品库带入自选 {exportIds.length} 款产品</strong>
                  <p className="mt-0.5 text-blue-800">可直接进入统一制作台发布为长期画册、发送客户专属链接或导出 PDF。</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="f-button primary f-button-sm"
                    onClick={() =>
                      openComposer({
                        mode: "customer",
                        name: `自选画册（${exportIds.length} 款）`,
                        source: "selected",
                        productIds: exportIds,
                        currencies: DEFAULT_CURRENCY_SELECTION,
                        exportMode: "combined",
                      })
                    }
                  >
                    进入制作台（自选 {exportIds.length} 款）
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
              <div
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs"
                role="tablist"
              >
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

            {/* Global WA Selector (Single Place) */}
            {(activeTab === "public" || activeTab === "customer") && savedWhatsAppChannels.length > 1 && (
              <div className="mb-4">
                <WhatsAppChannelBar
                  channels={savedWhatsAppChannels}
                  value={effectiveCopyWaCode}
                  onChange={handleCopyWaCodeChange}
                />
              </div>
            )}

            {/* TAB 1: Long-Term Public Catalogs */}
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
                      onClick={() => openFreshComposer("public")}
                    >
                      <Plus size={15} />
                      制作第一本画册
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

                            <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                              {preview?.summary ||
                                (preset.source === "selected"
                                  ? `手工自选 ${preset.productIds?.length || 0} 款`
                                  : "全部商品")}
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

                          <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isActivePublic ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      copyText(
                                        buildShareUrl(publication.token, publicOrigin, effectiveCopyWaCode),
                                        `pub-${preset.id}`,
                                        effectiveCopyWaCode
                                          ? `「${preset.name}」长期链接（WA ${effectiveCopyWaCode}）`
                                          : `「${preset.name}」长期链接`,
                                      )
                                    }
                                    className="f-button primary f-button-sm"
                                  >
                                    {copiedKey === `pub-${preset.id}` ? <Check size={13} /> : <Copy size={13} />}
                                    {copiedKey === `pub-${preset.id}`
                                      ? "已复制"
                                      : `复制链接${effectiveCopyWaCode ? ` (${effectiveCopyWaCode})` : ""}`}
                                  </button>
                                  <a
                                    href={buildShareUrl(publication.token, publicOrigin, effectiveCopyWaCode)}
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
                                onClick={() => openComposerFromPreset(preset, "public", { edit: true })}
                                className="f-button f-button-sm"
                              >
                                <SlidersHorizontal size={13} />
                                编辑
                              </button>
                            </div>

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
                                      openComposerFromPreset(preset, "customer");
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
                                      openComposerFromPreset(preset, "pdf");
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
                                      openComposerFromPreset(preset, "public", { copy: true });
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

            {/* TAB 2: Customer Exclusive Links */}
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
                      onClick={() => openFreshComposer("customer")}
                    >
                      <Plus size={13} />
                      发客户专属链接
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
                    尚未发出客户专属链接。点击上方「发客户专属链接」即可进入统一制作台，基于任意画册或自定义选品发出。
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
                                        buildShareUrl(share.token, publicOrigin, effectiveCopyWaCode),
                                        `share-url-${share.id}`,
                                        effectiveCopyWaCode ? `专属链接（WA ${effectiveCopyWaCode}）` : "专属链接",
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
                                        buildCustomerMessage(share, "", publicOrigin, effectiveCopyWaCode),
                                        `share-msg-${share.id}`,
                                        effectiveCopyWaCode ? `英文发客话术（WA ${effectiveCopyWaCode}）` : "英文发客话术",
                                      )
                                    }
                                  >
                                    {copiedKey === `share-msg-${share.id}` ? <Check size={13} /> : <Copy size={13} />}
                                    话术
                                  </button>
                                  <a
                                    className="f-button f-button-sm"
                                    href={appendWhatsAppParam(`/c/${share.token}`, effectiveCopyWaCode)}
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
                                    onClick={() => openEditShareModal(share)}
                                  >
                                    编辑参数
                                  </button>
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
          </>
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

        {/* Edit Customer Share Modal */}
        {editingShare ? (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingShare(null);
            }}
          >
            <form
              onSubmit={saveEditShareModal}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-950">
                  编辑专属画册参数 · #{editingShare.shortCode}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingShare(null)}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100"
                >
                  关闭
                </button>
              </div>
              <label className="block text-xs font-medium text-slate-700">
                画册标题（对客可见）
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                客户标注（仅内部与水印可见）
                <input
                  type="text"
                  value={editCustomerLabel}
                  onChange={(e) => setEditCustomerLabel(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-700">
                  访问上限次数（留空不限）
                  <input
                    type="number"
                    min="1"
                    value={editMaxViews}
                    onChange={(e) => setEditMaxViews(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  重置访问口令（留空不改）
                  <input
                    type="text"
                    value={editPasscode}
                    onChange={(e) => setEditPasscode(e.target.value)}
                    placeholder="不修改请留空"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={editAllowPdf}
                  onChange={(e) => setEditAllowPdf(e.target.checked)}
                />
                允许客户下载 PDF 手册
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingShare(null)}
                  className="f-button f-button-sm"
                >
                  取消
                </button>
                <button type="submit" disabled={editSaving} className="f-button primary f-button-sm">
                  {editSaving ? "保存中…" : "保存参数"}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </ProductImagePreviewProvider>
  );
}
