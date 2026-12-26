import { Suspense } from "react";
import { FulfillmentQueue } from "@/components/fulfillment-queue";
import { CalendarDays, Info } from "lucide-react";
import { FilterForm } from "@/components/list-feedback";
import { ListPosition } from "@/components/list-position";
import Link from "next/link";
import { orderListHref } from "@/lib/order-navigation";
import { OrderActionNotice } from "@/components/order-action-notice";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusNote } from "@/components/status-note";
import { Button, inputClassName } from "@/components/ui";
import { DashboardActionQueue, DashboardPeriodLink, DashboardPeriodReset, DashboardQueueField } from "@/app/(admin)/dashboard/dashboard-action-queue";
import { DashboardCharts } from "@/app/(admin)/dashboard/dashboard-charts";
import { formatNumber, formatRmb } from "@/lib/format";
import { getDashboardData, type DashboardPeriod } from "@/lib/data";

export const dynamic = "force-dynamic";

const periods: Array<{ value: DashboardPeriod; label: string; title: string; href: string }> = [
  { value: "default_12m", label: "近 12 个月", title: "最近12个月 · 按月", href: "/dashboard" },
  { value: "this_month", label: "本月", title: "本月 · 按天", href: "/dashboard?period=this_month" },
  { value: "last_30d", label: "近 30 天", title: "最近30天 · 按天", href: "/dashboard?period=last_30d" },
  { value: "last_90d", label: "近 90 天", title: "最近90天 · 按天", href: "/dashboard?period=last_90d" },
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
  const today = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long" }).format(new Date());
  const isCustom = data.period.period === "custom";

  return (
      <div className="dashboard-layout space-y-6">
        <div>
          <PageHeader
            title="工作台"
            meta={<span className="flex items-center gap-1.5 text-[13px] text-slate-500"><CalendarDays aria-hidden size={15} />{today}</span>}
            actionHref="/orders/new"
            actionLabel="新增订单"
            secondaryActionHref="/trade-documents/new?type=pi"
            secondaryActionLabel="新建 PI"
          />
          <StatusNote configured={result.configured} error={result.error} />

          <OrderActionNotice />
          <Suspense fallback={null}><FulfillmentQueue/></Suspense>
          <ListPosition list="/dashboard" />
          <section aria-label="今日实时待办">
            <div className="ui-panel dashboard-tasks grid grid-cols-2">
              <Link href={orderListHref("ready")} className="rounded-xl">
                <StatCard
                  label="已结清待发"
                  value={formatNumber(data.pendingShipping.readyCount)}
                  hint={`全部待发 ${formatNumber(data.pendingShipping.count)} 笔`}
                  linked
                />
              </Link>
              <Link href={orderListHref("shippedUnpaid")} className="rounded-xl">
                <StatCard
                  label="已发未结清"
                  value={formatNumber(data.pendingBalance.shippedUnpaidCount)}
                  linked
                  hint={data.pendingBalance.shippedUnpaidCount ? "需优先核对尾款" : "暂无异常订单"}
                  tone={data.pendingBalance.shippedUnpaidCount > 0 ? "danger" : "default"}
                />
              </Link>
              <Link href={orderListHref("pendingBalance")} className="rounded-xl">
                <StatCard
                  label="待收尾款"
                  value={formatRmb(data.pendingBalance.balanceTotal)}
                  hint={`${formatNumber(data.pendingBalance.count)} 笔定金单`}
                  linked
                />
              </Link>
              <Link href="/customers?dueOnly=today" className="rounded-xl">
                <StatCard
                  label="到期及逾期跟进"
                  linked
                  value={formatNumber(data.dueTodayCount)}
                  hint="今日到期及已逾期客户"
                />
              </Link>
            </div>

            <DashboardActionQueue data={data} />
          </section>
        </div>

        <section
          aria-label="周期经营表现"
          className="ui-panel p-4 md:p-5"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-4">
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-lg font-semibold tracking-tight text-slate-950">周期经营表现</h2>
                <details className="metric-help relative">
                  <summary aria-label="查看统计口径" className="grid size-6 cursor-pointer list-none place-items-center rounded-full text-slate-500 hover:bg-slate-100">
                    <Info aria-hidden size={15} />
                  </summary>
                  <div className="absolute top-7 -left-24 z-20 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600 shadow-lg">
                    按下单日期统计，已排除取消和退款订单。销售额按人民币有效成交额汇总，销售件数为商品数量合计。平均订单金额为销售额除以成交订单数。
                  </div>
                </details>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {data.period.detail}
                {data.period.error ? <span className="ml-2 font-medium text-rose-600">{data.period.error}</span> : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100/90 p-1">
                {periods.map((item) => (
                  <DashboardPeriodLink
                    key={item.value}
                    href={item.href}
                    title={item.title}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      data.period.period === item.value
                        ? "bg-[#0f274a] text-white shadow-xs"
                        : "text-slate-600 hover:bg-white hover:text-slate-950"
                    }`}
                  >
                    {item.label}
                  </DashboardPeriodLink>
                ))}
              </div>

              <details open={isCustom} className="group relative">
                <summary
                  className={`inline-flex h-8 cursor-pointer list-none items-center rounded-lg border px-3 text-xs font-semibold transition ${
                    isCustom
                      ? "border-[#0f274a] bg-[#0f274a] text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  自定义范围
                </summary>
                <FilterForm key={activePeriod + (startDate ?? "") + (endDate ?? "")}
                  action="/dashboard"
                  className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:absolute sm:right-0 sm:z-20 sm:w-[340px] sm:bg-white sm:shadow-lg"
                >
                  <input type="hidden" name="period" value="custom" />
                  <DashboardQueueField />
                  <label className="min-w-0 flex-1 text-xs font-medium text-slate-600">
                    开始日期
                    <input
                      type="date"
                      name="startDate"
                      required
                      defaultValue={isCustom ? data.period.startDate : startDate ?? ""}
                      className={`${inputClassName} mt-1 h-8 min-w-0 text-xs`}
                    />
                  </label>
                  <label className="min-w-0 flex-1 text-xs font-medium text-slate-600">
                    结束日期
                    <input
                      type="date"
                      name="endDate"
                      required
                      defaultValue={isCustom ? data.period.endDate : endDate ?? ""}
                      className={`${inputClassName} mt-1 h-8 min-w-0 text-xs`}
                    />
                  </label>
                  <div className="flex w-full justify-end gap-2 pt-1">
                    {isCustom && <DashboardPeriodReset />}
                    <Button type="submit" className="h-8 px-3 text-xs">
                      应用范围
                    </Button>
                  </div>
                </FilterForm>
              </details>
            </div>
          </div>

          <div className="dashboard-summary-grid mt-4 grid">
            <StatCard label="销售额（¥）" value={formatRmb(data.totalSalesRmb)} />
            <StatCard label="成交订单" value={formatNumber(data.totalOrders)} />
            <StatCard label="销售件数" value={formatNumber(data.totalQuantity)} />
            <StatCard label="平均订单金额" value={formatRmb(data.averageOrderAmountRmb)} />
          </div>

          <div className="mt-4">
            <DashboardCharts period={data.period} monthlySales={data.monthlySales} countrySales={data.countrySales} />
          </div>
        </section>
      </div>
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
