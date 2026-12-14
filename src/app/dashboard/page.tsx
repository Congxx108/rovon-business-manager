import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusNote } from "@/components/status-note";
import { Button, inputClassName } from "@/components/ui";
import { DashboardActionQueue } from "@/app/dashboard/dashboard-action-queue";
import { DashboardCharts } from "@/app/dashboard/dashboard-charts";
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
  const isCustom = data.period.period === "custom";

  return (
    <AppShell>
      <div className="dashboard-layout space-y-6">
        <div>
          <PageHeader
            title="工作台"
            description="上半区处理当日实时收款、发货与客户跟进；下半区按时间周期复盘销售额与国家分布。"
            actionHref="/orders/new"
            actionLabel="新增订单"
            secondaryActionHref="/trade-documents/new?type=pi"
            secondaryActionLabel="新建 PI"
          />
          <StatusNote configured={result.configured} error={result.error} />

          <section aria-label="今日实时待办">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Link href="/orders?pendingBalance=1&shippedUnpaid=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
                <StatCard
                  label="已发未清"
                  value={formatNumber(data.pendingBalance.shippedUnpaidCount)}
                  hint="高危：已发货未结清订单"
                  tone={data.pendingBalance.shippedUnpaidCount > 0 ? "danger" : "default"}
                />
              </Link>
              <Link href="/orders?pendingBalance=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
                <StatCard
                  label="待收尾款"
                  value={formatRmb(data.pendingBalance.balanceTotal)}
                  hint={`${formatNumber(data.pendingBalance.count)} 笔定金单`}
                  tone="warning"
                />
              </Link>
              <Link href="/orders?pendingShipping=1&ready=1" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
                <StatCard
                  label="可安排发货"
                  value={formatNumber(data.pendingShipping.readyCount)}
                  hint={`共 ${formatNumber(data.pendingShipping.count)} 笔待发（含未结清）`}
                  tone="info"
                />
              </Link>
              <Link href="/customers?dueOnly=today" className="rounded-2xl focus-visible:outline-2 focus-visible:outline-blue-600">
                <StatCard
                  label="今日到期及逾期跟进"
                  value={formatNumber(data.dueTodayCount)}
                  hint="优先联系到期老客与意向客户"
                  tone={data.dueTodayCount > 0 ? "warning" : "default"}
                />
              </Link>
            </div>

            <DashboardActionQueue data={data} />
          </section>
        </div>

        <section
          aria-label="周期经营表现"
          className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70 md:p-5"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-950">周期经营表现</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                统计范围：{data.period.detail}（已排除取消/退款订单）
                {data.period.error ? <span className="ml-2 font-medium text-rose-600">{data.period.error}</span> : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100/90 p-1">
                {periods.map((item) => (
                  <Link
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
                  </Link>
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
                <form
                  action="/dashboard"
                  className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:absolute sm:right-0 sm:z-20 sm:w-[340px] sm:bg-white sm:shadow-lg"
                >
                  <input type="hidden" name="period" value="custom" />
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
                    {isCustom ? (
                      <Button href="/dashboard" variant="secondary" className="h-8 px-3 text-xs">
                        重置
                      </Button>
                    ) : null}
                    <Button type="submit" className="h-8 px-3 text-xs">
                      应用范围
                    </Button>
                  </div>
                </form>
              </details>
            </div>
          </div>

          <div className="dashboard-summary-grid mt-4 grid gap-3">
            <StatCard label="总销售额 RMB" value={formatRmb(data.totalSalesRmb)} hint="有效成交额合计" tone="info" />
            <StatCard label="总订单数" value={formatNumber(data.totalOrders)} hint="有效订单笔数" />
            <StatCard label="总销售数量" value={formatNumber(data.totalQuantity)} hint="订单商品件数合计" />
            <StatCard label="平均订单金额" value={formatRmb(data.averageOrderAmountRmb)} hint="总销售额 / 总订单数" />
          </div>

          <div className="mt-4">
            <DashboardCharts period={data.period} monthlySales={data.monthlySales} countrySales={data.countrySales} />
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
