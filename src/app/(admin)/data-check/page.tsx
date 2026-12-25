import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { DuplicateCustomersCard } from "@/components/duplicate-customers-card";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Button, tableHeadClassName, tableRowClassName, tableShellClassName } from "@/components/ui";
import { formatNumber, formatRmb } from "@/lib/format";
import { getDataCheckData, type ImportReviewMetric } from "@/lib/data";

export const dynamic = "force-dynamic";

const METRIC_LINKS: Record<string, string> = {
  客户总数: "/customers",
  已复购客户数: "/customers?stage=ordered",
  意向未成单客户数: "/customers?stage=prospect",
  优先跟进客户数: "/customers?followPriority=%E4%BC%98%E5%85%88%E8%B7%9F%E8%BF%9B",
  可跟进客户数: "/customers?followPriority=%E5%8F%AF%E8%B7%9F%E8%BF%9B",
  "疑似重复建档客户组数（主/副号码或同名差异）": "#duplicate-customers",
  待发货订单数量: "/orders?pendingShipping=1",
  待发货订单总金额: "/orders?pendingShipping=1",
  部分发货订单数量: "/orders?shippingStatus=%E9%83%A8%E5%88%86%E5%8F%91%E8%B4%A7",
  备货中订单数量: "/orders?shippingStatus=%E5%A4%87%E8%B4%A7%E4%B8%AD",
  已发货但没有物流单号的订单数量: "/orders?shippingStatus=%E5%B7%B2%E5%8F%91%E8%B4%A7",
  已发货但没有发货日期的订单数量: "/orders?shippingStatus=%E5%B7%B2%E5%8F%91%E8%B4%A7",
};

export default async function DataCheckPage() {
  const result = await getDataCheckData();

  return (
    <>
      <PageHeader
        title="数据检查"
        description="全量核对订单、客户与发货完整性，点击带箭头项可直接跳转排查处理。"
        actions={
          <Button href="/settings" variant="secondary">
            返回系统设置
          </Button>
        }
      />
      <StatusNote configured={result.configured} error={result.error} />

      <div className="grid gap-5 lg:grid-cols-2">
        <CheckSection title="订单检查" items={result.data.orders} />
        <CheckSection title="客户检查" items={result.data.customers} />
      </div>

      <section className="mt-6">
        <CheckSection title="发货检查" items={result.data.shipping} />
      </section>

      <section id="duplicate-customers" className="mt-6">
        <DuplicateCustomersCard groups={result.data.duplicateCustomers} />
      </section>

      <section className="mt-6 rounded-2xl border border-amber-200 bg-gradient-to-br from-white to-amber-50 p-5 shadow-sm shadow-amber-100/70">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-amber-950">测试数据清理</h2>
            <p className="mt-1 text-sm text-amber-900">真实导入前可先预览并清理明确测试数据，清理前会列出数量和明细。</p>
          </div>
          <Button href="/data-cleanup" variant="warning">进入清理页面</Button>
        </div>
      </section>

      <section className="mt-6 space-y-5">
        <h2 className="text-lg font-semibold tracking-tight">导入后核对摘要</h2>
        <div className="grid gap-5 lg:grid-cols-2">
          <ReviewSection title="订单摘要" items={result.data.importReview.orderSummary} />
          <ReviewSection title="客户摘要" items={result.data.importReview.customerSummary} />
        </div>
        <TopCustomersTable customers={result.data.importReview.topCustomers} />
      </section>
    </>
  );
}

function CheckSection({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; value: number; severity: "ok" | "warn" | "error"; kind?: "number" | "money" }>;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-2">
        {items.map((item) => {
          const href = METRIC_LINKS[item.label];
          const formatted = item.kind === "money" ? formatRmb(item.value) : formatNumber(item.value);
          const content = (
            <>
              <span className="flex items-center gap-1.5 text-slate-700">
                <span>{item.label}</span>
                {href && item.value > 0 ? <ArrowUpRight className="size-3.5 text-blue-600" /> : null}
              </span>
              <span className={`${colorForSeverity(item.severity)} tabular-nums`}>{formatted}</span>
            </>
          );
          if (href && item.value > 0) {
            return (
              <Link
                key={item.label}
                href={href}
                className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm transition hover:border-blue-200 hover:bg-blue-50/40"
              >
                {content}
              </Link>
            );
          }
          return (
            <div
              key={item.label}
              className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm"
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function colorForSeverity(severity: "ok" | "warn" | "error") {
  if (severity === "error") return "rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200";
  if (severity === "warn") return "rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200";
  return "rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200";
}

function ReviewSection({ title, items }: { title: string; items: ImportReviewMetric[] }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm">
            <span className="text-slate-600">{item.label}</span>
            <span className="font-semibold text-slate-950 tabular-nums">{formatReviewValue(item)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopCustomersTable({
  customers,
}: {
  customers: Array<{ id?: string; name: string; contact: string; country: string; totalSalesRmb: number }>;
}) {
  return (
    <section className={tableShellClassName}>
      <div className="border-b border-slate-200 px-4 py-3 font-semibold text-slate-950">历史销售额前 10 客户</div>
      <table className="w-full min-w-[780px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[30%]" />
          <col className="w-[20%]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead className={tableHeadClassName}>
          <tr>
            <th className="px-4 py-3 font-medium">客户</th>
            <th className="px-4 py-3 font-medium">联系方式</th>
            <th className="px-4 py-3 font-medium">国家 / 渠道</th>
            <th className="px-4 py-3 font-medium">历史销售额</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.id ?? `${customer.name}-${customer.contact}-${customer.country}`} className={tableRowClassName}>
              <td className="truncate px-4 py-3 font-medium" title={customer.name}>
                {customer.id ? (
                  <Link href={`/customers/${customer.id}`} className="text-blue-700 hover:underline">
                    {customer.name}
                  </Link>
                ) : (
                  customer.name
                )}
              </td>
              <td className="truncate px-4 py-3 text-slate-600" title={customer.contact}>
                {customer.contact || "-"}
              </td>
              <td className="truncate px-4 py-3 text-slate-700" title={customer.country}>
                {customer.country || "-"}
              </td>
              <td className="px-4 py-3 font-semibold text-slate-950 tabular-nums">
                {formatRmb(customer.totalSalesRmb)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function formatReviewValue(item: ImportReviewMetric) {
  return item.kind === "money" ? formatRmb(item.value) : formatNumber(item.value);
}
