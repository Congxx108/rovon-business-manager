"use client";

import Link from "next/link";
import { useState } from "react";
import { CustomerQuickDrawer } from "@/components/customer-quick-drawer";
import { MarkShippedForm } from "@/components/mark-shipped-form";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { Badge, Button, tableHeadClassName, tableRowClassName, tableShellClassName } from "@/components/ui";
import { classifyFollowDue } from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import type { DashboardData } from "@/lib/data";

type QueueTab = "balance" | "shipping" | "follow";

function PriorityBadge({ value }: { value: string }) {
  if (value === "优先跟进") return <Badge tone="danger">{value}</Badge>;
  if (value === "可跟进") return <Badge tone="warning">{value}</Badge>;
  return <Badge>{value}</Badge>;
}

export function DashboardActionQueue({ data }: { data: DashboardData }) {
  const defaultTab: QueueTab =
    data.pendingBalance.shippedUnpaidCount > 0 || data.pendingBalance.count > 0
      ? "balance"
      : data.pendingShipping.count > 0
        ? "shipping"
        : "follow";
  const [activeTab, setActiveTab] = useState<QueueTab>(defaultTab);
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);

  const tabs: Array<{ key: QueueTab; label: string; count: number; badgeTone?: "danger" | "warning" | "info" }> = [
    {
      key: "balance",
      label: "待收尾款",
      count: data.pendingBalance.count,
      badgeTone: data.pendingBalance.shippedUnpaidCount > 0 ? "danger" : "warning",
    },
    {
      key: "shipping",
      label: "待发货订单",
      count: data.pendingShipping.count,
      badgeTone: "info",
    },
    {
      key: "follow",
      label: "需跟进客户",
      count: data.dueFollowCustomers.length || data.followCustomers.length,
      badgeTone: data.dueTodayCount > 0 ? "warning" : undefined,
    },
  ];

  return (
    <section
      aria-label="今日处理队列"
      className="mt-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="待办工作队列切换">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition ${
                  active
                    ? "bg-[#0f274a] text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${
                    active
                      ? "bg-white/20 text-white"
                      : tab.badgeTone === "danger"
                        ? "bg-rose-100 text-rose-800"
                        : tab.badgeTone === "warning"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {formatNumber(tab.count)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          {activeTab === "balance" ? (
            <>
              <span className="tabular-nums">
                已收定金 <strong className="text-slate-900">{formatRmb(data.pendingBalance.depositTotal)}</strong> · 应收尾款{" "}
                <strong className="text-rose-700">{formatRmb(data.pendingBalance.balanceTotal)}</strong>
              </span>
              <Button href="/orders?pendingBalance=1" variant="secondary" className="h-8 px-3 text-xs">
                查看全部待收尾款
              </Button>
            </>
          ) : activeTab === "shipping" ? (
            <>
              <span className="tabular-nums">
                待发 <strong className="text-slate-900">{formatNumber(data.pendingShipping.quantityTotal)}</strong> 件 · 总额{" "}
                <strong className="text-slate-900">{formatRmb(data.pendingShipping.salesTotal)}</strong>（已结清{" "}
                <strong className="text-emerald-700">{formatNumber(data.pendingShipping.readyCount)}</strong> 笔）
              </span>
              <Button href="/orders?pendingShipping=1" variant="secondary" className="h-8 px-3 text-xs">
                查看全部待发货
              </Button>
            </>
          ) : (
            <>
              <span className="tabular-nums">
                到期/逾期提醒 <strong className="text-amber-800">{formatNumber(data.dueFollowCustomers.length)}</strong> 位
              </span>
              <Button href="/customers?dueOnly=1" variant="secondary" className="h-8 px-3 text-xs">
                查看全部跟进提醒
              </Button>
            </>
          )}
        </div>
      </div>

      {activeTab === "balance" ? (
        <div className="mt-3">
          {data.pendingBalance.shippedUnpaidCount > 0 ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-900">
              <Badge tone="danger">高危风控</Badge>
              <span>当前有 {data.pendingBalance.shippedUnpaidCount} 笔订单已发货但尚未结清尾款，请优先核对收款。</span>
            </div>
          ) : null}
          <div className={tableShellClassName}>
            <table className="w-full min-w-[880px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[15%]" />
                <col className="w-[21%]" />
                <col className="w-[13%]" />
                <col className="w-[14%]" />
                <col className="w-[12%]" />
                <col className="w-[11%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead className={tableHeadClassName}>
                <tr>
                  <th className="px-4 py-2.5 font-medium">订单 / 日期</th>
                  <th className="px-4 py-2.5 font-medium">客户 / 国家</th>
                  <th className="px-4 py-2.5 font-medium">订单总额</th>
                  <th className="px-4 py-2.5 font-medium">已收金额</th>
                  <th className="px-4 py-2.5 font-medium">应收尾款</th>
                  <th className="px-4 py-2.5 font-medium">发货状态</th>
                  <th className="px-4 py-2.5 text-right font-medium">快捷操作</th>
                </tr>
              </thead>
              <tbody>
                {data.pendingBalance.orders.length ? (
                  data.pendingBalance.orders.map((order) => {
                    const balance = computeOrderBalance(order);
                    return (
                      <tr
                        key={order.id}
                        className={`${tableRowClassName} ${balance.isShippedUnpaid ? "bg-rose-50/60" : ""}`}
                      >
                        <td className="px-4 py-2.5">
                          <OrderQuickTrigger
                            orderId={order.id}
                            orderNo={order.order_no}
                            isCancelled={false}
                          />
                          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">{formatDate(order.order_date)}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="truncate font-medium text-slate-900" title={order.customer_name ?? ""}>
                            {order.customer_name}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-slate-500">{order.country ?? "-"}</div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-800">
                          {formatRmb(balance.effectiveSales)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-700">
                          {formatRmb(balance.paidRmb)}
                          {order.payment_currency ? (
                            <span className="ml-1 text-xs text-slate-500">/{formatPaymentCurrency(order.payment_currency)}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-rose-700 whitespace-nowrap tabular-nums">
                          {formatRmb(balance.balanceRmb)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {balance.isShippedUnpaid ? (
                            <Badge tone="danger">已发未清</Badge>
                          ) : (
                            <ShippingStatusBadge value={order.shipping_status} />
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <RecordPaymentForm
                              key={order.updated_at}
                              orderId={order.id}
                              orderNo={order.order_no}
                              customerName={order.customer_name}
                              country={order.country}
                              salesAmountRmb={balance.effectiveSales}
                              paidAmountRmb={balance.paidRmb}
                              waivedAmountRmb={balance.waivedRmb}
                              defaultCurrency={order.payment_currency}
                              defaultRmbMethod={order.rmb_payment_method}
                              shippingStatus={order.shipping_status}
                              returnTo="/dashboard"
                              triggerLabel="收尾款"
                            />
                            <Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-2.5 text-xs">
                              编辑
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="px-4 py-8 text-center text-slate-500" colSpan={7}>
                      当前没有待收尾款订单
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {activeTab === "shipping" ? (
        <div className={`mt-3 ${tableShellClassName}`}>
          <table className="w-full min-w-[880px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[15%]" />
              <col className="w-[20%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[11%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-2.5 font-medium">订单 / 日期</th>
                <th className="px-4 py-2.5 font-medium">客户 / 国家</th>
                <th className="px-4 py-2.5 font-medium">品类 / 数量</th>
                <th className="px-4 py-2.5 font-medium">销售额</th>
                <th className="px-4 py-2.5 font-medium">收款状态</th>
                <th className="px-4 py-2.5 font-medium">发货状态</th>
                <th className="px-4 py-2.5 text-right font-medium">快捷操作</th>
              </tr>
            </thead>
            <tbody>
              {data.pendingShipping.orders.length ? (
                data.pendingShipping.orders.map((order) => {
                  const balance = computeOrderBalance(order);
                  return (
                    <tr key={order.id} className={tableRowClassName}>
                      <td className="px-4 py-2.5">
                        <OrderQuickTrigger
                          orderId={order.id}
                          orderNo={order.order_no}
                          isCancelled={false}
                        />
                        <div className="mt-0.5 text-xs text-slate-500 tabular-nums">{formatDate(order.order_date)}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="truncate font-medium text-slate-900" title={order.customer_name ?? ""}>
                          {order.customer_name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">{order.country ?? "-"}</div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="font-medium text-slate-800">{order.product_line ?? "-"}</span>
                        <span className="ml-1.5 text-xs text-slate-500 tabular-nums">× {formatNumber(order.quantity)}</span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold whitespace-nowrap tabular-nums text-slate-950">
                        {formatRmb(Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0))}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {balance.isPendingBalance ? (
                          <Badge tone="warning">待收 {formatRmb(balance.balanceRmb)}</Badge>
                        ) : (
                          <Badge tone="success">已结清</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <ShippingStatusBadge value={order.shipping_status} />
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {balance.isPendingBalance ? (
                            <RecordPaymentForm
                              key={order.updated_at}
                              orderId={order.id}
                              orderNo={order.order_no}
                              customerName={order.customer_name}
                              country={order.country}
                              salesAmountRmb={balance.effectiveSales}
                              paidAmountRmb={balance.paidRmb}
                              waivedAmountRmb={balance.waivedRmb}
                              defaultCurrency={order.payment_currency}
                              defaultRmbMethod={order.rmb_payment_method}
                              shippingStatus={order.shipping_status}
                              returnTo="/dashboard"
                              triggerLabel="先收尾款"
                            />
                          ) : (
                            <MarkShippedForm
                              orderId={order.id}
                              initialShipping={{
                                shipping_method: order.shipping_method,
                                shipping_company: order.shipping_company,
                                tracking_no: order.tracking_no,
                                shipping_date: order.shipping_date,
                                shipping_remark: order.shipping_remark,
                              }}
                              returnTo="/dashboard"
                              orderNo={order.order_no}
                              customerName={order.customer_name}
                              country={order.country}
                              quantity={order.quantity}
                              salesAmountRmb={Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0)}
                              paymentStatus={order.payment_status}
                              depositAmountRmb={Number(order.deposit_amount_rmb ?? 0)}
                              balanceRmb={balance.balanceRmb}
                            />
                          )}
                          <Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-2.5 text-xs">
                            编辑
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-500" colSpan={7}>
                    当前没有待发货订单
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {activeTab === "follow" ? (
        <div className="mt-3 space-y-3">
          {data.dueFollowCustomers.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.dueFollowCustomers.slice(0, 6).map((c) => {
                const due = classifyFollowDue(c.next_follow_date);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setQuickCustomer({ id: c.id, name: c.name })}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-left text-xs transition hover:border-blue-300 hover:bg-white"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-950">{c.name}</div>
                      <div className="truncate text-slate-500">
                        {c.country ?? "-"} · {c.last_follow_result || c.remark || "待跟进"}
                      </div>
                    </div>
                    <Badge tone={due.status === "overdue" ? "danger" : due.status === "today" ? "warning" : "info"}>
                      {due.label}
                    </Badge>
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className={tableShellClassName}>
            <table className="w-full min-w-[860px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[21%]" />
                <col className="w-[13%]" />
                <col className="w-[13%]" />
                <col className="w-[13%]" />
                <col className="w-[11%]" />
                <col className="w-[17%]" />
                <col className="w-[12%]" />
              </colgroup>
              <thead className={tableHeadClassName}>
                <tr>
                  <th className="px-4 py-2.5 font-medium">客户 / 国家</th>
                  <th className="px-4 py-2.5 font-medium">历史销售额</th>
                  <th className="px-4 py-2.5 font-medium">最近下单</th>
                  <th className="px-4 py-2.5 font-medium">下次联系</th>
                  <th className="px-4 py-2.5 font-medium">优先级</th>
                  <th className="px-4 py-2.5 font-medium">建议动作</th>
                  <th className="px-4 py-2.5 text-right font-medium">快捷操作</th>
                </tr>
              </thead>
              <tbody>
                {data.followCustomers.length ? (
                  data.followCustomers.map((customer) => {
                    const due = classifyFollowDue(customer.next_follow_date);
                    return (
                      <tr key={customer.id} className={tableRowClassName}>
                        <td className="px-4 py-2.5">
                          <Link href={`/customers/${customer.id}`} className="block truncate font-semibold text-slate-950 hover:text-blue-700 hover:underline">
                            {customer.name}
                          </Link>
                          <div className="mt-0.5 truncate text-xs text-slate-500">{customer.country ?? "-"}</div>
                        </td>
                        <td className="px-4 py-2.5 font-semibold whitespace-nowrap tabular-nums text-slate-950">
                          {formatRmb(Number(customer.total_sales_rmb ?? 0))}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          <div className="text-slate-800">{formatDate(customer.last_order_date)}</div>
                          {customer.days_since_last_order != null ? (
                            <div className="text-xs text-slate-500">距今 {customer.days_since_last_order} 天</div>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          {due.status === "overdue" ? (
                            <Badge tone="danger">{due.label}</Badge>
                          ) : due.status === "today" ? (
                            <Badge tone="warning">{due.label}</Badge>
                          ) : due.status === "soon" ? (
                            <Badge tone="info">{due.label}</Badge>
                          ) : (
                            <span className="text-slate-600">{formatDate(customer.next_follow_date)}</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <PriorityBadge value={customer.follow_priority} />
                        </td>
                        <td className="truncate px-4 py-2.5 text-slate-600" title={customer.follow_suggestion ?? ""}>
                          {customer.follow_suggestion ?? "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setQuickCustomer({ id: customer.id, name: customer.name })}
                            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100"
                          >
                            速览 / 跟进
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="px-4 py-8 text-center text-slate-500" colSpan={7}>
                      暂无需要跟进的客户
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <CustomerQuickDrawer
        key={quickCustomer?.id ?? "closed"}
        customerId={quickCustomer?.id ?? null}
        initialName={quickCustomer?.name}
        onClose={() => setQuickCustomer(null)}
      />
    </section>
  );
}
