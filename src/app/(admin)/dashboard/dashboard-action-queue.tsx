"use client";

import { ArrowRight, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BuyerIntentRadar } from "@/components/buyer-intent-radar";
import { CustomerQuickDrawer } from "@/components/customer-quick-drawer";
import { deliveryLabel } from "@/lib/fulfillment";
import { OrderNextAction } from "@/components/order-next-action";
import { dashboardPeriodHref, dashboardQueue, orderEditHref, orderListHref, type QueueTab } from "@/lib/order-navigation";
import { LinkProgress } from "@/components/list-feedback";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { Badge, Button, tableHeadClassName, tableRowClassName, tableShellClassName } from "@/components/ui";
import { classifyFollowDue } from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import type { DashboardData } from "@/lib/data";

// The active queue changes via history.replaceState without re-rendering the server page.
export function DashboardPeriodLink({ href, title, className, children }: {
  href: string; title: string; className: string; children: React.ReactNode;
}) {
  const queue = dashboardQueue(useSearchParams().get("queue"));
  const target = dashboardPeriodHref(href, queue);
  return (
    <Link href={target} title={title} className={className} scroll={false}>
      <LinkProgress />
      {children}
    </Link>
  );
}

export function DashboardPeriodReset() {
  const queue = dashboardQueue(useSearchParams().get("queue"));
  return <Button href={dashboardPeriodHref("/dashboard", queue)} variant="secondary" className="h-8 px-3 text-xs">重置</Button>;
}

export function DashboardQueueField() {
  const queue = dashboardQueue(useSearchParams().get("queue"));
  return queue === "shipping" ? null : <input type="hidden" name="queue" value={queue} />;
}

function PriorityBadge({ value }: { value: string }) {
  if (value === "优先跟进") return <Badge tone="danger">{value}</Badge>;
  if (value === "可跟进") return <Badge tone="warning">{value}</Badge>;
  return <Badge>{value}</Badge>;
}

export function DashboardActionQueue({ data }: { data: DashboardData }) {
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);
  const params = useSearchParams();
  const activeTab = dashboardQueue(params.get("queue"));
  const returnTo = "/dashboard" + (params.size ? "?" + params.toString() : "");

  function selectTab(tab: QueueTab) {
    const next = new URLSearchParams(params.toString());
    if (tab === "shipping") next.delete("queue");
    else next.set("queue", tab);
    window.history.replaceState(null, "", next.size ? "/dashboard?" + next : "/dashboard");
  }

  const tabs: Array<{ key: QueueTab; label: string; count: number; badgeTone?: "danger" | "warning" | "info" }> = [
    {
      key: "shipping",
      label: "待发货订单",
      count: data.pendingShipping.count,
      badgeTone: "info",
    },
    {
      key: "balance",
      label: "待收尾款",
      count: data.pendingBalance.count,
      badgeTone: data.pendingBalance.shippedUnpaidCount > 0 ? "danger" : "warning",
    },
    {
      key: "follow",
      label: "需跟进客户",
      count: data.dueTodayCount,
      badgeTone: data.dueTodayCount > 0 ? "warning" : undefined,
    },
  ];

  return (
    <>
      {data.buyerIntentRadar.length > 0 ? (
        <div className="mt-4">
          <BuyerIntentRadar
            signals={data.buyerIntentRadar}
            onQuickView={(id, name) => setQuickCustomer({ id, name })}
            compact
          />
        </div>
      ) : null}
    <section
      aria-label="今日处理队列"
      className="ui-panel dashboard-queue mt-4 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="dashboard-queue-tabs" data-active={activeTab} role="group" aria-label="待办工作队列切换">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => selectTab(tab.key)}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-semibold"
              >
                <span>{tab.label}</span>
                <span
                  key={tab.count}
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

        <div className="dashboard-queue-summary flex flex-wrap items-center gap-3 text-xs text-slate-500">
          {activeTab === "balance" ? (
            <>
              <span className="tabular-nums">
                累计已收 <strong className="text-slate-900">{formatRmb(data.pendingBalance.depositTotal)}</strong> · 应收尾款{" "}
                <strong className="text-rose-700">{formatRmb(data.pendingBalance.balanceTotal)}</strong>
              </span>
              <Button href={orderListHref("pendingBalance")} variant="ghost" className="h-8 px-2 text-xs">
                查看全部待收尾款<ArrowRight className="ml-1.5 size-3.5" aria-hidden />
              </Button>
            </>
          ) : activeTab === "shipping" ? (
            <>
              <span className="tabular-nums">
                待发 <strong className="text-slate-900">{formatNumber(data.pendingShipping.quantityTotal)}</strong> 件 · 总额{" "}
                <strong className="text-slate-900">{formatRmb(data.pendingShipping.salesTotal)}</strong><span className="ready-total">（已结清{" "}
                <strong className="text-emerald-700">{formatNumber(data.pendingShipping.readyCount)}</strong> 笔）</span>
              </span>
              <Button href={orderListHref("pendingShipping")} variant="ghost" className="h-8 px-2 text-xs">
                查看全部待发货<ArrowRight className="ml-1.5 size-3.5" aria-hidden />
              </Button>
            </>
          ) : (
            <>
              <span className="tabular-nums">
                今日及逾期 <strong className="text-amber-800">{formatNumber(data.dueTodayCount)}</strong> 位
              </span>
              <Button href="/customers?dueOnly=today" variant="ghost" className="h-8 px-2 text-xs">
                查看今日及逾期<ArrowRight className="ml-1.5 size-3.5" aria-hidden />
              </Button>
            </>
          )}
        </div>
      </div>

      {data.pendingBalance.shippedUnpaidCount > 0 ? (
        <Link href={orderListHref("shippedUnpaid")} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 hover:bg-rose-100">
          <CircleAlert size={15} aria-hidden />
          <span>{data.pendingBalance.shippedUnpaidCount} 笔订单已发未结清，请核对尾款</span>
          <span className="ml-auto">查看订单 →</span>
        </Link>
      ) : null}

      {activeTab === "balance" ? (
        <div className="queue-content mt-3">
          <div className={tableShellClassName}>
            <table className="queue-orders w-full min-w-[880px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[16%]" />
                <col className="w-[17%]" />
                <col className="w-[13%]" />
                <col className="w-[14%]" />
                <col className="w-[12%]" />
                <col className="w-[13%]" />
                <col className="w-[15%]" />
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
                        data-order-id={order.id} data-version={order.updated_at} key={order.id + order.updated_at}
                        className={`${tableRowClassName} ${balance.isShippedUnpaid ? "bg-rose-50/60" : ""}`}
                      >
                        <td className="px-4 py-2.5">
                          <OrderQuickTrigger
                            returnTo={returnTo}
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
                        <td data-label="订单总额" className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-800">
                          {formatRmb(balance.effectiveSales)}
                        </td>
                        <td data-label="累计已收" className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-700">
                          {formatRmb(balance.paidRmb)}
                          {order.payment_currency ? (
                            <div className="text-xs text-slate-500">收款币种 {formatPaymentCurrency(order.payment_currency)}</div>
                          ) : null}
                        </td>
                        <td data-label="应收尾款" className="px-4 py-2.5 font-semibold text-rose-700 whitespace-nowrap tabular-nums">
                          {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {balance.isShippedUnpaid ? (
                            <Badge tone="danger">已发未结清</Badge>
                          ) : (
                            <ShippingStatusBadge value={order.shipping_status} />
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <OrderNextAction order={order} returnTo={returnTo} />
                            <Button href={orderEditHref(order.id, returnTo)} variant="ghost" className="h-8 px-2.5 text-xs">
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
        <div className={`queue-content mt-3 ${tableShellClassName}`}>
          <table className="queue-orders w-full min-w-[880px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[15%]" />
              <col className="w-[17%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[15%]" />
              <col className="w-[10%]" />
              <col className="w-[17%]" />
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
                    <tr data-order-id={order.id} data-version={order.updated_at} key={order.id + order.updated_at} className={tableRowClassName}>
                      <td className="px-4 py-2.5">
                        <OrderQuickTrigger
                          returnTo={returnTo}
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
                      <td data-label="销售额" className="px-4 py-2.5 font-semibold whitespace-nowrap tabular-nums text-slate-950">
                        {formatRmb(Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0))}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {balance.isPendingBalance ? (
                          <Badge tone="warning">待收 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}</Badge>
                        ) : (
                          <Badge tone="success">已结清</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <ShippingStatusBadge value={order.shipping_status} />
                        {order.fulfillment_mode==="production" && <div className="text-xs text-blue-800">{order.production_stage || "待排产"} · {deliveryLabel(order)}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <OrderNextAction order={order} returnTo={returnTo} paymentLabel="先收尾款" />
                          <Button href={orderEditHref(order.id, returnTo)} variant="ghost" className="h-8 px-2.5 text-xs">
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
        <div className="queue-content mt-3 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>今日、逾期及未来 7 天 · 最多 6 位</span>
            <Link href="/customers?dueOnly=1" className="text-blue-700">查看全部提醒 →</Link>
          </div>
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
          ) : <p className="text-sm text-slate-500">暂无到期或未来 7 天内的提醒</p>}

          <h3 className="text-sm font-semibold">建议联系</h3>
          <div className={tableShellClassName}>
            <table className="queue-follow w-full min-w-[860px] table-fixed text-left text-sm">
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
                        <td data-label="历史销售额" className="px-4 py-2.5 font-semibold whitespace-nowrap tabular-nums text-slate-950">
                          {formatRmb(Number(customer.total_sales_rmb ?? 0))}
                        </td>
                        <td data-label="最近下单" className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          <div className="text-slate-800">{formatDate(customer.last_order_date)}</div>
                          {customer.days_since_last_order != null ? (
                            <div className="text-xs text-slate-500">距今 {customer.days_since_last_order} 天</div>
                          ) : null}
                        </td>
                        <td data-label="下次联系" className="px-4 py-2.5 whitespace-nowrap tabular-nums">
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
    </>
  );
}
