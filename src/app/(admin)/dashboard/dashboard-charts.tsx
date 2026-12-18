"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, formatRmb } from "@/lib/format";
import type { DashboardData } from "@/lib/data";

type DashboardChartsProps = {
  period: DashboardData["period"];
  monthlySales: DashboardData["monthlySales"];
  countrySales: DashboardData["countrySales"];
};

const chartMotion = { isAnimationActive: "auto", animationBegin: 0, animationDuration: 400 } as const;
const colors = ["#0f274a", "#2563eb", "#059669", "#d97706", "#7c3aed", "#64748b"];

export function DashboardCharts({ period, monthlySales, countrySales }: DashboardChartsProps) {
  const topCountries = countrySales.slice(0, 10);
  const countryShare = buildCountryShare(countrySales);
  const dateLabel = period.grain === "day" ? "日期" : "月份";
  return (
    <div className="space-y-5">
      <section className="grid gap-5 xl:grid-cols-2">
        <ChartCard title={period.salesChartTitle}>
          {monthlySales.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart syncId="sales-period" data={monthlySales} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e8ecf2" strokeDasharray="4 4" />
                <XAxis axisLine={false} tickLine={false} dataKey="month" tick={{ fontSize: 12 }} minTickGap={18} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(value) => compactMoney(Number(value))} tick={{ fontSize: 12 }} width={68} />
                <Tooltip formatter={(value) => formatRmb(Number(value))} labelFormatter={(label) => `${dateLabel}：${label}`} />
                <Line {...chartMotion} type="monotone" dataKey="sales" name="销售额" stroke="#16181b" strokeWidth={2.25} dot={monthlySales.length === 1} activeDot={{ r: 4, strokeWidth: 2, fill: "white", stroke: "#16181b" }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart message="暂无订单数据，请先新增订单或导入历史订单" />
          )}
        </ChartCard>

        <ChartCard title={period.quantityChartTitle}>
          {monthlySales.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart syncId="sales-period" data={monthlySales} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e8ecf2" strokeDasharray="4 4" />
                <XAxis axisLine={false} tickLine={false} dataKey="month" tick={{ fontSize: 12 }} minTickGap={18} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(value) => formatNumber(Number(value))} tick={{ fontSize: 12 }} width={68} />
                <Tooltip cursor={{ fill: "#eff6ff" }} formatter={(value) => `${formatNumber(Number(value))} 件`} labelFormatter={(label) => `${dateLabel}：${label}`} />
                <Bar {...chartMotion} maxBarSize={48} dataKey="quantity" name="数量" fill="#2563eb" activeBar={{ fill: "#1d4ed8" }} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart message="暂无数量趋势数据" />
          )}
        </ChartCard>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <ChartCard title="国家销售额排行" description="默认显示销售额前 10 个国家/渠道">
          {topCountries.length ? (
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={topCountries} layout="vertical" margin={{ top: 10, right: 20, left: 20, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickFormatter={(value) => compactMoney(Number(value))} tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="country" tick={{ fontSize: 12 }} width={92} />
                <Tooltip formatter={(value) => formatRmb(Number(value))} />
                <Bar {...chartMotion} maxBarSize={48} dataKey="sales" name="销售额" fill="#059669" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart message="暂无国家销售数据" />
          )}
        </ChartCard>

        <ChartCard title="国家销售额占比" description="超过 6 个国家时，前 5 外合并为其他">
          {countryShare.length ? (
            <ResponsiveContainer width="100%" height={320}>
              <PieChart>
                <Pie {...chartMotion} data={countryShare} dataKey="sales" nameKey="country" innerRadius={72} outerRadius={112} paddingAngle={2}>
                  {countryShare.map((entry, index) => (
                    <Cell key={entry.country} fill={colors[index % colors.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => formatRmb(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart message="暂无占比数据" />
          )}
          {countryShare.length ? (
            <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
              {countryShare.map((item, index) => (
                <div key={item.country} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors[index % colors.length] }} />
                  <span className="truncate">{item.country}</span>
                  <span className="ml-auto font-medium text-slate-950">{item.percent.toFixed(1)}%</span>
                </div>
              ))}
            </div>
          ) : null}
        </ChartCard>
      </section>
    </div>
  );
}

function ChartCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200/80 p-3 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {description ? <p className="mt-1 text-sm text-slate-500">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-4 text-center text-sm text-slate-500">
      {message}
    </div>
  );
}

function buildCountryShare(countrySales: DashboardData["countrySales"]) {
  const total = countrySales.reduce((sum, item) => sum + item.sales, 0);
  const rows = countrySales.length > 6
    ? [
        ...countrySales.slice(0, 5),
        {
          country: "其他",
          sales: countrySales.slice(5).reduce((sum, item) => sum + item.sales, 0),
          quantity: countrySales.slice(5).reduce((sum, item) => sum + item.quantity, 0),
        },
      ]
    : countrySales;

  return rows.map((item) => ({
    ...item,
    percent: total > 0 ? (item.sales / total) * 100 : 0,
  }));
}

function compactMoney(value: number) {
  if (Math.abs(value) >= 10000) return `${formatNumber(Math.round(value / 100) / 100)}万`;
  return formatNumber(value);
}
