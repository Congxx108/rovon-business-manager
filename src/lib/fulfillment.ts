import { hongKongToday } from "./followups";
import type { Order } from "./types";

export function productionBlocked(order: Partial<Order>) {
  return order.fulfillment_mode === "production" && order.production_stage !== "已完工";
}

export const milestones = ["交国内货代仓", "工厂交货(EXW)", "装船(FOB)", "国际快递发出"];

export function deliveryLabel(order: Partial<Order>, today = hongKongToday()) {
  if (order.is_refund_or_cancelled) return "";
  const due = order.promised_delivery_date;
  const actual = order.actual_delivered_date;
  const pending = order.shipping_status === "已发货" && !actual;
  if (!due) return pending && order.fulfillment_mode === "production" ? "待确认交付" : "";
  const days = (Date.parse(due) - Date.parse(actual || today)) / 86400000;
  if (actual) return days < 0 ? "延期 " + -days + " 天交付" : "按时交付";
  return (
    (pending ? "待确认交付 · " : "") +
    (days < 0 ? "已逾期 " + -days + " 天" : days === 0 ? "今日到期" : "距交期 " + days + " 天")
  );
}
