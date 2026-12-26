export const SHIPPING_STATUSES = ["未发货", "备货中", "部分发货", "已发货", "无需发货"] as const;
export const SHIPPING_METHODS = ["快运", "物流", "自提/其他", "国内货代仓", "国际快递", "空运", "海运整柜(FCL)", "海运拼箱(LCL)", "国内快运物流", "自提"] as const;
/** Canonical deduplicated options for UI selectors (preserves legacy values in SHIPPING_METHODS for backward compat). */
export const SHIPPING_METHOD_OPTIONS = ["国内货代仓", "国际快递", "空运", "海运整柜(FCL)", "海运拼箱(LCL)", "国内快运物流", "自提"] as const;
export const PENDING_SHIPPING_STATUSES = ["未发货", "备货中", "部分发货"] as const;

export type ShippingStatus = (typeof SHIPPING_STATUSES)[number];
export type ShippingMethod = (typeof SHIPPING_METHODS)[number];

export function normalizeShippingStatus(value: string | null | undefined): ShippingStatus {
  const trimmed = value?.trim();
  return SHIPPING_STATUSES.includes(trimmed as ShippingStatus) ? (trimmed as ShippingStatus) : "未发货";
}

export function normalizeShippingMethod(value: string | null | undefined): ShippingMethod | null {
  const trimmed = value?.trim();
  return SHIPPING_METHODS.includes(trimmed as ShippingMethod) ? (trimmed as ShippingMethod) : null;
}

export function isPendingShippingStatus(value: string | null | undefined) {
  return PENDING_SHIPPING_STATUSES.some((status) => status === normalizeShippingStatus(value));
}

export function needsShippingInfoReminder(order: {
  is_refund_or_cancelled: boolean;
  shipping_status: string | null;
  tracking_no: string | null;
  shipping_date: string | null;
}) {
  return !order.is_refund_or_cancelled && normalizeShippingStatus(order.shipping_status) === "已发货"
    && !order.tracking_no?.trim() && !order.shipping_date?.trim();
}

// The order date is not a promised delivery date. Only active orders have a timer.
export function shippingCaption(order: {
  is_refund_or_cancelled: boolean;
  shipping_status: string | null;
  shipping_date: string | null;
  order_date: string | null;
}, today: string) {
  if (order.is_refund_or_cancelled) return null;
  if (order.shipping_status === "已发货") return order.shipping_date || "未填发货日期";
  if (order.shipping_status === "部分发货") return order.shipping_date || null;
  if (!isPendingShippingStatus(order.shipping_status) || !order.order_date) return null;
  const days = (Date.parse(today) - Date.parse(order.order_date)) / 86400000;
  if (!Number.isInteger(days) || days < 0) return null;
  return days ? `下单 ${days} 天` : "今日下单";
}
