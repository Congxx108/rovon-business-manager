"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Link2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { defaultV2Filters } from "@/lib/catalog/factoryCatalog";
import { DEFAULT_CURRENCY_SELECTION } from "@/lib/catalog/factoryCurrencies";
import { appendWhatsAppParam } from "@/lib/catalog/whatsappChannels";
import { catalogApi, jsonBody } from "../catalog-client-helpers";
import type { CatalogDraftPayload } from "./CatalogEditorDrawer";
import {
  buildCustomerMessage,
  buildShareUrl,
  randomPassword,
  resolveCatalogScopePreview,
  toV2Draft,
} from "./catalog-share-utils";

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

export function CustomerShareDrawer({
  open,
  customer,
  presets,
  initialPresetId,
  customScope,
  products,
  settings,
  registry,
  catalogSource,
  publicOrigin,
  whatsappChannels,
  copyWaCode,
  onCopyWaCode,
  onEditCustomScope,
  onClose,
  onCreated,
  onNotice,
  onError,
}: {
  open: boolean;
  customer: { id: string; name: string; contact: string | null } | null;
  presets: any[];
  initialPresetId?: string;
  customScope: CatalogDraftPayload | null;
  products: any[];
  settings: any;
  registry: any;
  catalogSource: any;
  publicOrigin: string;
  whatsappChannels: any[];
  copyWaCode: string;
  onCopyWaCode: (code: string) => void;
  onEditCustomScope: (seedDraft: CatalogDraftPayload) => void;
  onClose: () => void;
  onCreated: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const initialPreset =
    (initialPresetId && presets.find((p) => p.id === initialPresetId)) || presets[0] || null;
  const [scopeMode, setScopeMode] = useState<"preset" | "custom">(
    customScope ? "custom" : presets.length > 0 ? "preset" : "custom",
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(initialPreset?.id || "");

  const [customerLabel, setCustomerLabel] = useState(customer?.name || "");
  const [title, setTitle] = useState(() => {
    if (customScope?.publicTitle) return customScope.publicTitle;
    if (initialPreset?.publication?.title) return initialPreset.publication.title;
    if (initialPreset?.name && /^[\x20-\x7E]+$/.test(initialPreset.name)) return initialPreset.name;
    return "ROVON Wholesale Bag Catalog";
  });
  const [customerContact, setCustomerContact] = useState(customer?.contact || "");
  const [expiresInDays, setExpiresInDays] = useState("15");
  const [password, setPassword] = useState("");
  const [maxViews, setMaxViews] = useState("");
  const [showSecondaryCurrency, setShowSecondaryCurrency] = useState(true);
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [watermarkText, setWatermarkText] = useState("");
  const [allowPdfDownload, setAllowPdfDownload] = useState(false);
  const [keepDynamic, setKeepDynamic] = useState(false);
  const [lockQuote, setLockQuote] = useState(false);
  const [note, setNote] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState("");
  const [created, setCreated] = useState<{ share: any; plainPassword: string } | null>(null);
  const [copiedType, setCopiedType] = useState("");

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || presets[0] || null,
    [presets, selectedPresetId],
  );

  const resolvedPayload = useMemo(() => {
    if (scopeMode === "preset" && activePreset) {
      return {
        presetId: activePreset.id,
        source: activePreset.source === "selected" ? ("selected" as const) : ("filters" as const),
        filters: activePreset.filters || defaultV2Filters("factory"),
        productIds: activePreset.productIds || [],
        currencies: activePreset.currencies || DEFAULT_CURRENCY_SELECTION,
      };
    }
    if (customScope) {
      return {
        presetId: null,
        source: customScope.source,
        filters: customScope.filters,
        productIds: customScope.productIds,
        currencies: customScope.currencies,
      };
    }
    return {
      presetId: null,
      source: "filters" as const,
      filters: defaultV2Filters("factory"),
      productIds: [],
      currencies: DEFAULT_CURRENCY_SELECTION,
    };
  }, [scopeMode, activePreset, customScope]);

  const preview = useMemo(
    () =>
      resolveCatalogScopePreview({
        products,
        source: resolvedPayload.source,
        filters: resolvedPayload.filters,
        productIds: resolvedPayload.productIds,
        currencies: resolvedPayload.currencies,
        settings,
        registry,
        catalogSource,
      }),
    [products, resolvedPayload, settings, registry, catalogSource],
  );

  if (!open) return null;

  const openEditorWithCurrent = () => {
    const seed: CatalogDraftPayload = {
      name: activePreset?.name || "临时客户选品",
      publicTitle: title || "ROVON Wholesale Bag Catalog",
      description: "",
      source: resolvedPayload.source,
      filters: toV2Draft(resolvedPayload.source, resolvedPayload.filters, registry),
      productIds: resolvedPayload.productIds,
      currencies: resolvedPayload.currencies,
      exportMode: "separate",
      templateCategory: registry?.categories?.[0]?.key || "travel",
    };
    onEditCustomScope(seed);
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setLocalError("");
    if (preview.error || preview.currencyError) {
      setLocalError(preview.error || preview.currencyError);
      return;
    }
    if (!preview.displayable.length) {
      setLocalError("当前选品范围没有可展示的商品。");
      return;
    }
    setSubmitting(true);
    onError("");
    try {
      const { share } = await catalogApi(
        "/api/catalog/factory/shares",
        jsonBody("POST", {
          source: resolvedPayload.source,
          filters: resolvedPayload.filters,
          productIds: resolvedPayload.productIds,
          currencies: resolvedPayload.currencies,
          presetId: resolvedPayload.presetId,
          customerLabel,
          title,
          customerContact,
          customerId: customer?.id,
          expiresInDays: expiresInDays === "0" ? 0 : Number(expiresInDays),
          password: password.trim() || undefined,
          maxViews: maxViews === "" ? 0 : Number(maxViews),
          showSecondaryCurrency,
          watermarkEnabled,
          watermarkText,
          allowPdfDownload,
          keepDynamic: resolvedPayload.source === "filters" && keepDynamic,
          lockQuote: !keepDynamic && expiresInDays !== "0" && lockQuote,
          note,
        }),
      );
      setCreated({ share, plainPassword: password.trim() });
      await onCreated();
      onNotice(`已为「${share.customerLabel}」生成客户专属链接（#${share.shortCode}）。`);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyText(text: string, type: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(""), 2000);
    } catch {
      onError("无法访问剪贴板，请手动选中复制。");
    }
  }

  const advancedSummary = [
    watermarkEnabled ? "全屏水印开" : "无水印",
    allowPdfDownload ? "允许下PDF" : "仅在线浏览",
    showSecondaryCurrency
      ? `${resolvedPayload.currencies.primary}+${resolvedPayload.currencies.secondary}`
      : resolvedPayload.currencies.primary,
    password.trim() ? "已设密码" : "免密",
    lockQuote && !keepDynamic && expiresInDays !== "0" ? "锁价" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className="fixed inset-0 z-80 flex items-center justify-center bg-slate-950/45 p-3 sm:p-6"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="f-heading-icon">
              <Link2 size={15} />
            </span>
            <h2 className="text-base font-semibold text-slate-950">
              {created ? "客户专属链接已生成" : "发客户专属防扩散链接"}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <X className="size-4" />
            关闭
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {created ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                客户标识：<strong>{created.share.customerLabel}</strong> · 溯源码{" "}
                <strong className="font-mono">#{created.share.shortCode}</strong>
                {created.plainPassword ? ` · 访问密码：${created.plainPassword}` : " · 免密访问"}
              </div>

              <WhatsAppChannelBar
                channels={whatsappChannels}
                value={copyWaCode}
                onChange={onCopyWaCode}
                label="归属 WA 号码"
              />

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">专属链接（直接发给客户）</span>
                <input
                  type="text"
                  readOnly
                  value={buildShareUrl(created.share.token, publicOrigin, copyWaCode)}
                  onFocus={(e) => e.target.select()}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">英文发客话术（可直接粘贴发 WhatsApp）</span>
                <textarea
                  readOnly
                  rows={6}
                  className="f-textarea"
                  value={buildCustomerMessage(created.share, created.plainPassword, publicOrigin, copyWaCode)}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  className="f-button primary f-button-sm"
                  onClick={() => copyText(buildShareUrl(created.share.token, publicOrigin, copyWaCode), "url")}
                >
                  {copiedType === "url" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedType === "url" ? "已复制链接" : "复制链接"}
                </button>
                <button
                  type="button"
                  className="f-button f-button-sm"
                  onClick={() =>
                    copyText(buildCustomerMessage(created.share, created.plainPassword, publicOrigin, copyWaCode), "msg")
                  }
                >
                  {copiedType === "msg" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedType === "msg" ? "已复制话术" : "复制英文话术"}
                </button>
                <a
                  className="f-button f-button-sm"
                  href={appendWhatsAppParam(`/c/${created.share.token}`, copyWaCode)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={14} />
                  预览客户视角
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {customer && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
                  关联客户档案：<strong>{customer.name}</strong>
                </div>
              )}

              {/* Step 1: Select Scope */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    {presets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setScopeMode("preset")}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          scopeMode === "preset" ? "bg-[#0f274a] text-white" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        基于长期画册
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setScopeMode("custom")}
                      className={`rounded-md px-2.5 py-1 font-medium transition ${
                        scopeMode === "custom" ? "bg-[#0f274a] text-white" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      自定义选品
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={openEditorWithCurrent}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <SlidersHorizontal className="size-3.5" />
                    调整选品与币种
                  </button>
                </div>

                {scopeMode === "preset" && presets.length > 0 && (
                  <div className="mt-2.5">
                    <select
                      value={activePreset?.id || ""}
                      onChange={(e) => {
                        setSelectedPresetId(e.target.value);
                        const found = presets.find((p) => p.id === e.target.value);
                        if (found?.publication?.title) setTitle(found.publication.title);
                      }}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 outline-none focus:border-[#0f274a]"
                    >
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}（{p.currencies?.primary || "USD"}/{p.currencies?.secondary || "CNY"}）
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="truncate">
                    <strong className="text-slate-950 tabular-nums">{preview.displayable.length} 款</strong> ·{" "}
                    {preview.summary}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    {resolvedPayload.currencies.primary} + {resolvedPayload.currencies.secondary}
                  </span>
                </div>
              </div>

              {/* Step 2: Essential 3 Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">客户标识（必填，用于水印与溯源）</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    autoFocus
                    placeholder="例如：Lagos Ahmed / Al-Noor"
                    value={customerLabel}
                    onChange={(e) => setCustomerLabel(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">链接有效期</span>
                  <select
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
                    required
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0f274a]"
                  />
                </label>
              </div>

              {/* Step 3: Collapsible Advanced Settings */}
              <div className="rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-800">高级防扩散与报价设置</span>
                    <span className="ml-2 text-slate-500">{advancedSummary}</span>
                  </div>
                  {advancedOpen ? (
                    <ChevronUp className="size-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="size-4 text-slate-400" />
                  )}
                </button>

                {advancedOpen && (
                  <div className="space-y-3 border-t border-slate-100 p-3.5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {resolvedPayload.source === "filters" && (
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-600">款式范围</span>
                          <select
                            value={keepDynamic ? "dynamic" : "fixed"}
                            onChange={(e) => setKeepDynamic(e.target.value === "dynamic")}
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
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
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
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
                            className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => setPassword(randomPassword(6))}
                            className="h-9 shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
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
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        />
                      </label>
                    </div>

                    <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={showSecondaryCurrency}
                          onChange={(e) => setShowSecondaryCurrency(e.target.checked)}
                        />
                        <span>
                          同时展示主副币种（{resolvedPayload.currencies.primary} + {resolvedPayload.currencies.secondary}）
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={lockQuote && !keepDynamic && expiresInDays !== "0"}
                          disabled={keepDynamic || expiresInDays === "0"}
                          onChange={(e) => setLockQuote(e.target.checked)}
                        />
                        <span>有效期内固定当前报价（仅固定款式 + 非长期有效可用）</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={watermarkEnabled}
                          onChange={(e) => setWatermarkEnabled(e.target.checked)}
                        />
                        <span>开启全屏客户专属防抄款水印</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={allowPdfDownload}
                          onChange={(e) => setAllowPdfDownload(e.target.checked)}
                        />
                        <span>允许客户在网页内下载带水印 PDF（默认关闭）</span>
                      </label>
                    </div>

                    {watermarkEnabled && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">自定义水印文字（留空自动生成）</span>
                        <input
                          type="text"
                          maxLength={80}
                          placeholder="留空自动生成：客户标识 · #溯源码 · 日期"
                          value={watermarkText}
                          onChange={(e) => setWatermarkText(e.target.value)}
                          className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        />
                      </label>
                    )}

                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-600">内部备注（客户不可见）</span>
                      <input
                        type="text"
                        maxLength={300}
                        placeholder="例如：广交会新客，重点看 PU 旅行包"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      />
                    </label>
                  </div>
                )}
              </div>

              {(localError || preview.error || preview.currencyError) && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {localError || preview.error || preview.currencyError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button type="button" disabled={submitting} onClick={onClose} className="f-button f-button-sm">
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting || !customerLabel.trim() || !preview.displayable.length || !!preview.error}
                  className="f-button primary f-button-sm"
                >
                  {submitting ? "正在生成…" : "立即生成客户专属链接"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
