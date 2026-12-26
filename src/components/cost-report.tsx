import Link from "next/link";
import { money, type MonthRow, type StyleRow } from "@/lib/order-costs";
import { Badge } from "@/components/ui";
import type { ReactNode } from "react";

export type PendingCostOrder = {
  id: string;
  order_no: string;
  order_date: string;
  customer_name: string;
  sales_amount_effective_rmb: number;
  waived_amount_rmb?: number | null;
  cost_status: string;
  shipping_status: string;
};

function ReportTable({
  title,
  note,
  headings,
  children,
}: {
  title: string;
  note: string;
  headings: string[];
  children: ReactNode;
}) {
  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="p-5">
        <h2 className="font-semibold text-slate-950">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{note}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_td]:px-5 [&_td]:py-3 [&_td:first-child]:sticky [&_td:first-child]:left-0 [&_td:first-child]:bg-inherit [&_td:first-child]:text-left">
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr>
              {headings.map((label) => (
                <th
                  className="bg-slate-50 px-5 py-3 font-medium first:sticky first:left-0 first:text-left"
                  key={label}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">{children}</tbody>
        </table>
      </div>
    </section>
  );
}

function Profit({ value }: { value: number | null }) {
  return (
    <td
      className={
        value == null
          ? "text-slate-500"
          : value < 0
            ? "font-semibold text-rose-700"
            : "font-semibold text-emerald-700"
      }
    >
      {money(value)}
    </td>
  );
}

export function CostReport({
  months,
  styles,
  selected,
  pendingOrders = [],
}: {
  months: MonthRow[];
  styles: StyleRow[];
  selected: string;
  pendingOrders?: PendingCostOrder[];
}) {
  if (!months.length) return <p className="text-sm text-slate-500">暂无有效订单。</p>;
  return (
    <>
      <ReportTable
        title="月度直接贡献"
        note="按下单月汇总，排除退款和取消。贡献仅合计已补齐单价和运费的订单，含估算。点击月份下钻查看款号毛利与待核算订单。"
        headings={["下单月", "有效成交额", "已核算 / 总单数", "其中已核实", "已核算订单贡献"]}
      >
        {months.map((m) => (
          <tr key={m.month} className={m.month === selected ? "bg-blue-50" : "bg-white"}>
            <td>
              <Link prefetch={false} href={"?month=" + m.month} className="font-semibold text-blue-700 hover:underline">
                {m.month}
              </Link>
            </td>
            <td>{money(m.sales)}</td>
            <td>
              {m.filled} / {m.total}
            </td>
            <td>{m.verified}</td>
            <Profit value={m.contribution} />
          </tr>
        ))}
      </ReportTable>

      {pendingOrders.length > 0 ? (
        <ReportTable
          title={`${selected} · 待核算 / 未核实订单（${pendingOrders.length} 单）`}
          note="按金额从高到低排列，点击订单直达「成本与利润」Tab 补录或核实成本。"
          headings={["订单编号", "下单日期", "客户名", "有效成交额", "尾款减免", "成本状态", "操作"]}
        >
          {pendingOrders.map((o) => (
            <tr key={o.id} className="bg-white">
              <td className="font-mono font-semibold text-slate-900">{o.order_no}</td>
              <td>{o.order_date}</td>
              <td className="text-left">{o.customer_name}</td>
              <td>{money(o.sales_amount_effective_rmb)}</td>
              <td className={Number(o.waived_amount_rmb ?? 0) > 0 ? "text-amber-700" : "text-slate-400"}>
                {Number(o.waived_amount_rmb ?? 0) > 0 ? money(Number(o.waived_amount_rmb)) : "—"}
              </td>
              <td>
                <Badge tone={o.cost_status === "估算" ? "info" : "warning"}>{o.cost_status}</Badge>
              </td>
              <td>
                <Link
                  prefetch={false}
                  href={`/orders/${o.id}/edit?tab=costs`}
                  className="font-semibold text-blue-700 hover:underline"
                >
                  去核算 →
                </Link>
              </td>
            </tr>
          ))}
        </ReportTable>
      ) : null}

      <ReportTable
        title={selected + " · 款号毛利"}
        note="成交额和件数含全部明细。毛利只合计有成本单价的明细，未分摊整单直接费用。"
        headings={["款号", "销量", "成交额", "已填 / 明细数", "已填明细毛利"]}
      >
        {styles.map((s) => (
          <tr key={s.style} className="bg-white">
            <td className="font-medium">{s.style}</td>
            <td>{s.units}</td>
            <td>{money(s.sales)}</td>
            <td>
              {s.filled} / {s.total}
            </td>
            <Profit value={s.margin} />
          </tr>
        ))}
      </ReportTable>
    </>
  );
}
