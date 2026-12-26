import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { resolveEffectivePipelineStage } from "@/lib/crm";
import { formatSecondaryContactsSummary, hongKongToday, hydrateCustomerLiveMetrics } from "@/lib/followups";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { Customer } from "@/lib/types";

const columns: Array<{ label: string; read: (c: Customer) => string | number | null | undefined }> = [
  { label: "客户名", read: (c) => c.name },
  { label: "主联系方式", read: (c) => c.contact },
  { label: "副联系方式", read: (c) => formatSecondaryContactsSummary(c.secondary_contacts) },
  { label: "国家/渠道", read: (c) => c.country },
  { label: "商机阶段", read: (c) => resolveEffectivePipelineStage(c) },
  { label: "丢单/暂缓原因", read: (c) => c.lost_reason },
  { label: "获客来源", read: (c) => c.lead_source },
  { label: "主沟通号", read: (c) => c.wa_channel },
  { label: "客户标签", read: (c) => (Array.isArray(c.tags) ? c.tags.join(" / ") : "") },
  { label: "默认买方抬头", read: (c) => c.default_buyer_name },
  { label: "常用货代/仓库", read: (c) => c.shipping_warehouse },
  { label: "首单日期", read: (c) => c.first_order_date },
  { label: "最近下单日期", read: (c) => c.last_order_date },
  { label: "距今未下单天数", read: (c) => c.days_since_last_order },
  { label: "历史订单数", read: (c) => c.total_orders },
  { label: "历史购买数量", read: (c) => c.total_quantity },
  { label: "历史销售额RMB", read: (c) => c.total_sales_rmb },
  { label: "客均订单额RMB", read: (c) => c.avg_order_value_rmb ?? 0 },
  { label: "待收尾款RMB", read: (c) => c.unpaid_balance_rmb ?? 0 },
  { label: "已发未结RMB", read: (c) => c.shipped_unpaid_rmb ?? 0 },
  { label: "待发货订单数", read: (c) => c.pending_ship_count ?? 0 },
  { label: "复购状态", read: (c) => c.repurchase_status },
  { label: "客户价值等级", read: (c) => c.customer_value_level },
  { label: "复购潜力", read: (c) => c.repurchase_potential },
  { label: "跟进优先级", read: (c) => c.follow_priority },
  { label: "建议跟进动作", read: (c) => c.follow_suggestion },
  { label: "最后跟进日期", read: (c) => c.last_follow_date },
  { label: "最后跟进结果", read: (c) => c.last_follow_result },
  { label: "下次联系日期", read: (c) => c.next_follow_date },
  { label: "备注", read: (c) => c.remark },
];

export async function GET(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const supabase = getSupabaseAdminClient();
  const sp = new URL(request.url).searchParams;
  const q = sp.get("q")?.trim().toLowerCase() || "";
  const stage = sp.get("stage")?.trim() || "";
  const pipelineStage = sp.get("pipelineStage")?.trim() || "";
  const country = sp.get("country")?.trim() || "";
  const priority = sp.get("priority")?.trim() || "";
  const value = sp.get("value")?.trim() || "";
  const dueOnly = sp.get("dueOnly")?.trim() || "";
  const unpaidOnly = sp.get("unpaidOnly") === "1";
  const tag = sp.get("tag")?.trim() || "";

  try {
    let customers: Customer[];
    try {
      customers = await readAllPages<Customer>((from, to) =>
        supabase
          .from("customers_live")
          .select("*", { count: "exact" })
          .order("total_sales_rmb", { ascending: false })
          .order("id")
          .range(from, to),
      );
    } catch {
      customers = await readAllPages<Customer>((from, to) =>
        supabase
          .from("customers")
          .select("*", { count: "exact" })
          .order("total_sales_rmb", { ascending: false })
          .order("id")
          .range(from, to),
      );
    }

    const today = hongKongToday();
    const soonDate = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
    const hydrated = customers.map((c) => hydrateCustomerLiveMetrics(c)).filter((c) => {
      if (stage === "ordered" && Number(c.total_orders ?? 0) <= 0) return false;
      if (stage === "prospect" && Number(c.total_orders ?? 0) > 0) return false;
      if (pipelineStage && resolveEffectivePipelineStage(c) !== pipelineStage) return false;
      if (country && c.country !== country) return false;
      if (priority && c.follow_priority !== priority) return false;
      if (value && c.customer_value_level !== value) return false;
      if (unpaidOnly && Number(c.unpaid_balance_rmb ?? 0) <= 0) return false;
      if (tag && !(Array.isArray(c.tags) && c.tags.includes(tag))) return false;
      if (dueOnly === "today") {
        if (!c.next_follow_date || c.next_follow_date > today || (c.last_follow_result ?? "").trim() === "不再跟进") return false;
      } else if (dueOnly === "1") {
        if (!c.next_follow_date || c.next_follow_date > soonDate || (c.last_follow_result ?? "").trim() === "不再跟进") return false;
      }
      if (q) {
        const hay = [
          c.name,
          c.contact,
          c.country,
          c.default_buyer_name,
          c.shipping_warehouse,
          formatSecondaryContactsSummary(c.secondary_contacts),
          ...(Array.isArray(c.tags) ? c.tags : []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const csv = [
      columns.map((col) => col.label).join(","),
      ...hydrated.map((customer) =>
        columns
          .map((col) => {
            const value = col.read(customer);
            const text = String(value ?? "");
            const literal = typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
            return '"' + literal.replaceAll('"', '""') + '"';
          })
          .join(","),
      ),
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
