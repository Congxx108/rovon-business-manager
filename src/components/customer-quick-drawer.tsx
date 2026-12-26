"use client";

import { readQuick } from "@/components/intent";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageSquarePlus, Send } from "lucide-react";
import { CustomerStageControl } from "@/components/customer-stage-control";
import { SlideOverDrawer } from "@/components/slide-over-drawer";
import { invalidateSwrPrefixes } from "@/components/swr-provider";
import { WaTemplatePicker } from "@/components/wa-template-picker";
import { Badge, Button, inputClassName, textareaClassName } from "@/components/ui";
import { summarizeCustomerFinancialRisk } from "@/lib/crm";
import { sampleStatusTone } from "@/lib/crm-timeline";
import {
  classifyFollowDue,
  FOLLOWUP_ACTION_TYPES,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_RESULT_OPTIONS,
  normalizeSecondaryContacts,
  whatsAppHrefFromContact,
} from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import type { Customer, CustomerFollowup, CustomerSample, Order } from "@/lib/types";
import type { CustomerInquiryRecord } from "@/lib/data";

type QuickDoc = {
  id: string;
  document_no: string;
  document_type: string;
  document_date: string;
  status: string;
  current_version?: number;
  currency: string;
};

type QuickPayload = {
  customer: Customer;
  recentOrders: Order[];
  recentFollowups: CustomerFollowup[];
  recentDocs: QuickDoc[];
  recentInquiries?: CustomerInquiryRecord[];
  recentSamples?: CustomerSample[];
  latestShare?: { id: string; token: string; shortCode: string; title: string } | null;
};

const DOC_TYPE_LABEL: Record<string, string> = {
  pi: "PI",
  ci: "CI",
  packing: "装箱单",
};

export function CustomerQuickDrawer({
  customerId,
  initialName,
  onClose,
}: {
  customerId: string | null;
  initialName?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(Boolean(customerId));
  const [error, setError] = useState("");
  const [data, setData] = useState<QuickPayload | null>(null);

  const [channel, setChannel] = useState<string>("WhatsApp");
  const [actionType, setActionType] = useState<string>("常规跟进");
  const [result, setResult] = useState<string>("已联系-有兴趣");
  const [summary, setSummary] = useState("");
  const [nextFollowDate, setNextFollowDate] = useState("");
  const [savingFollowup, setSavingFollowup] = useState(false);
  const [followNotice, setFollowNotice] = useState("");

  const reload = useCallback(async (id: string, usePreview = false) => {
    const url = "/api/customers/" + encodeURIComponent(id) + "/quick";
    const res = usePreview ? await readQuick(url) : await fetch(url, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "加载客户速览失败");
    return json as QuickPayload;
  }, []);

  useEffect(() => {
    if (!customerId) return;
    let active = true;
    reload(customerId, true)
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "加载客户速览失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId, reload]);

  async function handleAddFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId || !summary.trim() || savingFollowup) return;
    setSavingFollowup(true);
    setFollowNotice("");
    setError("");
    try {
      const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}/quick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          action_type: actionType,
          result,
          summary: summary.trim(),
          next_follow_date: nextFollowDate || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "跟进保存失败");
      setSummary("");
      setNextFollowDate("");
      setFollowNotice("已记录本次跟进，客户提醒已同步更新。");
      const refreshed = await reload(customerId);
      setData(refreshed);
      void invalidateSwrPrefixes("/api/customers");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "跟进保存失败");
    } finally {
      setSavingFollowup(false);
    }
  }

  const customer = data?.customer;
  const due = customer ? classifyFollowDue(customer.next_follow_date) : null;
  const waHref = customer ? whatsAppHrefFromContact(customer.contact) : null;
  const secondaryContacts = customer ? normalizeSecondaryContacts(customer.secondary_contacts) : [];
  const recentInquiries = data?.recentInquiries ?? [];
  const recentSamples = data?.recentSamples ?? [];
  const latestPi = (data?.recentDocs ?? []).find((d) => d.document_type === "pi" && d.status !== "void") ?? null;
  const latestSample = recentSamples.find((s) => s.status !== "已取消") ?? null;
  const risk = customer ? summarizeCustomerFinancialRisk(customer) : null;

  return (
    <SlideOverDrawer
      open={Boolean(customerId)}
      title={customer?.name || initialName || "客户速览"}
      subtitle={
        customer
          ? [customer.country || "未填国家", customer.contact || "无联系方式"].join(" · ")
          : "正在读取客户档案…"
      }
      onClose={onClose}
      footer={
        customerId ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button href={`/customers/${customerId}`} className="h-8 px-3 text-xs">
                打开完整档案
              </Button>
              <Button href={`/orders/new?customer=${customerId}`} variant="secondary" className="h-8 px-3 text-xs">
                新建订单
              </Button>
              <Button href={`/trade-documents/new?type=pi&customer=${customerId}`} variant="secondary" className="h-8 px-3 text-xs">
                新建 PI
              </Button>
              <Button href={`/catalog/shares?customer=${customerId}`} variant="ghost" className="h-8 px-2.5 text-xs">
                专属画册
              </Button>
            </div>
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                WhatsApp
              </a>
            ) : null}
          </>
        ) : null
      }
    >
      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-4 animate-spin" />
          正在读取客户资料…
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      {followNotice ? (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          {followNotice}
        </div>
      ) : null}

      {customer ? (
        <div className="space-y-5">
          {/* Badges + KPIs */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={customer.total_orders > 0 ? "success" : "info"}>
                {customer.total_orders > 0 ? customer.repurchase_status : "意向客户（未成单）"}
              </Badge>
              <Badge tone={customer.follow_priority === "优先跟进" ? "danger" : customer.follow_priority === "可跟进" ? "warning" : "neutral"}>
                {customer.follow_priority}
              </Badge>
              <Badge>{customer.customer_value_level}</Badge>
              {customer.wa_channel ? <Badge tone="info">{customer.wa_channel}</Badge> : null}
              {customer.lead_source ? <Badge>{customer.lead_source}</Badge> : null}
              {due && due.status !== "none" ? (
                <Badge tone={due.status === "overdue" ? "danger" : due.status === "today" ? "warning" : "info"}>
                  下次跟进：{due.label}
                </Badge>
              ) : null}
            </div>

            {customer.total_orders === 0 ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
                <span className="font-medium text-slate-600">商机阶段：</span>
                <CustomerStageControl
                  compact
                  customerId={customer.id}
                  totalOrders={customer.total_orders}
                  initialStage={customer.pipeline_stage}
                  initialLostReason={customer.lost_reason}
                  onUpdated={(nextStage, nextLostReason) => {
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            customer: {
                              ...prev.customer,
                              pipeline_stage: nextStage,
                              lost_reason: nextLostReason,
                            },
                          }
                        : prev,
                    );
                  }}
                />
              </div>
            ) : null}

            {risk && risk.hasRisk ? (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  risk.isUrgentShippedUnpaid
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-amber-200 bg-amber-50/80 text-amber-900"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
                  {risk.isUrgentShippedUnpaid ? (
                    <span>已发未结 {risk.shippedUnpaidCount} 单 · {formatRmb(risk.shippedUnpaidRmb)}</span>
                  ) : null}
                  {risk.unpaidBalanceRmb > 0 && !risk.isUrgentShippedUnpaid ? (
                    <span>当前待收尾款 {formatRmb(risk.unpaidBalanceRmb)}</span>
                  ) : null}
                  {risk.pendingShipCount > 0 ? <span>待发货 {risk.pendingShipCount} 单</span> : null}
                </div>
                <Link
                  href={`/orders?search=${encodeURIComponent(customer.contact || customer.name)}`}
                  className="font-semibold underline"
                >
                  去核对订单 →
                </Link>
              </div>
            ) : null}

            {Array.isArray(customer.tags) && customer.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {customer.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-blue-200/80 bg-blue-50/70 px-2 py-0.5 text-[11px] font-medium text-blue-800"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">历史订单</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {formatNumber(customer.total_orders)} 单
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">累计采购件数</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {formatNumber(customer.total_quantity)} 件
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">历史销售额</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {formatRmb(Number(customer.total_sales_rmb || 0))}
                </div>
              </div>
            </div>

            {customer.shipping_warehouse ? (
              <p className="rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2 text-xs whitespace-pre-wrap text-slate-700">
                货代/仓库：{customer.shipping_warehouse}
              </p>
            ) : null}

            {secondaryContacts.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {secondaryContacts.map((sc) => {
                  const scWa = sc.channel === "WhatsApp" || sc.channel === "电话" ? whatsAppHrefFromContact(sc.value) : null;
                  return (
                    <span
                      key={sc.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                    >
                      <strong className="text-slate-900">{sc.role}</strong>
                      <span>{sc.value}</span>
                      {scWa ? (
                        <a href={scWa} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 hover:underline">
                          WA
                        </a>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            ) : null}

            {customer.remark ? (
              <p className="rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2 text-xs whitespace-pre-wrap text-slate-700">
                备注：{customer.remark}
              </p>
            ) : null}
          </div>

          {/* Multi-language WhatsApp Quick Templates */}
          <WaTemplatePicker
            mode="inline"
            contact={customer.contact}
            context={{
              customerName: customer.name,
              country: customer.country,
              shareToken: data?.latestShare?.token ?? null,
              waChannel: customer.wa_channel ?? null,
              piNo: latestPi?.document_no ?? null,
              sampleSku: latestSample?.sku_summary ?? null,
              trackingNo: latestSample?.tracking_no ?? null,
              unpaidRmb: risk?.unpaidBalanceRmb ?? 0,
            }}
          />

          {/* Recent Samples */}
          {recentSamples.length > 0 ? (
            <section>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">最近样品 / 打样</h3>
                <Link href={`/customers/${customer.id}?tab=samples`} className="text-[11px] font-semibold text-blue-700 hover:underline">
                  管理样品 →
                </Link>
              </div>
              <div className="mt-2 space-y-1.5">
                {recentSamples.map((sp) => (
                  <div key={sp.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-slate-900">{sp.sku_summary}</span>
                      <Badge tone={sampleStatusTone(sp.status)}>{sp.status}</Badge>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {sp.sample_type} · {sp.quantity} 件
                      {sp.tracking_no ? ` · 单号 ${sp.tracking_no}` : ""}
                      {sp.shipped_date ? ` · 寄出 ${formatDate(sp.shipped_date)}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Inline Quick Follow-Up Form */}
          <form onSubmit={handleAddFollowup} className="space-y-2.5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <MessageSquarePlus className="size-3.5 text-blue-700" />
              快速登记跟进（不离开列表）
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className={`${inputClassName} mt-0! h-8! px-2! text-xs`}>
                {FOLLOWUP_CHANNELS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select value={actionType} onChange={(e) => setActionType(e.target.value)} className={`${inputClassName} mt-0! h-8! px-2! text-xs`}>
                {FOLLOWUP_ACTION_TYPES.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
              <select value={result} onChange={(e) => setResult(e.target.value)} className={`${inputClassName} mt-0! h-8! px-2! text-xs`}>
                {FOLLOWUP_RESULT_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="输入本次沟通要点（如：已发尼龙旅行包画册，客户看中 1012 等报价）"
              className={`${textareaClassName} mt-0! min-h-[60px] text-xs`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span className="shrink-0">下次提醒</span>
                <input
                  type="date"
                  value={nextFollowDate}
                  onChange={(e) => setNextFollowDate(e.target.value)}
                  className={`${inputClassName} mt-0! h-8! w-36! px-2! text-xs`}
                />
              </label>
              <Button type="submit" disabled={savingFollowup || !summary.trim()} className="h-8 px-3 text-xs">
                {savingFollowup ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Send className="mr-1 size-3" />}
                保存跟进
              </Button>
            </div>
          </form>

          {/* Recent Followups */}
          <section>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">最近跟进记录</h3>
            {data.recentFollowups.length ? (
              <div className="mt-2 space-y-2">
                {data.recentFollowups.map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-500">
                      <span className="font-medium text-slate-700">
                        {formatDate(item.follow_date)} · {item.channel} · {item.action_type}
                      </span>
                      {item.result ? <Badge tone="info">{item.result}</Badge> : null}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-700">{item.summary}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-400">暂无跟进记录</p>
            )}
          </section>

          {/* Recent Orders */}
          <section>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">最近订单</h3>
            {data.recentOrders.length ? (
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.recentOrders.map((order) => (
                  <Link
                    key={order.id}
                    href={`/orders/${order.id}/edit`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs transition hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{order.order_no}</div>
                      <div className="text-slate-500">
                        {formatDate(order.order_date)} · {order.product_line || "-"} · {order.quantity} 件
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-semibold text-slate-950">{formatRmb(Number(order.sales_amount_rmb || 0))}</div>
                      <div className="text-slate-500">{order.is_refund_or_cancelled ? "取消 / 退款" : order.shipping_status}</div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-400">暂无历史订单</p>
            )}
          </section>

          {/* Recent Inquiries */}
          {recentInquiries.length > 0 ? (
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">最近展厅选品询盘</h3>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {recentInquiries.map((inq) => (
                  <div key={inq.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900">
                        #{inq.shortCode} · {inq.totalStyles} 款 / {formatNumber(inq.totalPcs)} 件
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {formatDate(inq.createdAt)}
                        {inq.estPrimaryTotal !== null ? ` · ${inq.currencyPrimary} ${inq.estPrimaryTotal.toLocaleString("en-US")}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {inq.linkedPiId ? (
                        <Link
                          href={`/trade-documents/${inq.linkedPiId}`}
                          className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          PI
                        </Link>
                      ) : (
                        <Link
                          href={`/trade-documents/new?type=pi&fromInquiry=${encodeURIComponent(inq.id)}`}
                          className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          转PI
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Recent Trade Docs */}
          {data.recentDocs.length > 0 ? (
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">最近外贸单据</h3>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.recentDocs.map((doc) => {
                  const pdfHref = `/api/trade-documents/${doc.id}/pdf${doc.current_version ? `?version=${doc.current_version}` : ""}`;
                  return (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/trade-documents/${doc.id}`}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline"
                        >
                          {DOC_TYPE_LABEL[doc.document_type] || doc.document_type} · {doc.document_no}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {formatDate(doc.document_date)} {doc.currency ? `· ${doc.currency}` : ""}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          tone={doc.status === "issued" ? "success" : doc.status === "void" ? "danger" : "neutral"}
                        >
                          {doc.status === "issued"
                            ? `v${doc.current_version || 1}`
                            : doc.status === "void"
                              ? "作废"
                              : "草稿"}
                        </Badge>
                        <a
                          href={pdfHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          PDF
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}
