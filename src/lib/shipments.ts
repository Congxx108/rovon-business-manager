import type { OrderItem } from "./types";

export type Shipment = {
  id: string;
  batch_no: string;
  status: "confirmed" | "voided";
  is_legacy_opening: boolean;
  shipped_date: string | null;
  shipping_method: string | null;
  shipping_company: string | null;
  tracking_no: string | null;
  container_no: string | null;
  shipping_remark: string | null;
  warehouse_snapshot: string | null;
  cartons: number | null;
  cbm: number | null;
  gross_weight_kg: number | null;
  override_reason: string | null;
  override_by: string | null;
  override_at: string | null;
  confirmed_by: string;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  attachment_id: string | null;
  shipment_items: { style_code: string; order_item_id: string; shipped_qty: number }[];
  trade_documents: { id: string; document_no: string; status: string }[];
};

export function shippable(line: OrderItem) {
  const ready = line.supply_mode && line.supply_mode !== "spot" ? (line.ready_qty ?? 0) : line.quantity;
  return Math.max(0, Math.min(ready, line.quantity) - (line.shipped_qty ?? 0));
}

export function shipmentLines(form: FormData) {
  const entries = Array.from(form.entries()).filter(([k]) => k.startsWith("qty:"));
  return Object.fromEntries(
    entries.map(([key, v]) => {
      const n = Number(v);
      if (!String(v).trim() || !Number.isSafeInteger(n) || n < 0) throw Error("请逐款填写非负整数");
      return [key.slice(4), n];
    }),
  );
}

export function batchDocumentItems(items: OrderItem[], lines: Shipment["shipment_items"]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  if (!lines.length) throw Error("未找到实发明细");
  return lines
    .map((l) => {
      const item = byId.get(l.order_item_id);
      if (!item || !l.shipped_qty) throw Error("批次明细与订单不匹配");
      return {
        ...item,
        quantity: l.shipped_qty,
        sales_amount_rmb: (item.sales_amount_rmb * l.shipped_qty) / item.quantity,
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);
}
