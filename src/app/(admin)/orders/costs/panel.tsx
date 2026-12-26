import { OrderCostEditor } from "@/components/order-cost-editor";
import { computeOrderBalance, roundRmb } from "@/lib/payment";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Order, OrderItem } from "@/lib/types";
import { saveCosts } from "./actions";

async function sampleFunds(id: string) {
  const { data } = await getSupabaseAdminClient()
    .from("sample_workspace")
    .select("net,used,express:express_fee_rmb")
    .eq("id", id)
    .maybeSingle();
  return data;
}

async function loadHistoricalStyleCosts(items: OrderItem[], currentOrderId: string) {
  const map = new Map<string, number>();
  const codes = Array.from(
    new Set(
      items
        .map((i) => i.catalog_snapshot?.orderCode || i.manual_code || "")
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  );
  if (!codes.length) return map;
  const db = getSupabaseAdminClient();
  const { data } = await db
    .from("order_items")
    .select("manual_code,catalog_snapshot,unit_cost_rmb,order_id,orders!inner(cost_status,order_date,is_refund_or_cancelled)")
    .neq("order_id", currentOrderId)
    .not("unit_cost_rmb", "is", null)
    .eq("orders.is_refund_or_cancelled", false)
    .order("created_at", { ascending: false })
    .limit(400);
  for (const row of (data ?? []) as Array<{
    manual_code?: string | null;
    catalog_snapshot?: { orderCode?: string } | null;
    unit_cost_rmb?: number | null;
    orders?: { cost_status?: string } | Array<{ cost_status?: string }>;
  }>) {
    const code = (row.catalog_snapshot?.orderCode || row.manual_code || "").trim();
    const cost = Number(row.unit_cost_rmb);
    if (!code || !codes.includes(code) || !Number.isFinite(cost) || cost <= 0) continue;
    const status = Array.isArray(row.orders) ? row.orders[0]?.cost_status : row.orders?.cost_status;
    if (!map.has(code) || status === "已核实") {
      if (!map.has(code)) map.set(code, cost);
    }
  }
  return map;
}

async function loadProductionHints(orderId: string) {
  const map = new Map<string, string>();
  const { data, error } = await getSupabaseAdminClient()
    .from("production_tasks")
    .select("factory_name,factory_type,production_task_items(order_item_id,rework_qty)")
    .eq("order_id", orderId);
  if (error || !data) return map;
  for (const task of data as Array<{
    factory_name: string;
    factory_type: string;
    production_task_items?: Array<{ order_item_id: string; rework_qty: number }>;
  }>) {
    const label = `${task.factory_type === "outsourced" ? "外协" : "自有"}：${task.factory_name}`;
    for (const item of task.production_task_items ?? []) {
      const part = item.rework_qty > 0 ? `${label}（返工 ${item.rework_qty} 件）` : label;
      const existing = map.get(item.order_item_id);
      map.set(item.order_item_id, existing ? `${existing}；${part}` : part);
    }
  }
  return map;
}

export async function CostPanel({
  order,
  items,
  defaultOpen = false,
}: {
  order: Order;
  items: OrderItem[];
  defaultOpen?: boolean;
}) {
  if (order.cost_status == null || order.is_refund_or_cancelled) return null;
  if (
    !items.length ||
    items.some((i) => !i.id) ||
    items.reduce((n, i) => n + i.quantity, 0) !== order.quantity
  ) {
    return (
      <p className="my-4 text-sm text-amber-800">
        成本与利润待核算，请先保存完整的订单明细并核对数量。
      </p>
    );
  }

  const [sample, historyCosts, prodHints] = await Promise.all([
    order.source_sample_id ? sampleFunds(order.source_sample_id) : Promise.resolve(undefined),
    loadHistoricalStyleCosts(items, order.id).catch(() => new Map<string, number>()),
    order.fulfillment_mode === "production"
      ? loadProductionHints(order.id).catch(() => new Map<string, string>())
      : Promise.resolve(new Map<string, string>()),
  ]);

  const balance = computeOrderBalance(order);
  const settled = !balance.isPendingBalance;
  const fxVarianceRmb =
    settled && order.contract_currency && order.received_amount_rmb != null
      ? roundRmb(balance.paidRmb + balance.creditRmb - order.sales_amount_effective_rmb)
      : null;

  const sheet = {
    quantity: order.quantity,
    sales: order.sales_amount_effective_rmb,
    shipping: order.direct_shipping_cost_rmb ?? null,
    processing: order.extra_processing_cost_rmb ?? null,
    other: order.other_direct_cost_rmb ?? null,
    verified: order.cost_status === "已核实",
    waivedRmb: balance.waivedRmb,
    fxVarianceRmb,
    sample,
    lines: items.map((i) => {
      const code = (i.catalog_snapshot?.orderCode || i.manual_code || "").trim();
      const histCost = code ? historyCosts.get(code) : undefined;
      const snapCost = i.catalog_snapshot?.costCny ?? null;
      const suggestedCost = histCost ?? snapCost ?? null;
      const suggestedSource = histCost != null ? "同款历史成本" : snapCost != null ? "产品库参考成本" : undefined;
      return {
        id: i.id,
        style: [
          i.catalog_snapshot?.orderCode || i.manual_code || i.product_line,
          i.item_description,
          i.color_breakdown,
        ]
          .filter(Boolean)
          .join(" · "),
        units: i.quantity,
        sales: i.sales_amount_rmb,
        cost: i.unit_cost_rmb ?? null,
        suggestedCost,
        suggestedSource,
        productionHint: prodHints.get(i.id),
      };
    }),
  };

  return (
    <OrderCostEditor
      key={order.updated_at}
      sheet={sheet}
      defaultOpen={defaultOpen}
      saveAction={saveCosts.bind(null, order.id, order.updated_at)}
    />
  );
}
