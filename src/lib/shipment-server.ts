import "server-only";
import { getSupabaseAdminClient } from "./supabase/admin";
import { normalizeShippingMethod } from "./shipping";
import { shipmentLines } from "./shipments";

export async function confirmShipment(orderId: string, actor: string, form: FormData, quickVersion?: string) {
  const get = (key: string) => String(form.get(key) ?? "").trim() || null;
  const expected = quickVersion || get("expected");
  if (!expected) throw Error("订单版本缺失，请刷新后重试");
  const { data, error } = await getSupabaseAdminClient().rpc("confirm_order_shipment", {
    p_order: orderId,
    p_actor: actor,
    p_request: get("request_id") ?? crypto.randomUUID(),
    p_expected: expected,
    p_lines: quickVersion ? null : shipmentLines(form),
    p_data: {
      shipping_method: normalizeShippingMethod(get("shipping_method")),
      shipping_company: get("shipping_company"),
      shipped_date: get("shipping_date"),
      tracking_no: get("tracking_no"),
      shipping_remark: get("shipping_remark"),
      attachment_id: get("attachment_id"),
      warehouse_snapshot: get("warehouse_snapshot"),
      cartons: get("cartons"),
      gross_weight_kg: get("gross_weight_kg"),
      cbm: get("cbm"),
      container_no: get("container_no"),
      opening: !quickVersion && form.has("opening"),
      approve: !quickVersion && form.has("approve"),
      override_reason: get("override_reason"),
    },
  });
  if (error) throw Error(error.code === "PGRST202" ? "请先执行 Phase 3 数据库迁移" : error.message);
  return data;
}
