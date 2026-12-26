import { PageHeader } from "@/components/page-header";
import { CostReport, type PendingCostOrder } from "@/components/cost-report";
import { requireUser } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { MonthRow, StyleRow } from "@/lib/order-costs";

function nextMonthStart(month: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

async function report(month?: string) {
  const db = getSupabaseAdminClient();
  const months = await readAllPages<MonthRow>((from, to) =>
    db
      .from("monthly_contributions")
      .select("*", { count: "exact" })
      .order("month", { ascending: false })
      .range(from, to),
  );
  const selected = months.find((m) => m.month === month)?.month ?? months[0]?.month ?? "";
  const monthStart = selected ? `${selected}-01` : null;
  const monthUntil = selected ? nextMonthStart(selected) : null;

  const [styles, pendingOrdersRes] = await Promise.all([
    selected
      ? readAllPages<StyleRow>((from, to) =>
          db
            .from("monthly_style_margins")
            .select("*", { count: "exact" })
            .eq("month", selected)
            .order("margin", { ascending: false, nullsFirst: false })
            .order("style")
            .range(from, to),
        )
      : Promise.resolve([]),
    monthStart && monthUntil
      ? db
          .from("orders")
          .select("id,order_no,order_date,customer_name,sales_amount_effective_rmb,waived_amount_rmb,cost_status,shipping_status")
          .eq("is_refund_or_cancelled", false)
          .gte("order_date", monthStart)
          .lt("order_date", monthUntil)
          .neq("cost_status", "已核实")
          .order("sales_amount_effective_rmb", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);

  const pendingOrders = (pendingOrdersRes.data ?? []) as PendingCostOrder[];
  return { months, selected, styles, pendingOrders };
}

export default async function CostsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireUser();
  const result = await report((await searchParams).month).catch((error: Error) =>
    /monthly_contributions|monthly_style_margins/.test(error.message)
      ? "盈利复盘待启用，请先应用 Phase 4 成本迁移。"
      : "读取盈利复盘失败，请稍后重试。",
  );
  return (
    <>
      <PageHeader title="盈利复盘" secondaryActionHref="/orders" secondaryActionLabel="返回订单" />
      {typeof result === "string" ? <p role="status">{result}</p> : <CostReport {...result} />}
    </>
  );
}
