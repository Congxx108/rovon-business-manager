"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Eye, Loader2, Paperclip } from "lucide-react";
import { SlideOverDrawer } from "@/components/slide-over-drawer";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { Badge, Button } from "@/components/ui";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import type { Order, OrderItem, OrderPayment } from "@/lib/types";

type QuickOrderPayload = {
  order: Order;
  items: OrderItem[];
  payments: OrderPayment[];
  tradeDocs: Array<{
    id: string;
    document_no: string;
    document_type: string;
    document_date: string;
    status: string;
  }>;
  attachmentCount: number;
};

const DOC_TYPE_LABEL: Record<string, string> = {
  pi: "PI",
  ci: "CI",
  packing: "装箱单",
};

export function OrderQuickTrigger({
  orderId,
  orderNo,
  isCancelled,
  legacyOrderNo,
}: {
  orderId: string;
  orderNo: string;
  isCancelled: boolean;
  legacyOrderNo?: string | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={legacyOrderNo ? `${orderNo}（原编号：${legacyOrderNo}）· 点击速览` : `${orderNo} · 点击速览`}
        className="group inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 text-left font-medium hover:text-blue-700"
      >
        <span className={isCancelled ? "truncate line-through text-slate-400" : "truncate underline decoration-slate-300 underline-offset-4 group-hover:decoration-blue-500"}>
          {orderNo}
        </span>
        <Eye className="size-3 shrink-0 text-slate-400 opacity-0 transition group-hover:opacity-100" />
      </button>
      {open ? (
        <OrderQuickDrawer orderId={orderId} initialOrderNo={orderNo} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

export function OrderQuickDrawer({
  orderId,
  initialOrderNo,
  onClose,
}: {
  orderId: string | null;
  initialOrderNo?: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState("");
  const [data, setData] = useState<QuickOrderPayload | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    fetch(`/api/orders/${encodeURIComponent(orderId)}/quick`, { cache: "no-store" })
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

  const order = data?.order;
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
            <Button href={`/orders/${orderId}/edit`} className="h-8 px-3 text-xs">
              编辑订单 / 凭证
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

      {order && balance ? (
        <div className="space-y-5">
          {/* Status + Money Summary */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <ShippingStatusBadge value={order.shipping_status} />
              {order.is_refund_or_cancelled ? (
                <Badge tone="danger">取消/退款</Badge>
              ) : balance.isPendingBalance ? (
                <Badge tone="warning">待收尾款 {formatRmb(balance.balanceRmb)}</Badge>
              ) : (
                <Badge tone="success">已结清</Badge>
              )}
              {data.attachmentCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  <Paperclip className="size-3" />
                  {data.attachmentCount} 个凭证
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">订单总额</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {formatRmb(Number(order.sales_amount_rmb || 0))}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{formatNumber(order.quantity)} 件</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">累计实收</div>
                <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                  {formatRmb(balance.paidRmb)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {formatPaymentCurrency(order.payment_currency) || order.payment_status}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-500">待收尾款</div>
                <div className={`mt-0.5 text-base font-bold tabular-nums ${balance.balanceRmb > 0 ? "text-amber-700" : "text-slate-900"}`}>
                  {formatRmb(balance.balanceRmb)}
                </div>
                {balance.waivedRmb > 0 ? (
                  <div className="text-[11px] text-slate-500">减免 {formatRmb(balance.waivedRmb)}</div>
                ) : null}
              </div>
            </div>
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
                      <span className="font-medium text-slate-900">{item.product_line || "-"}</span>
                    </div>
                    {item.catalog_snapshot?.title || item.catalog_snapshot?.specification ? (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {[item.catalog_snapshot.title, item.catalog_snapshot.specification].filter(Boolean).join(" · ")}
                      </div>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold text-slate-950">{formatRmb(Number(item.sales_amount_rmb || 0))}</div>
                    <div className="text-slate-500">{formatNumber(item.quantity)} 件</div>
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

          {/* Linked Trade Docs */}
          {data.tradeDocs.length > 0 ? (
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">关联外贸单据</h3>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.tradeDocs.map((doc) => (
                  <Link
                    key={doc.id}
                    href={`/trade-documents/${doc.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-900">
                      {DOC_TYPE_LABEL[doc.document_type] || doc.document_type} · {doc.document_no}
                    </span>
                    <span className="text-slate-500 tabular-nums">{formatDate(doc.document_date)}</span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}
