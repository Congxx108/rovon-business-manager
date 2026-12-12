import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { MarkShippedForm } from "@/components/mark-shipped-form";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusNote } from "@/components/status-note";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { Badge, Button, inputClassName, tableHeadClassName, tableRowClassName, tableShellClassName } from "@/components/ui";
import { DashboardCharts } from "@/app/dashboard/dashboard-charts";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { getDashboardData, type DashboardPeriod } from "@/lib/data";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { classifyFollowDue } from "@/lib/followups";

export const dynamic = "force-dynamic";

const periods: Array<{ value: DashboardPeriod; label: string; title: string; href: string }> = [
  { value: "default_12m", label: "默认", title: "最近12个月 · 按月", href: "/dashboard" },
  { value: "this_month", label: "本月", title: "本月 · 按天", href: "/dashboard?period=this_month" },
  { value: "last_30d", label: "最近30天", title: "最近30天 · 按天", href: "/dashboard?period=last_30d" },
  { value: "last_90d", label: "最近90天", title: "最近90天 · 按天", href: "/dashboard?period=last_90d" },
  { value: "this_year", label: "今年", title: "今年 · 按月", href: "/dashboard?period=this_year" },
];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: DashboardPeriod; startDate?: string; endDate?: string }>;
}) {
  const { period, startDate, endDate } = await searchParams;
  const activePeriod = isDashboardPeriod(period) ? period : "default_12m";
  const result = await getDashboardData({ period: activePeriod, startDate, endDate });
  const data = result.data;
  const isCustom = data.period.period === "custom";

  return (
    <AppShell>
      <div className="dashboard-layout">
      <PageHeader title="Dashboard 总览" description="展示有效订单、销售趋势、待发货订单和需要跟进的客户。" />
      <StatusNote configured={result.configured} error={result.error} />

      <section aria-label="今日待办" className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Link href="/orders?pendingBalance=1&shippedUnpaid=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
          <StatCard label="已发未清" value={formatNumber(data.pendingBalance.shippedUnpaidCount)} hint="检查已发货和部分发货订单" tone="danger" />
        </Link>
        <Link href="/orders?pendingBalance=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
          <StatCard label="待收尾款" value={formatRmb(data.pendingBalance.balanceTotal)} hint={`${data.pendingBalance.count} 笔订单`} tone="warning" />
        </Link>
        <Link href="/orders?pendingShipping=1&ready=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
          <StatCard label="可安排发货" value={formatNumber(data.pendingShipping.readyCount)} hint="付款已结清的待发货订单" tone="info" />
        </Link>
        <Link href="/customers?dueOnly=today" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
          <StatCard label="今日到期及逾期跟进" value={formatNumber(data.dueTodayCount)} hint="查看需要联系的客户" tone="warning" />
        </Link>
      </section>

      <div className="mb-4 rounded-2xl border border-slate-200 bg-white/90 p-3 shadow-sm shadow-slate-200/60">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-slate-100/80 p-1">
            {periods.map((item) => (
              <Link
                key={item.value}
                href={item.href}
                title={item.title}
                className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  data.period.period === item.value
                    ? "bg-[#0f274a] text-white shadow-sm shadow-blue-900/20"
                    : "text-slate-600 hover:bg-white hover:text-slate-950"
                }`}
              >
                {item.label}
              </Link>
            ))}
            <span
              title="自定义日期范围"
              className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                isCustom
                  ? "bg-[#0f274a] text-white shadow-sm shadow-blue-900/20"
                  : "text-slate-500"
              }`}
            >
              自定义
            </span>
          </div>

          <form action="/dashboard" className="dashboard-date-form">
            <input type="hidden" name="period" value="custom" />
            <label className="text-xs font-medium text-slate-600">
              开始日期
              <input
                type="date"
                name="startDate"
                required
                defaultValue={isCustom ? data.period.startDate : startDate ?? ""}
                className={`${inputClassName} mt-1 h-9 min-w-0`}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              结束日期
              <input
                type="date"
                name="endDate"
                required
                defaultValue={isCustom ? data.period.endDate : endDate ?? ""}
                className={`${inputClassName} mt-1 h-9 min-w-0`}
              />
            </label>
            <div className="dashboard-date-actions">
              <Button type="submit" className="h-9 px-3">应用</Button>
              <Button href="/dashboard" variant="secondary" className="h-9 px-3">清除</Button>
            </div>
          </form>
        </div>
        <div className="mt-2 flex flex-col gap-1 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>当前范围：{data.period.detail}</span>
          {data.period.error ? <span className="font-medium text-rose-600">{data.period.error}</span> : null}
        </div>
      </div>

      <section className="dashboard-summary-grid grid gap-4">
        <StatCard label="总销售额 RMB" value={formatRmb(data.totalSalesRmb)} hint="已排除取消/退款订单" tone="info" />
        <StatCard label="总订单数" value={formatNumber(data.totalOrders)} hint="已排除取消/退款订单" />
        <StatCard label="总销售数量" value={formatNumber(data.totalQuantity)} hint="订单总数量汇总" />
        <StatCard label="平均订单金额" value={formatRmb(data.averageOrderAmountRmb)} hint="总销售额 / 总订单数" />
      </section>

      <section className="mt-4 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white to-amber-50 p-4 shadow-sm shadow-amber-100/80">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-amber-950">待发货订单</h2>
            <p className="mt-1 text-sm text-amber-900">每天优先检查这里，避免漏发货或重复发货。此模块不受顶部销售时间筛选影响，始终显示当前未完成发货订单。</p>
          </div>
          <Button href="/orders?pendingShipping=1" variant="warning">查看全部待发货</Button>
        </div>
        <div className="dashboard-pending-grid mt-4 grid gap-3">
          <StatCard label="待发货订单数量" value={formatNumber(data.pendingShipping.count)} hint="未发货 / 备货中 / 部分发货" tone="warning" />
          <StatCard label="待发货订单总销售额" value={formatRmb(data.pendingShipping.salesTotal)} hint="已排除取消/退款订单" tone="warning" />
          <StatCard label="待发货订单总数量" value={formatNumber(data.pendingShipping.quantityTotal)} hint="待发货订单数量合计" tone="warning" />
        </div>
        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[1240px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
            <colgroup>
              <col className="w-[90px]" />
              <col className="w-[130px]" />
              <col className="w-[160px]" />
              <col className="w-[100px]" />
              <col className="w-[90px]" />
              <col className="w-[80px]" />
              <col className="w-[120px]" />
              <col className="w-[100px]" />
              <col className="w-[90px]" />
              <col className="w-[280px]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3 font-medium">订单日期</th>
                <th className="px-4 py-3 font-medium">订单编号</th>
                <th className="px-4 py-3 font-medium">客户名</th>
                <th className="px-4 py-3 font-medium">国家/渠道</th>
                <th className="px-4 py-3 font-medium">产品线</th>
                <th className="px-4 py-3 text-right font-medium">数量</th>
                <th className="px-4 py-3 text-right font-medium">销售额RMB</th>
                <th className="px-4 py-3 font-medium">发货状态</th>
                <th className="px-4 py-3 font-medium">编辑</th>
                <th className="px-4 py-3 font-medium">标记已发货</th>
              </tr>
            </thead>
            <tbody>
              {data.pendingShipping.orders.length ? (
                data.pendingShipping.orders.map((order) => (
                  <tr key={order.id} className={tableRowClassName}>
                    <td className="px-4 py-3">{formatDate(order.order_date)}</td>
                    <td className="truncate px-4 py-3 font-medium" title={order.order_no}>{order.order_no}</td>
                    <td className="truncate px-4 py-3" title={order.customer_name ?? ""}>{order.customer_name}</td>
                    <td className="truncate px-4 py-3" title={order.country ?? ""}>{order.country ?? "-"}</td>
                    <td className="truncate px-4 py-3" title={order.product_line ?? ""}>{order.product_line ?? "-"}</td>
                    <td className="px-4 py-3 text-right">{formatNumber(order.quantity)}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatRmb(Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0))}</td>
                    <td className="px-4 py-3"><ShippingStatusBadge value={order.shipping_status} /></td>
                    <td className="px-4 py-3"><Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-3">编辑</Button></td>
                    <td className="px-4 py-3">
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
                        balanceRmb={computeOrderBalance(order).balanceRmb}
                      />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="px-4 py-8 text-slate-500" colSpan={10}>当前没有待发货订单</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-rose-200/80 bg-gradient-to-br from-white to-rose-50/70 p-4 shadow-sm shadow-rose-100/70">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-rose-950">待收尾款订单</h2>
              {data.pendingBalance.shippedUnpaidCount > 0 ? (
                <Badge tone="danger">高危：{data.pendingBalance.shippedUnpaidCount} 笔已发货但未结清尾款</Badge>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-rose-900">
              坚持尾款结清才发货。此模块不受顶部销售时间筛选影响，始终追踪当前仍处于「定金」状态的订单；支持跨币种补录尾款并一键结清。
            </p>
          </div>
          <Button href="/orders?pendingBalance=1" variant="secondary">查看全部待收尾款</Button>
        </div>
        <div className="dashboard-pending-grid mt-4 grid gap-3">
          <StatCard
            label="待收尾款订单数"
            value={formatNumber(data.pendingBalance.count)}
            hint={data.pendingBalance.shippedUnpaidCount > 0 ? `其中 ${data.pendingBalance.shippedUnpaidCount} 笔已发货未结清` : "已排除取消/退款订单"}
            tone={data.pendingBalance.shippedUnpaidCount > 0 ? "danger" : "warning"}
          />
          <StatCard label="已收定金合计" value={formatRmb(data.pendingBalance.depositTotal)} hint="当前定金单累计已收 RMB" />
          <StatCard label="总应收尾款 RMB" value={formatRmb(data.pendingBalance.balanceTotal)} hint="订单总额 - 已收定金" tone="danger" />
        </div>
        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[1160px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
            <colgroup>
              <col className="w-[96px]" />
              <col className="w-[112px]" />
              <col className="w-[150px]" />
              <col className="w-[96px]" />
              <col className="w-[104px]" />
              <col className="w-[128px]" />
              <col className="w-[104px]" />
              <col className="w-[132px]" />
              <col className="w-[78px]" />
              <col className="w-[160px]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3 font-medium">订单日期</th>
                <th className="px-4 py-3 font-medium">订单编号</th>
                <th className="px-4 py-3 font-medium">客户名</th>
                <th className="px-4 py-3 font-medium">国家/渠道</th>
                <th className="px-4 py-3 text-right font-medium">订单总额</th>
                <th className="px-4 py-3 text-right font-medium">已收定金</th>
                <th className="px-4 py-3 text-right font-medium">应收尾款</th>
                <th className="px-4 py-3 font-medium">发货状态</th>
                <th className="px-4 py-3 font-medium">编辑</th>
                <th className="px-4 py-3 font-medium">登记收款 / 结清</th>
              </tr>
            </thead>
            <tbody>
              {data.pendingBalance.orders.length ? (
                data.pendingBalance.orders.map((order) => {
                  const balance = computeOrderBalance(order);
                  return (
                    <tr
                      key={order.id}
                      className={`${tableRowClassName} ${balance.isShippedUnpaid ? "bg-rose-50/70" : ""}`}
                    >
                      <td className="px-4 py-3">{formatDate(order.order_date)}</td>
                      <td className="truncate px-4 py-3 font-medium" title={order.order_no}>{order.order_no}</td>
                      <td className="truncate px-4 py-3" title={order.customer_name ?? ""}>{order.customer_name}</td>
                      <td className="truncate px-4 py-3" title={order.country ?? ""}>{order.country ?? "-"}</td>
                      <td className="px-4 py-3 text-right">{formatRmb(balance.effectiveSales)}</td>
                      <td className="px-4 py-3 text-right">
                        {formatRmb(balance.paidRmb)}
                        {order.payment_currency ? (
                          <span className="ml-1 text-xs text-slate-500">/{formatPaymentCurrency(order.payment_currency)}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-rose-700">{formatRmb(balance.balanceRmb)}</td>
                      <td className="px-4 py-3">
                        {balance.isShippedUnpaid ? (
                          <Badge tone="danger">已发货 · 未清</Badge>
                        ) : (
                          <ShippingStatusBadge value={order.shipping_status} />
                        )}
                      </td>
                      <td className="px-4 py-3"><Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-3">编辑</Button></td>
                      <td className="px-4 py-3">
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
                        />
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="px-4 py-8 text-slate-500" colSpan={10}>当前没有待收尾款订单</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-4">
        <DashboardCharts period={data.period} monthlySales={data.monthlySales} countrySales={data.countrySales} />
      </section>

      <section className="mt-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight">需要跟进客户列表</h2>
              {data.dueFollowCustomers.length > 0 ? (
                <Badge tone="warning">到期 / 逾期提醒：{data.dueFollowCustomers.length} 位</Badge>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-slate-500">此列表不受 Dashboard 时间范围影响，始终显示当前需要跟进的老客与意向客户。</p>
          </div>
          <Button href="/customers?dueOnly=1" variant="secondary" className="h-9 px-3 text-xs">查看全部到期提醒</Button>
        </div>

        {data.dueFollowCustomers.length > 0 ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.dueFollowCustomers.slice(0, 6).map((c) => {
              const due = classifyFollowDue(c.next_follow_date);
              return (
                <Link
                  key={c.id}
                  href={`/customers/${c.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-xs transition hover:border-blue-300 hover:bg-white"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-950">{c.name}</div>
                    <div className="truncate text-slate-500">{c.country ?? "-"} · {c.last_follow_result || c.remark || "待跟进"}</div>
                  </div>
                  <Badge tone={due.status === "overdue" ? "danger" : due.status === "today" ? "warning" : "info"}>
                    {due.label}
                  </Badge>
                </Link>
              );
            })}
          </div>
        ) : null}

        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[1160px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
            <colgroup>
              <col className="w-[230px]" />
              <col className="w-[108px]" />
              <col className="w-[132px]" />
              <col className="w-[116px]" />
              <col className="w-[126px]" />
              <col className="w-[118px]" />
              <col className="w-[104px]" />
              <col className="w-[226px]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-3.5 py-3 font-medium">客户名</th>
                <th className="px-3.5 py-3 font-medium">国家/渠道</th>
                <th className="px-3.5 py-3 text-right font-medium">历史销售额 RMB</th>
                <th className="px-3.5 py-3 font-medium">最近下单日期</th>
                <th className="px-3.5 py-3 text-right font-medium">距最近下单天数</th>
                <th className="px-3.5 py-3 font-medium">下次联系</th>
                <th className="px-3.5 py-3 font-medium">跟进优先级</th>
                <th className="px-3.5 py-3 font-medium">建议跟进动作</th>
              </tr>
            </thead>
            <tbody>
              {data.followCustomers.length ? (
                data.followCustomers.map((customer) => {
                  const due = classifyFollowDue(customer.next_follow_date);
                  return (
                    <tr key={customer.id} className={tableRowClassName}>
                      <td className="overflow-hidden px-3.5 py-3 font-medium" title={customer.name}>
                        <Link href={`/customers/${customer.id}`} className="block truncate underline underline-offset-4">
                          {customer.name}
                        </Link>
                      </td>
                      <td className="truncate px-3.5 py-3" title={customer.country ?? ""}>{customer.country ?? "-"}</td>
                      <td className="px-3.5 py-3 text-right font-medium tabular-nums">{formatRmb(Number(customer.total_sales_rmb ?? 0))}</td>
                      <td className="px-3.5 py-3 tabular-nums">{formatDate(customer.last_order_date)}</td>
                      <td className="px-3.5 py-3 text-right tabular-nums">{customer.days_since_last_order ?? "-"}</td>
                      <td className="px-3.5 py-3 tabular-nums">
                        {due.status === "overdue" ? (
                          <Badge tone="danger">{due.label}</Badge>
                        ) : due.status === "today" ? (
                          <Badge tone="warning">{due.label}</Badge>
                        ) : due.status === "soon" ? (
                          <Badge tone="info">{due.label}</Badge>
                        ) : (
                          formatDate(customer.next_follow_date)
                        )}
                      </td>
                      <td className="px-3.5 py-3"><PriorityBadge value={customer.follow_priority} /></td>
                      <td className="truncate px-3.5 py-3 text-slate-600" title={customer.follow_suggestion ?? ""}>{customer.follow_suggestion ?? "-"}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="px-4 py-8 text-slate-500" colSpan={8}>暂无需要跟进的客户</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      </div>
    </AppShell>
  );
}

function isDashboardPeriod(value?: string): value is DashboardPeriod {
  return value === "default_12m"
    || value === "this_month"
    || value === "last_30d"
    || value === "last_90d"
    || value === "this_year"
    || value === "custom";
}

function PriorityBadge({ value }: { value: string }) {
  if (value === "优先跟进") return <Badge tone="danger">{value}</Badge>;
  if (value === "可跟进") return <Badge tone="warning">{value}</Badge>;
  return <Badge>{value}</Badge>;
}
