import { computeOrderBalance } from "@/lib/payment";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { Order } from "@/lib/types";

const columns: Array<[string, (order: Order) => string | number | null | undefined]> = [
  ["订单日期", (o) => o.order_date],
  ["订单编号", (o) => o.order_no],
  ["客户名", (o) => o.customer_name],
  ["联系方式", (o) => o.contact ?? ""],
  ["国家/渠道", (o) => o.country ?? ""],
  ["产品线", (o) => o.product_line ?? ""],
  ["数量", (o) => o.quantity],
  ["销售额RMB", (o) => o.sales_amount_rmb],
  ["实收RMB", o => computeOrderBalance(o).paidRmb],
  ["样费抵扣RMB", o => computeOrderBalance(o).creditRmb],
  ["减免RMB", o => computeOrderBalance(o).waivedRmb],
  ["应收余额RMB", o => computeOrderBalance(o).balanceRmb],
  ["合同币种", o => o.contract_currency ?? ""],
  ["合同应收原币", o => o.contract_amount ?? ""],
  ["合同待收原币", o => computeOrderBalance(o).contract?.due ?? ""],
  ["履约方式", o => o.fulfillment_mode === "production" ? "生产跟单" : "现货快单"],
  ["生产阶段", o => o.production_stage],
  ["承诺交期", o => o.promised_delivery_date],
  ["实际交付", o => o.actual_delivered_date],
  ["付款状态", (o) => o.payment_status],
  ["定金金额RMB", (o) => o.deposit_amount_rmb ?? 0],
  ["客户支付货币", (o) => o.payment_currency ?? ""],
  ["人民币收款方式", (o) => o.rmb_payment_method ?? ""],
  ["付款备注", (o) => o.payment_remark ?? ""],
  ["订单状态", (o) => o.order_status],
  ["是否取消/退款", (o) => (o.is_refund_or_cancelled ? "是" : "否")],
  ["发货状态", (o) => o.shipping_status],
  ["物流方式", (o) => o.shipping_method ?? ""],
  ["物流/快运公司", (o) => o.shipping_company ?? ""],
  ["物流单号/货运单号", (o) => o.tracking_no ?? ""],
  ["发货日期", (o) => o.shipping_date ?? ""],
  ["发货备注", (o) => o.shipping_remark ?? ""],
  ["备注", (o) => o.remark ?? ""],
];

function csvCell(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? "" : String(value);
  const literal = typeof value === "string" && /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
  return `"${literal.replaceAll('"', '""')}"`;
}

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const supabase = getSupabaseAdminClient();
  try {
    const orders = await readAllPages<Order>((from, to) =>
      supabase
        .from("orders")
        .select("*", { count: "exact" })
        .order("order_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    );
    const csv = [
      columns.map(([header]) => header).join(","),
      ...orders.map((order) => columns.map(([, pick]) => csvCell(pick(order))).join(",")),
    ].join("\r\n");
    return new Response("\uFEFF" + csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="orders-export-${hongKongToday()}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return Response.json({ error: "导出订单失败，请稍后重试" }, { status: 500 });
  }
}
