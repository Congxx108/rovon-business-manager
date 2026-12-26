import { PageHeader } from "@/components/page-header";
import { CostReport } from "@/components/cost-report";
import { requireUser } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { MonthRow, StyleRow } from "@/lib/order-costs";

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
  const styles = selected
    ? await readAllPages<StyleRow>((from, to) =>
        db
          .from("monthly_style_margins")
          .select("*", { count: "exact" })
          .eq("month", selected)
          .order("margin", { ascending: false, nullsFirst: false })
          .order("style")
          .range(from, to),
      )
    : [];
  return { months, selected, styles };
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
