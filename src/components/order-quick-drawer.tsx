"use client";

import { useQuickIntent, readQuick } from "@/components/intent";

import { useEffect, useState } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { SlideOverDrawer } from "@/components/slide-over-drawer";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { Badge, Button } from "@/components/ui";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { deliveryLabel } from "@/lib/fulfillment";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import type { Order, OrderItem, OrderPayment } from "@/lib/types";
import {
  buildOrderDocChain,
  tradeDocPdfHref,
  type LinkedTradeDocSummary,
} from "@/lib/trade-documents/order-linkage";
import Link from "next/link";
import { OrderNextAction } from "@/components/order-next-action";
import { orderEditHref } from "@/lib/order-navigation";

type QuickShipmentSummary = {
  id: string;
  batch_no: string;
  shipped_date: string | null;
  shipping_method: string | null;
  tracking_no: string | null;
  cartons: number | null;
  cbm: number | null;
  shipment_items?: { style_code: string; shipped_qty: number }[];
};

type QuickOrderPayload = {
  order: Order;
  items: OrderItem[];
  payments: OrderPayment[];
  tradeDocs: LinkedTradeDocSummary[];
  shipments?: QuickShipmentSummary[];
  attachmentCount: number;
};

export function OrderQuickTrigger({
  orderId,
  orderNo,
  isCancelled,
  legacyOrderNo,
  returnTo,
  onOpen,
}: {
  orderId: string;
  orderNo: string;
  isCancelled: boolean;
  legacyOrderNo?: string | null;
  returnTo?: string;
  onOpen?: (orderId: string, orderNo: string) => void;
}) {
  const quickIntent = useQuickIntent();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        {...quickIntent("/api/orders/" + encodeURIComponent(orderId) + "/quick")}
        onClick={() => (onOpen ? onOpen(orderId, orderNo) : setOpen(true))}
        title={legacyOrderNo ? `${orderNo}（原编号：${legacyOrderNo}）· 点击速览` : `${orderNo} · 点击速览`}
        className="order-quick-trigger inline-flex min-w-0 max-w-full cursor-pointer items-center font-semibold tabular-nums"
      >
        <span className={isCancelled ? "truncate line-through text-slate-500" : "truncate"}>
          {orderNo}
        </span>
      </button>
      {!onOpen && open ? (
        <OrderQuickDrawer returnTo={returnTo} orderId={orderId} initialOrderNo={orderNo} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

export function OrderQuickDrawer({
  orderId,
  initialOrderNo,
  returnTo,
  onClose,
}: {
  orderId: string | null;
  initialOrderNo?: string;
  returnTo?: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState("");
  const [data, setData] = useState<QuickOrderPayload | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    readQuick(`/api/orders/${encodeURIComponent(orderId)}/quick`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "加载订单速览失败");
        return json as QuickOrderPayload;
      })
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "加载订单速览失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  const order = data?.order?.id === orderId ? data.order : undefined;
  const balance = order ? computeOrderBalance(order) : null;

  return (
    <SlideOverDrawer
      open={Boolean(orderId)}
      title={order?.order_no || initialOrderNo || "订单速览"}
      subtitle={
        order
          ? [order.customer_name, order.country || "未填国家", formatDate(order.order_date)].join(" · ")
          : "正在读取订单详情…"
      }
      onClose={onClose}
      footer={
        orderId ? (
          <div className="flex flex-wrap items-center gap-2">
            {order ? <OrderNextAction order={order} returnTo={returnTo ?? "/orders"} paymentLabel="登记收款" /> : null}
            <Button href={orderEditHref(orderId, returnTo)} variant="secondary" className="h-8 px-3 text-xs">
              订单运营中心
            </Button>
            <Button href={`/trade-documents?order=${orderId}`} variant="secondary" className="h-8 px-3 text-xs">
              外贸单据
            </Button>
            {order?.customer_id ? (
              <Button href={`/customers/${order.customer_id}`} variant="ghost" className="h-8 px-2.5 text-xs">
                客户档案
              </Button>
            ) : null}
          </div>
        ) : null
      }
    >
      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-4 animate-spin" />
          正在读取订单明细与收款记录…
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      {order && balance && data ? (
        <div className="space-y-5">
          {/* Status + Money Summary */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <ShippingStatusBadge value={order.shipping_status} cancelled={order.is_refund_or_cancelled} />
              {order.is_refund_or_cancelled ? null : balance.isPendingBalance ? (
                <Badge tone="warning">待收尾款 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}</Badge>
              ) : (
                <Badge tone="success">已结清</Badge>
              )}
              {order.fulfillment_mode === "production" ? (
                <Link href={`/production?order=${order.id}`}>
                  <Badge tone={order.production_stage === "已完工" ? "success" : "info"}>
                    生产：{order.production_stage || "待排产"}
                  </Badge>
                </Link>
              ) : null}
              {deliveryLabel(order) ? (
                <Badge tone={deliveryLabel(order).includes("逾期") ? "danger" : "neutral"}>
                  {deliveryLabel(order)}
                </Badge>
              ) : null}
              {order.cost_status && order.cost_status !== "未填" ? (
                <Badge tone={order.cost_status === "已核实" ? "success" : "neutral"}>成本：{order.cost_status}</Badge>
              ) : null}
              {data.attachmentCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  <Paperclip className="size-3" />
                  {data.attachmentCount} 个凭证
                </span>
              ) : null}
            </div>

            {order.is_refund_or_cancelled ? (
              <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                <div>原单金额 {formatRmb(Number(order.sales_amount_rmb))} · {formatNumber(order.quantity)} 件</div>
                <div className="mt-1 text-xs">原付款状态 {order.payment_status || "—"} · 原发货状态 {order.shipping_status || "—"}</div>
                <p className="mt-2 text-xs text-slate-500">已退出履约队列，退款到账情况需另行核对。</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="text-[11px] text-slate-500">
                    {balance.contract ? `合同总额 (${balance.contract.currency})` : "订单总额"}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                    {balance.contract
                      ? `${balance.contract.currency} ${balance.contract.amount.toFixed(2)}`
                      : formatRmb(Number(order.sales_amount_rmb || 0))}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {balance.contract
                      ? `${formatRmb(Number(order.sales_amount_rmb || 0))} · ${formatNumber(order.quantity)} 件`
                      : `${formatNumber(order.quantity)} 件`}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="text-[11px] text-slate-500">累计实收 (RMB)</div>
                  <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                    {formatRmb(balance.paidRmb)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatPaymentCurrency(order.payment_currency) || order.payment_status}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <div className="text-[11px] text-slate-500">
                    {balance.contract ? `待收余款 (${balance.contract.currency})` : "待收尾款"}
                  </div>
                  <div className={`mt-0.5 text-base font-bold tabular-nums ${balance.balanceRmb > 0 ? "text-amber-700" : "text-slate-900"}`}>
                    {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
                    {balance.creditRmb > 0 && <small className="block">样费已抵 {formatRmb(balance.creditRmb)}</small>}
                  </div>
                  {balance.waivedRmb > 0 ? (
                    <div className="text-[11px] text-slate-500">减免 {formatRmb(balance.waivedRmb)}</div>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {/* Line Items */}
          <section>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">产品明细（{data.items.length}）</h3>
            <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {data.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.catalog_snapshot?.orderCode ? (
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">
                          #{item.catalog_snapshot.orderCode}
                        </span>
                      ) : null}
                      {item.manual_code && <strong>{item.manual_code}</strong>}
                      <span className="font-medium text-slate-900">{item.business_line === "clearance" ? "尾货 · " : item.business_line === "factory" ? "工厂 · " : ""}{item.product_line || "-"}</span>
                    </div>
                    {item.item_description || item.catalog_snapshot?.title || item.catalog_snapshot?.specification ? (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {[item.item_description, item.catalog_snapshot?.title, item.catalog_snapshot?.specification].filter(Boolean).join(" · ")}
                      </div>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold text-slate-950">¥{Number(item.sales_amount_rmb || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2 })}</div>
                    <div className="text-slate-500">{formatNumber(item.quantity)} 件{item.unit_price_rmb != null && " × ¥" + Number(item.unit_price_rmb).toFixed(2)}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Payment Records */}
          {data.payments.length > 0 ? (
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">收款流水（{data.payments.length}）</h3>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.payments.map((pay) => (
                  <div key={pay.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">
                        {formatDate(pay.payment_date)} · {pay.payment_type}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {[formatPaymentCurrency(pay.payment_currency), pay.rmb_payment_method, pay.remark].filter(Boolean).join(" · ") || "-"}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-semibold text-emerald-700 tabular-nums">
                      {formatRmb(Number(pay.amount_rmb || 0))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Confirmed Shipment Batches */}
          {data.shipments && data.shipments.length > 0 ? (
            <section>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  已发出货批次（{data.shipments.length}）
                </h3>
                <Link
                  href={`${orderEditHref(order.id, returnTo)}&tab=shipments`}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  管理批次 →
                </Link>
              </div>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.shipments.map((b) => {
                  const qty = (b.shipment_items ?? []).reduce((s, l) => s + l.shipped_qty, 0);
                  return (
                    <div key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900">{b.batch_no}</div>
                        <div className="truncate text-[11px] text-slate-500">
                          {[b.shipped_date, b.shipping_method, b.tracking_no, b.cartons ? `${b.cartons}箱` : null]
                            .filter(Boolean)
                            .join(" · ") || "已发货"}
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold text-slate-800 tabular-nums">{qty} 件</span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Shipping Info */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs">
            <h3 className="font-semibold text-slate-800">物流与备注</h3>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
              <div>
                <dt className="text-slate-400">联系方式</dt>
                <dd className="text-slate-800">{order.contact || "-"}</dd>
              </div>
              <div>
                <dt className="text-slate-400">发货日期</dt>
                <dd className="text-slate-800">{formatDate(order.shipping_date)}</dd>
              </div>
              <div>
                <dt className="text-slate-400">物流方式 / 货代</dt>
                <dd className="text-slate-800">
                  {[order.shipping_method, order.shipping_company].filter(Boolean).join(" · ") || "-"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">物流单号</dt>
                <dd className="font-mono text-slate-800">{order.tracking_no || "-"}</dd>
              </div>
            </dl>
            {order.shipping_remark ? (
              <p className="mt-2 border-t border-slate-200/80 pt-2 whitespace-pre-wrap text-slate-600">
                发货备注：{order.shipping_remark}
              </p>
            ) : null}
            {order.remark ? (
              <p className="mt-2 border-t border-slate-200/80 pt-2 whitespace-pre-wrap text-slate-700">
                订单备注：{order.remark}
              </p>
            ) : null}
          </section>

          {/* Linked Trade Docs Chain */}
          <section>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                外贸单据链（PI → CI → 装箱单）
              </h3>
              <Link
                href={`/trade-documents?order=${order.id}`}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                全部单据（{data.tradeDocs.length}）
              </Link>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {order.is_refund_or_cancelled && !data.tradeDocs.length && <span className="text-xs text-slate-500">暂无关联单据</span>}
              {buildOrderDocChain(order.id, data.tradeDocs).map((slot) => {
                const doc = slot.primary;
                if (order.is_refund_or_cancelled && !doc) return null;
                const isIssued = doc?.status === "issued";
                const isVoid = doc?.status === "void";
                return (
                  <div
                    key={slot.type}
                    className={`flex flex-col justify-between rounded-xl border p-2.5 text-xs ${
                      doc && !isVoid
                        ? isIssued
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-slate-200 bg-slate-50/80"
                        : "border-dashed border-slate-300 bg-white"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-slate-900">{slot.shortLabel}</span>
                        {doc ? (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                              isIssued
                                ? "bg-emerald-100 text-emerald-800"
                                : isVoid
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {isIssued ? `v${doc.current_version}` : isVoid ? "作废" : "草稿"}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">未建</span>
                        )}
                      </div>
                      {doc ? (
                        <div className="mt-1 truncate font-mono text-[11px] font-medium text-slate-800" title={doc.document_no}>
                          {doc.document_no}
                        </div>
                      ) : (
                        <div className="mt-1 text-[10px] leading-4 text-slate-400">
                          {slot.inheritedFromType ? `继承 ${slot.inheritedFromType.toUpperCase()}` : "从本单新建"}
                        </div>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5 border-t border-slate-200/60 pt-2">
                      {doc ? (
                        <>
                          <Link
                            href={`/trade-documents/${doc.id}`}
                            className="inline-flex h-6 items-center rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            编辑
                          </Link>
                          <a
                            href={tradeDocPdfHref(doc)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            PDF
                          </a>
                        </>
                      ) : (
                        <Link
                          href={slot.createHref}
                          className="inline-flex h-6 w-full items-center justify-center rounded border border-blue-200 bg-blue-50/80 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          + 生成{slot.shortLabel}
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}
