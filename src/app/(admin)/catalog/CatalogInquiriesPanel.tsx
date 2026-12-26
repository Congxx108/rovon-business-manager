"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { inquiryPiLabel } from "@/lib/catalog/inquiry-status";
import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  FileText,
  Inbox,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
} from "lucide-react";
import { CustomerQuickDrawer } from "@/components/customer-quick-drawer";
import { OrderQuickDrawer } from "@/components/order-quick-drawer";
import { detectCountryFromContact } from "@/lib/country-detection";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { catalogApi, jsonBody } from "./catalog-client-helpers";

export type CatalogInquiryItem = {
  productId: string;
  suffix: number;
  sku: string;
  orderCode: string;
  variantLabel: string;
  title: string;
  category: string;
  categoryEn?: string;
  businessLine?: string;
  imageUrl?: string;
  qty: number;
  colors?: string[];
  colorNames?: string[];
  unitPricePrimary: number | null;
  referenceCny: number | null;
};

export type CatalogInquiryRecord = {
  id: string;
  shortCode: string;
  shareId: string;
  shareShortCode: string;
  shareTitle: string;
  customerId: string | null;
  customerLabel: string;
  customerContact: string;
  waCode: string;
  orderMode: "ready_stock" | "oem";
  destination: string;
  currencyPrimary: string;
  currencySecondary: string | null;
  totalStyles: number;
  totalPcs: number;
  estPrimaryTotal: number | null;
  estCnyTotal: number | null;
  items: CatalogInquiryItem[];
  status: "new" | "quoted" | "ordered" | "archived";
  linkedPiId: string | null;
  piStatus?: "draft" | "issued" | "void" | null;
  piVersion?: number;
  linkedOrderId: string | null;
  createdAt: string;
  updatedAt: string;
};

const STATUS_META: Record<CatalogInquiryRecord["status"], { label: string; badgeClass: string }> = {
  new: { label: "新询盘", badgeClass: "bg-blue-50 text-blue-800 border-blue-200" },
  quoted: { label: "报价跟进", badgeClass: "bg-amber-50 text-amber-800 border-amber-200" },
  ordered: { label: "已转订单", badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  archived: { label: "已归档", badgeClass: "bg-slate-100 text-slate-600 border-slate-200" },
};

function formatTime(iso: string) {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Hong_Kong",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function CatalogInquiriesPanel({
  inquiries,
  busy = false,
  onRefresh,
  onNotice,
  onError,
}: {
  inquiries: CatalogInquiryRecord[];
  busy?: boolean;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [statusTab, setStatusTab] = useState<"all" | CatalogInquiryRecord["status"]>("all");
  const [search, setSearch] = useState("");
  const [workingId, setWorkingId] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);
  const [quickOrderId, setQuickOrderId] = useState<string | null>(null);
  const [linkingInquiry, setLinkingInquiry] = useState<CatalogInquiryRecord | null>(null);

  const counts = useMemo(() => {
    const out = { all: inquiries.length, new: 0, quoted: 0, ordered: 0, archived: 0 };
    for (const row of inquiries) {
      if (row.status in out) out[row.status] += 1;
    }
    return out;
  }, [inquiries]);

  const code = search.trim().toUpperCase().replace(/^#/, "");
  const exact = /^INQ-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4,6}$/.test(code);
  const [lookup, setLookup] = useState<{ code: string; rows: CatalogInquiryRecord[]; failed?: boolean }>();
  useEffect(() => {
    if (!exact) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      catalogApi("/api/catalog/factory/inquiries?search=" + encodeURIComponent(code), { signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setLookup({ code, rows: data.inquiries }); })
        .catch(() => { if (!controller.signal.aborted) setLookup({ code, rows: [], failed: true }); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [code, exact, inquiries]);

  const filtered = useMemo(() => {
    if (exact) return lookup?.code === code ? lookup.rows.filter(row => statusTab === "all" || row.status === statusTab) : [];
    const q = search.trim().toLowerCase().replace(/^#/, "");
    return inquiries.filter((row) => {
      if (statusTab !== "all" && row.status !== statusTab) return false;
      if (!q) return true;
      const haystack = [
        row.shortCode,
        row.shareShortCode,
        row.shareTitle,
        row.customerLabel,
        row.customerContact,
        row.destination,
        row.waCode,
        ...(row.items || []).flatMap((it) => [it.orderCode, it.sku, it.title]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [inquiries, statusTab, search, lookup, exact, code]);

  async function handleRefresh() {
    if (refreshing || busy) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "刷新展厅询盘失败");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleStatus(id: string, status: CatalogInquiryRecord["status"], label: string) {
    if (workingId || busy) return;
    setWorkingId(id);
    onError("");
    try {
      await catalogApi(`/api/catalog/factory/inquiries/${encodeURIComponent(id)}`, jsonBody("PATCH", { status }));
      await onRefresh();
      onNotice(`已将询盘状态更新为「${label}」。`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "状态更新失败");
    } finally {
      setWorkingId("");
    }
  }

  async function handleDelete(row: CatalogInquiryRecord) {
    if (workingId || busy) return;
    if (!window.confirm(`删除询盘 #${row.shortCode}？已生成的 PI 或订单不受影响。`)) return;
    setWorkingId(row.id);
    onError("");
    try {
      await catalogApi(`/api/catalog/factory/inquiries/${encodeURIComponent(row.id)}`, { method: "DELETE" });
      await onRefresh();
      onNotice(`已删除询盘 #${row.shortCode}。`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setWorkingId("");
    }
  }

  return (
    <section className="f-panel f-section" id="showroom-inquiries" aria-label="展厅回流询盘清单">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">展厅回流询盘（#INQ 选品单）</h2>
            {counts.new > 0 && (
              <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800 tabular-nums">
                {counts.new} 条待处理
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            按 #INQ 查询客户选品。点击 WhatsApp、复制或导出清单会留下选品记录。PI 草稿和已出具状态均不代表报价已发送。
          </p>
        </div>
        <button
          type="button"
          className="f-button"
          disabled={busy || refreshing}
          onClick={handleRefresh}
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          刷新询盘
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="询盘状态筛选">
          {(
            [
              ["all", `全部 (${counts.all})`],
              ["new", `新询盘 (${counts.new})`],
              ["quoted", `报价跟进 (${counts.quoted})`],
              ["ordered", `已转订单 (${counts.ordered})`],
              ["archived", `已归档 (${counts.archived})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={statusTab === key}
              onClick={() => setStatusTab(key)}
              className={`inline-flex h-8 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium transition ${
                statusTab === key
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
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
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索 #INQ-XXXX / 款号 / 客户 / 目的国"
            className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
          />
        </label>
      </div>

      <p className="mt-2 text-xs text-slate-500">状态计数与关键词搜索限最近 {inquiries.length} 条，完整询盘编号可查全部历史。</p>
      {exact && lookup?.code !== code ? <p role="status">正在查找询盘…</p> :
        exact && lookup?.failed ? <p role="alert">查询失败，请刷新重试。</p> : filtered.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-7 text-center">
          <Inbox className="size-6 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            {inquiries.length === 0 ? "暂无展厅回流询盘" : "当前筛选下没有匹配的询盘"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {inquiries.length === 0
              ? "当海外买家在 /c/[token] 展厅选款并点击 WhatsApp / 复制清单时，系统会自动记录到这里。"
              : "尝试清空搜索词或切换状态标签。"}
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {filtered.map((row) => {
            const meta = STATUS_META[row.status] || STATUS_META.new;
            const isWorking = workingId === row.id;
            return (
              <article
                key={row.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-950">#{row.shortCode}</span>
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      {row.linkedPiId && (
                        <span className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700">
                          {inquiryPiLabel(row.piStatus, row.piVersion)}
                        </span>
                      )}
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {row.orderMode === "oem" ? "定制 Logo (OEM)" : "现货批发"}
                      </span>
                      {row.waCode && (
                        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800">
                          WA: {row.waCode}
                        </span>
                      )}
                      <span className="text-xs text-slate-400 tabular-nums">{formatTime(row.createdAt)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                      <span>
                        来源：<strong className="font-medium text-slate-800">{row.shareTitle || `#${row.shareShortCode}`}</strong>
                        {row.shareShortCode ? ` (#${row.shareShortCode})` : ""}
                      </span>
                      {row.customerLabel && (
                        <span>
                          客户：
                          {row.customerId ? (
                            <button
                              type="button"
                              onClick={() => setQuickCustomer({ id: row.customerId!, name: row.customerLabel })}
                              className="cursor-pointer font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
                            >
                              {row.customerLabel}
                            </button>
                          ) : (
                            <strong className="font-medium text-slate-800">{row.customerLabel}</strong>
                          )}
                          {row.customerContact ? ` · ${row.customerContact}` : ""}
                        </span>
                      )}
                      {row.destination && <span>目的地：{row.destination}</span>}
                    </div>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="text-sm font-semibold text-slate-950">
                      {row.totalStyles} 款 · {row.totalPcs.toLocaleString("en-US")} pcs
                    </div>
                    <div className="text-xs text-slate-500">
                      {row.estPrimaryTotal !== null ? `参考 ${row.currencyPrimary} ${row.estPrimaryTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "待报价"}
                      {row.estCnyTotal !== null ? ` · ¥${Math.round(row.estCnyTotal).toLocaleString("en-US")}` : ""}
                    </div>
                  </div>
                </div>

                {/* Shortlisted SKU pills */}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(row.items || []).slice(0, 12).map((item, idx) => (
                    <div
                      key={`${item.productId}-${item.orderCode}-${idx}`}
                      className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2 py-1.5 text-xs"
                    >
                      {item.imageUrl ? (
                        <img
                          src={factoryImageSrc(item.imageUrl, 0, "thumb")}
                          alt={item.orderCode}
                          loading="lazy"
                          className="size-8 shrink-0 rounded border border-slate-200 bg-white object-contain"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900">
                          <span>#{item.orderCode}</span>
                          <span className="text-slate-400">×</span>
                          <span className="tabular-nums">{item.qty}</span>
                          {item.unitPricePrimary !== null && (
                            <span className="font-normal text-slate-500">
                              ({row.currencyPrimary} {item.unitPricePrimary})
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {[
                            item.variantLabel && item.variantLabel !== "Standard" ? item.variantLabel : null,
                            item.colorNames?.length ? `颜色: ${item.colorNames.join(", ")}` : "混色",
                            item.referenceCny ? `参考 ¥${item.referenceCny}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                    </div>
                  ))}
                  {(row.items || []).length > 12 && (
                    <span className="self-center text-xs text-slate-500">
                      等共 {row.items.length} 条款式…
                    </span>
                  )}
                </div>

                {/* Actions bar */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {row.linkedPiId ? (
                      <Link
                        href={`/trade-documents/${row.linkedPiId}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0f274a] px-3 text-xs font-semibold text-white transition hover:bg-[#173a6e]"
                      >
                        <FileText className="size-3.5" />
                        查看已生成 PI
                      </Link>
                    ) : (
                      <Link
                        href={`/trade-documents/new?type=pi&fromInquiry=${encodeURIComponent(row.id)}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0f274a] px-3 text-xs font-semibold text-white transition hover:bg-[#173a6e]"
                      >
                        <FileText className="size-3.5" />
                        一键生成 PI
                      </Link>
                    )}

                    {row.linkedOrderId ? (
                      <button
                        type="button"
                        onClick={() => setQuickOrderId(row.linkedOrderId)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100"
                      >
                        <Eye className="size-3.5" />
                        速览关联订单
                      </button>
                    ) : (
                      <Link
                        href={`/orders/new?fromInquiry=${encodeURIComponent(row.id)}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                      >
                        <ShoppingCart className="size-3.5" />
                        一键录订单
                      </Link>
                    )}

                    {row.customerId ? (
                      <Link
                        href={`/customers/${encodeURIComponent(row.customerId)}?tab=samples&fromInquiry=${encodeURIComponent(row.id)}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                      >
                        转样品单
                      </Link>
                    ) : null}

                    {row.linkedPiId && (
                      <Link
                        href={`/trade-documents/new?type=pi&fromInquiry=${encodeURIComponent(row.id)}`}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        另建新 PI
                      </Link>
                    )}

                    {!row.customerId ? (
                      <button
                        type="button"
                        disabled={isWorking || busy}
                        onClick={() => setLinkingInquiry(row)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
                      >
                        <UserPlus className="size-3.5" />
                        建档 / 关联客户
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isWorking || busy}
                        onClick={() => setLinkingInquiry(row)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Link2 className="size-3" />
                        换绑客户
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {row.status === "new" && (
                      <button
                        type="button"
                        disabled={isWorking || busy}
                        onClick={() => handleStatus(row.id, "quoted", "报价跟进")}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-3" />
                        转入报价跟进
                      </button>
                    )}
                    {row.status !== "archived" ? (
                      <button
                        type="button"
                        disabled={isWorking || busy}
                        onClick={() => handleStatus(row.id, "archived", "已归档")}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Archive className="size-3" />
                        归档
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isWorking || busy}
                        onClick={() => handleStatus(row.id, "new", "新询盘")}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        恢复
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isWorking || busy}
                      onClick={() => handleDelete(row)}
                      aria-label={`删除询盘 #${row.shortCode}`}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CustomerQuickDrawer
        key={quickCustomer?.id ?? "closed"}
        customerId={quickCustomer?.id ?? null}
        initialName={quickCustomer?.name}
        onClose={() => setQuickCustomer(null)}
      />
      <OrderQuickDrawer
        key={quickOrderId ?? "closed"}
        orderId={quickOrderId}
        onClose={() => setQuickOrderId(null)}
      />
      {linkingInquiry ? (
        <InquiryCustomerModal
          inquiry={linkingInquiry}
          onClose={() => setLinkingInquiry(null)}
          onLinked={async (message, customer) => {
            setLinkingInquiry(null);
            await onRefresh();
            onNotice(message);
            if (customer?.id) {
              setQuickCustomer({ id: customer.id, name: customer.name });
            }
          }}
        />
      ) : null}
    </section>
  );
}

type SearchCustomerHit = {
  id: string;
  name: string;
  contact: string | null;
  country: string | null;
  total_orders: number;
  total_sales_rmb: number;
};

function InquiryCustomerModal({
  inquiry,
  onClose,
  onLinked,
}: {
  inquiry: CatalogInquiryRecord;
  onClose: () => void;
  onLinked: (message: string, customer?: { id: string; name: string }) => Promise<void>;
}) {
  const [tab, setTab] = useState<"create" | "link">(inquiry.customerId ? "link" : "create");
  const [name, setName] = useState(inquiry.customerLabel || "");
  const [contact, setContact] = useState(inquiry.customerContact || "");
  const [country, setCountry] = useState(inquiry.destination || "");
  const [nextFollowDate, setNextFollowDate] = useState("");
  const [remark, setRemark] = useState("");
  const [countryTouched, setCountryTouched] = useState(Boolean(inquiry.destination));

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchCustomerHit[]>([]);
  const [loadingHits, setLoadingHits] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (tab !== "link") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingHits(true);
      fetch(`/api/customers/search?q=${encodeURIComponent(query.trim())}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => res.json())
        .then((data) => {
          if (!controller.signal.aborted) {
            setHits(Array.isArray(data?.customers) ? data.customers : []);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setHits([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingHits(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tab, query]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setErrMsg("");
    try {
      const data = await catalogApi(
        `/api/catalog/factory/inquiries/${encodeURIComponent(inquiry.id)}/customer`,
        jsonBody("POST", {
          mode: "create",
          name: name.trim(),
          contact: contact.trim(),
          country: country.trim(),
          nextFollowDate: nextFollowDate || null,
          remark: remark.trim(),
        }),
      );
      const cust = data?.customer as { id: string; name: string } | undefined;
      await onLinked(
        data?.existed
          ? `检测到已有客户「${cust?.name ?? name.trim()}」，已自动将询盘 #${inquiry.shortCode} 绑定到该客户。`
          : `已建档意向客户「${cust?.name ?? name.trim()}」并关联询盘 #${inquiry.shortCode}（已记入首条跟进）。`,
        cust,
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "建档失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  async function handleLinkExisting(cust: SearchCustomerHit) {
    if (saving) return;
    setSaving(true);
    setErrMsg("");
    try {
      await catalogApi(
        `/api/catalog/factory/inquiries/${encodeURIComponent(inquiry.id)}/customer`,
        jsonBody("POST", { mode: "link", customerId: cust.id }),
      );
      await onLinked(`已将询盘 #${inquiry.shortCode} 关联到客户「${cust.name}」。`, {
        id: cust.id,
        name: cust.name,
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "关联失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/35 px-4 py-6 backdrop-blur-[2px]"
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`询盘 #${inquiry.shortCode} 关联或建档客户`}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-900/20"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-950">
              关联 / 建档客户 · <span className="font-mono">#{inquiry.shortCode}</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {inquiry.totalStyles} 款 · {inquiry.totalPcs} pcs
              {inquiry.destination ? ` · 目的地 ${inquiry.destination}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            关闭
          </button>
        </div>

        <div className="mt-3 flex gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTab("create")}
            className={`flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === "create" ? "bg-white text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            建档为新意向客户
          </button>
          <button
            type="button"
            onClick={() => setTab("link")}
            className={`flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === "link" ? "bg-white text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            关联到已有客户
          </button>
        </div>

        {errMsg ? (
          <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errMsg}
          </div>
        ) : null}

        {tab === "create" ? (
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                客户名 / 公司名<span className="ml-0.5 text-rose-600">*</span>
                <input
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：Lagos Ahmed"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                联系方式（WhatsApp / 微信）
                <input
                  value={contact}
                  onChange={(e) => {
                    const next = e.target.value;
                    setContact(next);
                    if (!countryTouched) {
                      const detected = detectCountryFromContact(next);
                      if (detected) setCountry(detected);
                    }
                  }}
                  placeholder="+234 ...（自动识别国家）"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                国家 / 渠道
                <input
                  value={country}
                  onChange={(e) => {
                    setCountry(e.target.value);
                    setCountryTouched(true);
                  }}
                  placeholder="如 尼日利亚、加纳"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                下次跟进提醒（选填）
                <input
                  type="date"
                  value={nextFollowDate}
                  onChange={(e) => setNextFollowDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700">
              客户需求备注（选填）
              <textarea
                rows={2}
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="例如：需要压印 Logo，先报 EXW 价格"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-slate-900"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              若联系方式已存在，系统将自动绑定到原客户档案不重复建档；新客户会自动写入一条带 #{inquiry.shortCode} 选品摘要的跟进记录。
            </p>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0f274a] px-3.5 text-xs font-semibold text-white hover:bg-[#173a6e] disabled:opacity-50"
              >
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
                建档并绑定询盘
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入客户名 / 电话 / 国家 / 公司抬头搜索…"
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-slate-900"
              />
            </label>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {loadingHits ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在搜索客户…
                </div>
              ) : hits.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">未找到匹配客户，可切换到「建档为新意向客户」。</div>
              ) : (
                hits.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900">
                        {c.name}
                        <span className="ml-1.5 font-normal text-slate-400">
                          {c.total_orders > 0 ? `${c.total_orders} 单` : "意向"}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {[c.country, c.contact].filter(Boolean).join(" · ") || "无联系方式"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleLinkExisting(c)}
                      className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                    >
                      绑定
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
