import type { OrderItem } from "@/lib/types";
import type { CatalogLine } from "@/lib/catalog/sales-selection";

export type OrderDraft = Omit<OrderItem, "created_at" | "updated_at" | "sort_order" | "order_id">;
export type OrderSources = Record<"factory" | "clearance", string[]>;

export function catalogOrigin(line: CatalogLine) {
  return line.businessLine ?? (line.category === "尾货专区" ? "clearance" : "factory");
}

export function orderCategory(line: CatalogLine) {
  return line.category === "尾货专区" ? "女包" : line.category;
}

export function lineAmount(quantity: number, unit: number) {
  return Math.round(unit * 100) * quantity / 100;
}

export function checkedAmount(quantity: number, unit: number | null, total: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("数量必须是非负整数");
  for (const value of [unit, total]) {
    if (value !== null && (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100)) ||
        Math.round(value * 100) / 100 !== value)) throw new Error("金额必须是非负数，最多保留两位小数");
  }
  if (unit !== null && lineAmount(quantity, unit) !== total) throw new Error("成交单价与小计不符，请重新核对");
  return total;
}
