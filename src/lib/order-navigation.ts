export type OrderView = "all" | "pendingShipping" | "ready" | "pendingBalance" | "shippedUnpaid";
export type QueueTab = "shipping" | "balance" | "follow";

export function dashboardQueue(value?: string | null): QueueTab {
  return value === "balance" || value === "follow" ? value : "shipping";
}

export function dashboardPeriodHref(href: string, queue: QueueTab) {
  if (queue === "shipping") return href;
  return href + (href.includes("?") ? "&" : "?") + "queue=" + queue;
}

const fields = ["search", "country", "productLine", "month", "shippingStatus"] as const;
type ListFilters = Partial<Record<(typeof fields)[number] | Exclude<OrderView, "all">, string>>;

export function orderView(filters: ListFilters): OrderView {
  // Old dashboard links carry both a parent and its more specific subset.
  if (filters.shippedUnpaid === "1") return "shippedUnpaid";
  if (filters.ready === "1") return "ready";
  if (filters.pendingShipping === "1") return "pendingShipping";
  if (filters.pendingBalance === "1") return "pendingBalance";
  return "all";
}

export function orderListHref(view: OrderView, filters: ListFilters = {}, page = 1) {
  const params = new URLSearchParams();
  if (view !== "all") params.set(view, "1");
  for (const name of fields) {
    const value = filters[name];
    if (typeof value === "string" && value.trim()) params.set(name, value.trim());
  }
  if (page > 1) params.set("page", String(page));
  return params.size ? "/orders?" + params.toString() : "/orders";
}

export function orderListReturn(target?: string | null) {
  if (typeof target !== "string" || !/^\/(orders|dashboard)(?:\?|$)/.test(target) || /[\\#\r\n]/.test(target)) return null;
  const [pathname, ...query] = target.split("?");
  const searchParams = new URLSearchParams(query.join("?"));
  if (pathname === "/orders") {
    const filters = Object.fromEntries(searchParams);
    const page = Number(filters.page);
    return orderListHref(orderView(filters), filters, Number.isSafeInteger(page) ? page : 1);
  }
  const retained = new URLSearchParams();
  for (const field of ["period", "startDate", "endDate"]) {
    const value = searchParams.get(field);
    if (value) retained.set(field, value);
  }
  const queue = dashboardQueue(searchParams.get("queue"));
  if (queue !== "shipping") retained.set("queue", queue);
  return retained.size ? "/dashboard?" + retained.toString() : "/dashboard";
}

export function orderEditHref(id: string, returnTo?: string | null) {
  const back = orderListReturn(returnTo);
  return "/orders/" + id + "/edit" + (back ? "?back=" + encodeURIComponent(back) : "");
}

export function orderResultHref(href: string, completed?: string) {
  if (completed !== "shipping" && completed !== "payment") return href;
  return href + (href.includes("?") ? "&" : "?") + "completed=" + completed;
}
