import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Badge, Button, tableHeadClassName, tableRowClassName, tableShellClassName } from "@/components/ui";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import type { DuplicateCustomerGroup } from "@/lib/customer-dedup";
import { getDataCheckData, type ImportReviewMetric } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function DataCheckPage() {
  const result = await getDataCheckData();

  return (
    <AppShell>
      <PageHeader title="数据检查" description="检查订单、客户和发货数据。" />
      <StatusNote configured={result.configured} error={result.error} />

      <div className="grid gap-5 lg:grid-cols-2">
        <CheckSection title="订单检查" items={result.data.orders} />
        <CheckSection title="客户检查" items={result.data.customers} />
      </div>

      <section className="mt-6">
        <CheckSection title="发货检查" items={result.data.shipping} />
      </section>

      <section className="mt-6">
        <DuplicateCustomersSection groups={result.data.duplicateCustomers} />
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
    </AppShell>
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
      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm">
            <span className="text-slate-600">{item.label}</span>
            <span className={colorForSeverity(item.severity)}>{item.kind === "money" ? formatRmb(item.value) : formatNumber(item.value)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function colorForSeverity(severity: "ok" | "warn" | "error") {
  if (severity === "error") return "rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 ring-1 ring-rose-200";
  if (severity === "warn") return "rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 ring-1 ring-amber-200";
  return "rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200";
}

function ReviewSection({ title, items }: { title: string; items: ImportReviewMetric[] }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm">
            <span className="text-slate-600">{item.label}</span>
            <span className="font-semibold text-slate-950">{formatReviewValue(item)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopCustomersTable({
  customers,
}: {
  customers: Array<{ name: string; contact: string; country: string; totalSalesRmb: number }>;
}) {
  return (
    <section className={tableShellClassName}>
      <div className="border-b border-slate-200 px-4 py-3 font-semibold">历史销售额前 10 客户</div>
      <table className="w-full min-w-[820px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
        <colgroup>
          <col className="w-[220px]" />
          <col className="w-[180px]" />
          <col className="w-[120px]" />
          <col className="w-[140px]" />
        </colgroup>
        <thead className={tableHeadClassName}>
          <tr>
            <th className="px-4 py-3 font-medium">客户</th>
            <th className="px-4 py-3 font-medium">联系方式</th>
            <th className="px-4 py-3 font-medium">国家/渠道</th>
            <th className="px-4 py-3 font-medium">历史销售额</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={`${customer.name}-${customer.contact}-${customer.country}`} className={tableRowClassName}>
              <td className="truncate px-4 py-3" title={customer.name}>{customer.name}</td>
              <td className="truncate px-4 py-3" title={customer.contact}>{customer.contact || "-"}</td>
              <td className="truncate px-4 py-3" title={customer.country}>{customer.country || "-"}</td>
              <td className="px-4 py-3 text-right font-medium">{formatRmb(customer.totalSalesRmb)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function DuplicateCustomersSection({ groups }: { groups: DuplicateCustomerGroup[] }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">疑似重复客户排查</h2>
          <p className="mt-1 text-sm text-slate-500">
            自动忽略 WhatsApp 号码中的加号、空格、横杠及国际区号写法差异，排查可能重复建档的同一客户；如需归并，可点进客户档案核对后统一对应订单联系方式。
          </p>
        </div>
        <Badge tone={groups.length > 0 ? "warning" : "success"}>
          {groups.length > 0 ? `发现 ${groups.length} 组疑似重复` : "未发现疑似重复"}
        </Badge>
      </div>
      {groups.length > 0 ? (
        <div className="mt-4 space-y-3">
          {groups.slice(0, 20).map((group) => (
            <div
              key={group.key}
              className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5"
            >
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <Badge tone="warning">{group.matchValue}</Badge>
                <span className="font-medium text-amber-950">{group.reason}</span>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {group.members.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900">
                        {member.name}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {member.country || "未填国家"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {member.contact || "未填联系方式"} · {formatNumber(member.total_orders)} 单 · {formatRmb(Number(member.total_sales_rmb ?? 0))}
                        {member.last_order_date ? ` · 最近 ${formatDate(member.last_order_date)}` : ""}
                      </div>
                    </div>
                    <Link
                      href={`/customers/${member.id}`}
                      className="shrink-0 text-xs font-semibold text-blue-700 hover:underline"
                    >
                      查看档案
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function formatReviewValue(item: ImportReviewMetric) {
  return item.kind === "money" ? formatRmb(item.value) : formatNumber(item.value);
}
