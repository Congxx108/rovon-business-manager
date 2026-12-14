import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { Customer } from "@/lib/types";

const columns = {
  客户名: "name", 联系方式: "contact", "国家/渠道": "country", 首单日期: "first_order_date",
  最近下单日期: "last_order_date", 历史订单数: "total_orders", 历史购买数量: "total_quantity",
  历史销售额RMB: "total_sales_rmb", 复购状态: "repurchase_status", 客户价值等级: "customer_value_level",
  复购潜力: "repurchase_potential", 跟进优先级: "follow_priority", 建议跟进动作: "follow_suggestion",
  最后跟进日期: "last_follow_date", 最后跟进结果: "last_follow_result", 下次联系日期: "next_follow_date", 备注: "remark",
} satisfies Record<string, keyof Customer>;

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const supabase = getSupabaseAdminClient();
  try {
    const customers = await readAllPages<Customer>((from, to) => supabase.from("customers")
      .select("*", { count: "exact" }).order("total_sales_rmb", { ascending: false }).order("id").range(from, to));
    const csv = [
      Object.keys(columns).join(","),
      ...customers.map(customer => Object.values(columns).map(key => {
        const value = customer[key];
        const text = String(value ?? "");
        const literal = typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
        return '"' + literal.replaceAll('"', '""') + '"';
      }).join(",")),
    ].join("\r\n");
    return new Response("\uFEFF" + csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="customers-export-${hongKongToday()}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return Response.json({ error: "导出客户失败，请稍后重试" }, { status: 500 });
  }
}
