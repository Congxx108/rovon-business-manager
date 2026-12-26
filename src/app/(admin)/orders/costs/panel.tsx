import { OrderCostEditor } from "@/components/order-cost-editor";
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

export async function CostPanel({ order, items }: { order: Order; items: OrderItem[] }) {
  if (order.cost_status == null || order.is_refund_or_cancelled) return null;
  if (
    !items.length ||
    items.some((i) => !i.id) ||
    items.reduce((n, i) => n + i.quantity, 0) !== order.quantity
  )
    return (
      <p className="my-4 text-sm text-amber-800">成本与利润待核算，请先保存完整的订单明细并核对数量。</p>
    );
  const sheet = {
    quantity: order.quantity,
    sales: order.sales_amount_effective_rmb,
    shipping: order.direct_shipping_cost_rmb ?? null,
    processing: order.extra_processing_cost_rmb ?? null,
    other: order.other_direct_cost_rmb ?? null,
    verified: order.cost_status === "已核实",
    sample: order.source_sample_id ? await sampleFunds(order.source_sample_id) : undefined,
    lines: items.map((i) => ({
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
    })),
  };
  return (
    <OrderCostEditor
      key={order.updated_at}
      sheet={sheet}
      saveAction={saveCosts.bind(null, order.id, order.updated_at)}
    />
  );
}
