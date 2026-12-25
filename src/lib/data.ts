import { unstable_cache } from "next/cache";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import { PENDING_SHIPPING_STATUSES, SHIPPING_STATUSES } from "@/lib/shipping";
import { computeOrderBalance, roundRmb } from "@/lib/payment";
import { findSuspectedDuplicateCustomers, type DuplicateCustomerGroup } from "@/lib/customer-dedup";
import {
  buildCustomerMatchKey,
  hongKongToday,
  hydrateCustomerLiveMetrics,
  normalizeCustomerSort,
  type CustomerQuoteRecord,
} from "@/lib/followups";
import { resolveEffectivePipelineStage, type BuyerIntentSignal } from "@/lib/crm";
import type { Customer, CustomerFollowup, CustomerSample, Order, OrderItem, OrderPayment } from "@/lib/types";
import type { TradeDocument } from "@/lib/trade-documents/model";

export type DataResult<T> = {
  data: T;
  configured: boolean;
  error?: string;
};

const emptyResult = <T>(data: T, error?: string): DataResult<T> => ({
  data,
  configured: isSupabaseConfigured(),
  error,
});

export type OrderFilters = {
  country?: string;
  productLine?: string;
  month?: string;
  shippingStatus?: string;
  pendingShipping?: string;
  pendingBalance?: string;
  ready?: string;
  shippedUnpaid?: string;
  search?: string;
};

export type OrderFilterOptions = {
  countries: string[];
  productLines: string[];
  months: string[];
  shippingStatuses: string[];
};

function cleanFilter(value?: string) {
  return value && value.trim() ? value.trim() : undefined;
}

const getCachedPendingShippingCount = unstable_cache(
  async (): Promise<number | null> => {
    try {
      const supabase = getSupabaseAdminClient();
      const { count, error } = await supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("is_refund_or_cancelled", false)
        .in("shipping_status", [...PENDING_SHIPPING_STATUSES]);

      if (error) return null;
      return typeof count === "number" ? count : null;
    } catch {
      return null;
    }
  },
  ["pending-shipping-count"],
  { revalidate: 30, tags: ["orders"] },
);

export async function getPendingShippingCount(): Promise<number | null> {
  if (!isSupabaseConfigured()) return null;
  return getCachedPendingShippingCount();
}

export type OrderStatusTabCounts = {
  all: number;
  pendingBalance: number;
  pendingShipping: number;
  ready: number;
  shippedUnpaid: number;
};

const getCachedOrderStatusTabCounts = unstable_cache(
  async (): Promise<OrderStatusTabCounts | null> => {
    try {
      const supabase = getSupabaseAdminClient();
      const [allRes, balanceRes, shippingRes, readyRes, shippedUnpaidRes] = await Promise.all([
        supabase.from("orders").select("id", { count: "exact", head: true }),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("is_refund_or_cancelled", false)
          .eq("payment_status", "定金"),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("is_refund_or_cancelled", false)
          .in("shipping_status", [...PENDING_SHIPPING_STATUSES]),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("is_refund_or_cancelled", false)
          .eq("payment_status", "已付全款")
          .in("shipping_status", [...PENDING_SHIPPING_STATUSES]),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("is_refund_or_cancelled", false)
          .eq("payment_status", "定金")
          .in("shipping_status", ["部分发货", "已发货"]),
      ]);
      if (allRes.error || balanceRes.error || shippingRes.error || readyRes.error || shippedUnpaidRes.error) {
        return null;
      }
      return {
        all: allRes.count ?? 0,
        pendingBalance: balanceRes.count ?? 0,
        pendingShipping: shippingRes.count ?? 0,
        ready: readyRes.count ?? 0,
        shippedUnpaid: shippedUnpaidRes.count ?? 0,
      };
    } catch {
      return null;
    }
  },
  ["order-status-tab-counts"],
  { revalidate: 30, tags: ["orders"] },
);

export async function getOrderStatusTabCounts(): Promise<OrderStatusTabCounts | null> {
  if (!isSupabaseConfigured()) return null;
  return getCachedOrderStatusTabCounts();
}

export async function getOrders(filters: OrderFilters = {}, limit = 200, offset = 0): Promise<DataResult<Order[]> & { count: number; repeatIds?: Set<string> }> {
  if (!isSupabaseConfigured()) return { ...emptyResult([]), count: 0 };

  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("orders")
    .select("*", { count: "exact" })
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  const country = cleanFilter(filters.country);
  const productLine = cleanFilter(filters.productLine);
  const month = cleanFilter(filters.month);
  const shippingStatus = cleanFilter(filters.shippingStatus);
  const pendingShipping = cleanFilter(filters.pendingShipping);
  const pendingBalance = cleanFilter(filters.pendingBalance);
  const search = cleanFilter(filters.search);

  const pattern = search ? "%" + search.replace(/[\\%_]/g, match => "\\" + match) + "%" : undefined;
  const { data: page, error: rpcError } = await supabase.rpc("order_list_page", {
    p_filters: {
      country, productLine, shippingStatus, pendingShipping, pendingBalance, pattern,
      month: month ? month + "-01" : undefined, until: month ? nextMonth(month) : undefined,
      ready: filters.ready, shippedUnpaid: filters.shippedUnpaid,
    },
    p_offset: offset, p_limit: limit, p_pending: [...PENDING_SHIPPING_STATUSES],
  });
  if (!rpcError && page) return { ...emptyResult(page.rows), count: page.total, repeatIds: new Set<string>(page.repeatIds) };
  if (rpcError && !["PGRST202","42883"].includes(rpcError.code)) {
    return { ...emptyResult([], rpcError.message), count: 0 };
  }

  if (country) query = query.eq("country", country);
  if (productLine) query = query.eq("product_line", productLine);
  if (shippingStatus) query = query.eq("shipping_status", shippingStatus);
  if (pendingShipping === "1") {
    query = query.eq("is_refund_or_cancelled", false).in("shipping_status", [...PENDING_SHIPPING_STATUSES]);
  }
  if (pendingBalance === "1") {
    query = query.eq("is_refund_or_cancelled", false).eq("payment_status", "定金");
  }
  if (filters.ready === "1") {
    query = query.eq("is_refund_or_cancelled", false).eq("payment_status", "已付全款")
      .in("shipping_status", [...PENDING_SHIPPING_STATUSES]);
  }
  if (filters.shippedUnpaid === "1") {
    query = query.eq("is_refund_or_cancelled", false).eq("payment_status", "定金").in("shipping_status", ["部分发货", "已发货"]);
  }
  if (month) {
    query = query.gte("order_date", `${month}-01`).lt("order_date", nextMonth(month));
  }
  if (search) {
    const escaped = search.replace(/[\\%_]/g, (match) => `\\${match}`);
    const { data: aliases, error: aliasError } = await supabase.from("order_number_aliases")
      .select("order_id").ilike("order_no", `%${escaped}%`).not("order_id", "is", null);
    if (aliasError) return { ...emptyResult([], aliasError.message), count: 0 };
    const aliasIds = Array.from(new Set((aliases ?? []).map((alias) => alias.order_id).filter(Boolean)));
    const aliasFilter = aliasIds.length ? `,id.in.(${aliasIds.join(",")})` : "";
    const pattern = `"%${escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`;
    query = query.or(`customer_name.ilike.${pattern},contact.ilike.${pattern},order_no.ilike.${pattern},legacy_order_no.ilike.${pattern},tracking_no.ilike.${pattern}${aliasFilter}`);
  }

  const { data, error, count } = await query;

  if (error) return { ...emptyResult([], error.message), count: 0 };
  const rows = (data ?? []) as Order[];
  return { ...emptyResult(rows), count: count ?? rows.length };
}

export async function getOrderOptions() {
  const { data, error } = await getSupabaseAdminClient().from("orders")
    .select("id,order_no,customer_name,is_refund_or_cancelled")
    .eq("is_refund_or_cancelled", false)
    .order("order_date", { ascending: false }).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error("关联订单加载失败，请重试");
  return { data: data ?? [] };
}

export async function getOrderById(id: string): Promise<DataResult<Order | null>> {
  if (!isSupabaseConfigured()) return emptyResult(null);

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("orders").select("*").eq("id", id).single();

  if (error) return emptyResult(null, error.message);
  return emptyResult(data as Order);
}

export async function getOrderItemsByOrderId(order: Order): Promise<DataResult<OrderItem[]>> {
  const fallbackItem: OrderItem[] = [{
    id: "",
    order_id: order.id,
    product_line: order.product_line ?? "女包",
    quantity: order.quantity,
    sales_amount_rmb: order.sales_amount_rmb,
    sort_order: 0,
    created_at: "",
    updated_at: "",
  }];
  if (!isSupabaseConfigured()) return emptyResult(fallbackItem);

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("order_items")
    .select("*")
    .eq("order_id", order.id)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) return emptyResult(fallbackItem, error.message);
  const items = (data ?? []) as OrderItem[];
  return emptyResult(items.length ? items : fallbackItem);
}

export async function getOrderPaymentsByOrderId(orderId: string): Promise<DataResult<OrderPayment[]> & { tableMissing?: boolean }> {
  if (!isSupabaseConfigured()) return emptyResult([]);

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("order_payments")
    .select("*")
    .eq("order_id", orderId)
    .order("payment_date", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    const missing = /order_payments/i.test(error.message) && (/does not exist|schema cache|Could not find/i.test(error.message));
    if (missing) return { ...emptyResult([]), tableMissing: true };
    return emptyResult([], error.message);
  }
  return emptyResult((data ?? []) as OrderPayment[]);
}

const loadOrderFilterOptions = unstable_cache(
  async (): Promise<DataResult<OrderFilterOptions>> => {
  const fallback: OrderFilterOptions = { countries: [], productLines: [], months: [], shippingStatuses: [...SHIPPING_STATUSES] };
  if (!isSupabaseConfigured()) return emptyResult(fallback);

  const supabase = getSupabaseAdminClient();
  const rpc = await supabase.rpc("get_order_filter_options");
  if (!rpc.error && rpc.data) {
    const parsed = rpc.data as { countries?: string[]; productLines?: string[]; months?: string[] };
    return emptyResult({
      countries: parsed.countries ?? [],
      productLines: parsed.productLines ?? [],
      months: parsed.months ?? [],
      shippingStatuses: [...SHIPPING_STATUSES],
    });
  }
  if (rpc.error && rpc.error.code !== "PGRST202" && rpc.error.code !== "42883") {
    return emptyResult(fallback, rpc.error.message);
  }

  const { data, error } = await supabase.from("orders").select("country,product_line,order_date");
  if (error) return emptyResult(fallback, error.message);

  const countries = new Set<string>();
  const productLines = new Set<string>();
  const months = new Set<string>();

  for (const order of data ?? []) {
    if (order.country) countries.add(order.country);
    if (order.product_line) productLines.add(order.product_line);
    if (order.order_date) months.add(order.order_date.slice(0, 7));
  }

  return emptyResult({
    countries: Array.from(countries).sort(),
    productLines: Array.from(productLines).sort(),
    months: Array.from(months).sort().reverse(),
    shippingStatuses: [...SHIPPING_STATUSES],
  });
  },
  ["order-filter-options"],
  { revalidate: 60, tags: ["orders"] },
);

export async function getOrderFilterOptions(): Promise<DataResult<OrderFilterOptions>> {
  if (!isSupabaseConfigured()) {
    return emptyResult({ countries: [], productLines: [], months: [], shippingStatuses: [...SHIPPING_STATUSES] });
  }
  return loadOrderFilterOptions();
}

export async function getRepeatOrderIds(orders: Order[]): Promise<Set<string>> {
  const valid = orders.filter((o) => !o.is_refund_or_cancelled);
  if (!valid.length || !isSupabaseConfigured()) return new Set();

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc("get_repeat_order_ids", {
    p_order_ids: valid.map((o) => o.id),
  });
  if (!error && Array.isArray(data)) {
    return new Set(data as string[]);
  }

  const grouped = new Map<string, Order[]>();
  for (const order of valid) {
    const key = buildCustomerMatchKey(order.contact, order.customer_name, order.country);
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push(order);
    grouped.set(key, list);
  }
  const repeatIds = new Set<string>();
  for (const list of grouped.values()) {
    list
      .sort((a, b) => `${a.order_date ?? ""}|${a.created_at ?? ""}|${a.id}`.localeCompare(`${b.order_date ?? ""}|${b.created_at ?? ""}|${b.id}`))
      .slice(1)
      .forEach((o) => repeatIds.add(o.id));
  }
  return repeatIds;
}

export type CustomerFilters = {
  followPriority?: string;
  valueLevel?: string;
  country?: string;
  search?: string;
  stage?: string;
  dueOnly?: string;
  sort?: string;
  pipelineStage?: string;
  leadSource?: string;
  waChannel?: string;
  tag?: string;
  riskOnly?: string;
};

export type CustomerFilterOptions = {
  followPriorities: string[];
  valueLevels: string[];
  countries: string[];
  pipelineStages: string[];
  leadSources: string[];
  waChannels: string[];
  tags: string[];
};

export type CustomerOverviewCounts = {
  all: number;
  ordered: number;
  prospect: number;
  due: number;
  unpaid: number;
  shippedUnpaid: number;
};

function isMissingLiveView(message?: string | null) {
  return Boolean(message && /customers_live/i.test(message) && /does not exist|schema cache|Could not find|42P01/i.test(message));
}

function isMissingInquiryTableError(message?: string | null) {
  return Boolean(message && /catalog_inquiries/i.test(message) && /does not exist|schema cache|Could not find|42P01/i.test(message));
}

export async function getCustomers(filters: CustomerFilters = {}, limit = 60, offset = 0) {
  if (!isSupabaseConfigured()) return { ...emptyResult<Customer[]>([]), count: 0 };

  const supabase = getSupabaseAdminClient();
  const followPriority = cleanFilter(filters.followPriority);
  const valueLevel = cleanFilter(filters.valueLevel);
  const country = cleanFilter(filters.country);
  const search = cleanFilter(filters.search);
  const stage = cleanFilter(filters.stage);
  const dueOnly = cleanFilter(filters.dueOnly);
  const pipelineStage = cleanFilter(filters.pipelineStage);
  const leadSource = cleanFilter(filters.leadSource);
  const waChannel = cleanFilter(filters.waChannel);
  const tag = cleanFilter(filters.tag);
  const riskOnly = cleanFilter(filters.riskOnly);
  const sort = normalizeCustomerSort(filters.sort);
  const dueCutoff = dueOnly === "1" || dueOnly === "today" ? addDays(hongKongToday(), dueOnly === "today" ? 0 : 7) : undefined;
  const pattern = search ? "%" + escapeLike(search) + "%" : undefined;

  const { data: rpcPage, error: rpcError } = await supabase.rpc("customer_list_page", {
    p_filters: {
      followPriority,
      valueLevel,
      country,
      stage,
      dueCutoff,
      pattern,
      pipelineStage,
      leadSource,
      waChannel,
      tag,
      riskOnly,
    },
    p_sort: sort,
    p_offset: offset,
    p_limit: limit,
  });

  if (!rpcError && rpcPage) {
    const parsed = rpcPage as { rows?: Customer[]; total?: number };
    return {
      ...emptyResult((parsed.rows ?? []).map((row) => hydrateCustomerLiveMetrics(row))),
      count: Number(parsed.total ?? 0),
    };
  }
  if (rpcError && !["PGRST202", "42883"].includes(rpcError.code ?? "")) {
    return { ...emptyResult<Customer[]>([], rpcError.message), count: 0 };
  }

  let query = supabase.from("customers").select("*", { count: "exact" });
  if (sort === "last_order_desc") {
    query = query.order("last_order_date", { ascending: false, nullsFirst: false });
  } else if (sort === "silent_desc") {
    query = query.order("days_since_last_order", { ascending: false, nullsFirst: false });
  } else if (sort === "due_asc") {
    query = query.order("next_follow_date", { ascending: true, nullsFirst: false });
  } else if (sort === "orders_desc") {
    query = query.order("total_orders", { ascending: false });
  } else if (sort === "created_desc") {
    query = query.order("created_at", { ascending: false });
  }
  query = query
    .order("total_sales_rmb", { ascending: false })
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (followPriority) query = query.eq("follow_priority", followPriority);
  if (valueLevel) query = query.eq("customer_value_level", valueLevel);
  if (country) query = query.eq("country", country);
  if (stage === "prospect") query = query.eq("total_orders", 0);
  if (stage === "ordered") query = query.gt("total_orders", 0);
  if (dueCutoff) {
    query = query.lte("next_follow_date", dueCutoff);
  }
  if (search) {
    const escaped = escapeLike(search);
    const quoted = '"%' + escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '%"';
    query = query.or(
      `name.ilike.${quoted},contact.ilike.${quoted},country.ilike.${quoted},remark.ilike.${quoted},default_buyer_name.ilike.${quoted}`,
    );
  }

  const { data, error, count } = await query;

  if (error) return { ...emptyResult<Customer[]>([], error.message), count: 0 };
  const rows = ((data ?? []) as Customer[]).map((row) => hydrateCustomerLiveMetrics(row));
  return { ...emptyResult(rows), count: count ?? rows.length };
}

const loadCustomerOverviewStats = unstable_cache(
  async (dueCutoff: string): Promise<
    DataResult<{
      counts: CustomerOverviewCounts;
      pipelineCounts: Record<string, number>;
      filterOptions: CustomerFilterOptions;
    }>
  > => {
    const emptyCounts: CustomerOverviewCounts = {
      all: 0,
      ordered: 0,
      prospect: 0,
      due: 0,
      unpaid: 0,
      shippedUnpaid: 0,
    };
    const emptyOptions: CustomerFilterOptions = {
      followPriorities: [],
      valueLevels: [],
      countries: [],
      pipelineStages: [],
      leadSources: [],
      waChannels: [],
      tags: [],
    };
    const supabase = getSupabaseAdminClient();
    const rpc = await supabase.rpc("get_customer_overview_stats", { p_due_cutoff: dueCutoff });
    if (!rpc.error && rpc.data) {
      const parsed = rpc.data as {
        counts?: Partial<CustomerOverviewCounts>;
        pipelineCounts?: Record<string, number>;
        filterOptions?: Partial<CustomerFilterOptions>;
      };
      return emptyResult({
        counts: { ...emptyCounts, ...(parsed.counts ?? {}) },
        pipelineCounts: parsed.pipelineCounts ?? {},
        filterOptions: { ...emptyOptions, ...(parsed.filterOptions ?? {}) },
      });
    }
    if (rpc.error && rpc.error.code !== "PGRST202" && rpc.error.code !== "42883") {
      return emptyResult({ counts: emptyCounts, pipelineCounts: {}, filterOptions: emptyOptions }, rpc.error.message);
    }
    const [counts, options] = await Promise.all([getCustomerCounts(), getCustomerFilterOptions()]);
    return emptyResult(
      {
        counts: { ...emptyCounts, ...counts.data },
        pipelineCounts: {},
        filterOptions: { ...emptyOptions, ...options.data },
      },
      counts.error ?? options.error,
    );
  },
  ["customer-overview-stats"],
  { revalidate: 30, tags: ["customers", "orders"] },
);

export async function getCustomerOverviewStats() {
  if (!isSupabaseConfigured()) {
    return emptyResult({
      counts: { all: 0, ordered: 0, prospect: 0, due: 0, unpaid: 0, shippedUnpaid: 0 },
      pipelineCounts: {} as Record<string, number>,
      filterOptions: {
        followPriorities: [],
        valueLevels: [],
        countries: [],
        pipelineStages: [],
        leadSources: [],
        waChannels: [],
        tags: [],
      },
    });
  }
  return loadCustomerOverviewStats(addDays(hongKongToday(), 7));
}

const loadBuyerIntentRadar = unstable_cache(
  async (hours: number, limit: number): Promise<DataResult<BuyerIntentSignal[]>> => {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.rpc("get_buyer_intent_radar", {
      p_hours: hours,
      p_limit: limit,
    });
    if (error) {
      if (["PGRST202", "42883"].includes(error.code ?? "")) {
        return emptyResult([]);
      }
      return emptyResult([], error.message);
    }
    const rows = Array.isArray(data) ? (data as BuyerIntentSignal[]) : [];
    return emptyResult(rows);
  },
  ["buyer-intent-radar"],
  { revalidate: 30, tags: ["customers", "orders"] },
);

export async function getBuyerIntentRadar(hours = 72, limit = 10): Promise<DataResult<BuyerIntentSignal[]>> {
  if (!isSupabaseConfigured()) return emptyResult([]);
  return loadBuyerIntentRadar(hours, limit);
}

export async function getPipelineProspects(
  filters: Pick<CustomerFilters, "search" | "country" | "leadSource" | "waChannel" | "tag"> = {},
  limit = 200,
): Promise<DataResult<Customer[]>> {
  if (!isSupabaseConfigured()) return emptyResult([]);
  const supabase = getSupabaseAdminClient();
  const search = cleanFilter(filters.search);
  const country = cleanFilter(filters.country);
  const leadSource = cleanFilter(filters.leadSource);
  const waChannel = cleanFilter(filters.waChannel);
  const tag = cleanFilter(filters.tag);
  const pattern = search ? "%" + escapeLike(search) + "%" : undefined;

  const { data: rpcPage, error: rpcError } = await supabase.rpc("customer_list_page", {
    p_filters: {
      stage: "prospect",
      country,
      leadSource,
      waChannel,
      tag,
      pattern,
    },
    p_sort: "due_asc",
    p_offset: 0,
    p_limit: limit,
  });

  if (!rpcError && rpcPage) {
    const parsed = rpcPage as { rows?: Customer[] };
    const rows = (parsed.rows ?? []).map((row) => {
      const live = hydrateCustomerLiveMetrics(row);
      return { ...live, pipeline_stage: resolveEffectivePipelineStage(live) };
    });
    return emptyResult(rows);
  }
  if (rpcError && !["PGRST202", "42883"].includes(rpcError.code ?? "")) {
    return emptyResult([], rpcError.message);
  }

  let query = supabase
    .from("customers")
    .select("*")
    .eq("total_orders", 0)
    .order("next_follow_date", { ascending: true, nullsFirst: false })
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (country) query = query.eq("country", country);
  const { data, error } = await query;
  if (error) return emptyResult([], error.message);
  const rows = ((data ?? []) as Customer[]).map((row) => {
    const live = hydrateCustomerLiveMetrics(row);
    return { ...live, pipeline_stage: resolveEffectivePipelineStage(live) };
  });
  return emptyResult(rows);
}

export async function getCustomerCounts() {
  const empty = { all: 0, ordered: 0, prospect: 0, due: 0 };
  if (!isSupabaseConfigured()) return emptyResult(empty);
  const supabase = getSupabaseAdminClient();
  const count = () => supabase.from("customers").select("id", { count: "exact", head: true });
  const [all, ordered, prospect, due] = await Promise.all([
    count(), count().gt("total_orders", 0), count().eq("total_orders", 0),
    count().lte("next_follow_date", addDays(hongKongToday(), 7)),
  ]);
  return emptyResult(
    { all: all.count ?? 0, ordered: ordered.count ?? 0, prospect: prospect.count ?? 0, due: due.count ?? 0 },
    all.error?.message ?? ordered.error?.message ?? prospect.error?.message ?? due.error?.message,
  );
}

export async function getDueFollowCustomers(limit = 12): Promise<DataResult<Customer[]>> {
  if (!isSupabaseConfigured()) return emptyResult([]);
  const supabase = getSupabaseAdminClient();
  const cutoff = addDays(hongKongToday(), 7);
  let { data, error } = await supabase
    .from("customers_live")
    .select("*")
    .not("next_follow_date", "is", null)
    .lte("next_follow_date", cutoff)
    .neq("follow_priority", "不再跟进")
    .order("next_follow_date", { ascending: true })
    .order("total_sales_rmb", { ascending: false })
    .limit(limit);
  if (error && isMissingLiveView(error.message)) {
    ({ data, error } = await supabase
      .from("customers")
      .select("*")
      .not("next_follow_date", "is", null)
      .lte("next_follow_date", cutoff)
      .order("next_follow_date", { ascending: true })
      .order("total_sales_rmb", { ascending: false })
      .limit(limit));
  }
  if (error) return emptyResult([], error.message);
  const rows = ((data ?? []) as Customer[])
    .map((row) => hydrateCustomerLiveMetrics(row))
    .filter((row) => row.follow_priority !== "不再跟进");
  return emptyResult(rows);
}

export async function getCustomerFollowups(customerId: string): Promise<DataResult<CustomerFollowup[]> & { tableMissing?: boolean }> {
  if (!isSupabaseConfigured()) return emptyResult([]);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("customer_followups")
    .select("*")
    .eq("customer_id", customerId)
    .order("follow_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    const missing = /customer_followups/i.test(error.message) && /does not exist|schema cache|Could not find/i.test(error.message);
    if (missing) return { ...emptyResult([]), tableMissing: true };
    return emptyResult([], error.message);
  }
  return emptyResult((data ?? []) as CustomerFollowup[]);
}

export type CustomerPurchasedSku = {
  orderCode: string;
  catalogSku: string;
  title: string;
  specification: string;
  referenceCny: number | null;
  totalQty: number;
  totalSalesRmb: number;
  lastOrderDate: string;
  orderCount: number;
};

export type CustomerShareRecord = {
  id: string;
  token: string;
  shortCode: string;
  title: string;
  customerLabel: string;
  status: string;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
  topClickedSkus: Array<{ sku: string; count: number }>;
};

export type CustomerInquiryItemPreview = {
  productId?: string;
  orderCode: string;
  sku?: string;
  qty: number;
  variantLabel?: string;
  colorNames?: string[];
  unitPricePrimary?: number | null;
  referenceCny?: number | null;
};

export type CustomerInquiryRecord = {
  id: string;
  shortCode: string;
  shareId: string;
  shareShortCode: string;
  shareTitle: string;
  orderMode: "ready_stock" | "oem";
  destination: string;
  currencyPrimary: string;
  totalStyles: number;
  totalPcs: number;
  estPrimaryTotal: number | null;
  estCnyTotal: number | null;
  items: CustomerInquiryItemPreview[];
  status: "new" | "quoted" | "ordered" | "archived";
  linkedPiId: string | null;
  piStatus: string | null;
  piVersion: number;
  linkedOrderId: string | null;
  createdAt: string;
};

export type CustomerPanoramicData = {
  tradeDocuments: TradeDocument[];
  quoteHistory: CustomerQuoteRecord[];
  purchasedSkus: CustomerPurchasedSku[];
  shareLinks: CustomerShareRecord[];
  inquiries: CustomerInquiryRecord[];
  samples: CustomerSample[];
  payments: OrderPayment[];
};

function isMissingSampleTableError(message?: string | null): boolean {
  return Boolean(message && /customer_samples.*does not exist|schema cache|relation.*customer_samples/i.test(message));
}

export async function getCustomerSamples(customerId: string, limit = 50): Promise<CustomerSample[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("customer_samples")
    .select("*")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingSampleTableError(error.message)) return [];
    return [];
  }
  return (data ?? []) as CustomerSample[];
}

function mapInquiryRow(row: Record<string, unknown>): CustomerInquiryRecord {
  const rawStatus = String(row.status ?? "new");
  const status: CustomerInquiryRecord["status"] =
    rawStatus === "quoted" || rawStatus === "ordered" || rawStatus === "archived" ? rawStatus : "new";
  const piRel = row.pi as { status?: string; current_version?: number } | null | undefined;
  return {
    id: String(row.id ?? ""),
    shortCode: String(row.short_code ?? row.shortCode ?? ""),
    shareId: String(row.share_id ?? row.shareId ?? ""),
    shareShortCode: String(row.share_short_code ?? row.shareShortCode ?? ""),
    shareTitle: String(row.share_title ?? row.shareTitle ?? ""),
    orderMode: (row.order_mode ?? row.orderMode) === "oem" ? "oem" : "ready_stock",
    destination: String(row.destination ?? ""),
    currencyPrimary: String(row.currency_primary ?? row.currencyPrimary ?? "USD"),
    totalStyles: Number(row.total_styles ?? row.totalStyles ?? 0),
    totalPcs: Number(row.total_pcs ?? row.totalPcs ?? 0),
    estPrimaryTotal:
      row.est_primary_total !== null && row.est_primary_total !== undefined
        ? Number(row.est_primary_total)
        : row.estPrimaryTotal !== null && row.estPrimaryTotal !== undefined
          ? Number(row.estPrimaryTotal)
          : null,
    estCnyTotal:
      row.est_cny_total !== null && row.est_cny_total !== undefined
        ? Number(row.est_cny_total)
        : row.estCnyTotal !== null && row.estCnyTotal !== undefined
          ? Number(row.estCnyTotal)
          : null,
    items: Array.isArray(row.items) ? (row.items as CustomerInquiryItemPreview[]) : [],
    status,
    linkedPiId: (row.linked_pi_id ?? row.linkedPiId ?? null) as string | null,
    piStatus: String(row.pi_status ?? row.piStatus ?? piRel?.status ?? "") || null,
    piVersion: Number(row.pi_version ?? row.piVersion ?? piRel?.current_version ?? 0),
    linkedOrderId: (row.linked_order_id ?? row.linkedOrderId ?? null) as string | null,
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
  };
}

export async function getCustomerInquiries(customerId: string, contact?: string | null, limit = 50): Promise<CustomerInquiryRecord[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("catalog_inquiries")
    .select("*, pi:trade_documents!linked_pi_id(status,current_version)")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingInquiryTableError(error.message)) return [];
    const fallback = await supabase
      .from("catalog_inquiries")
      .select("*")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (fallback.error) return [];
    return ((fallback.data ?? []) as Record<string, unknown>[]).map(mapInquiryRow);
  }
  const direct = ((data ?? []) as Record<string, unknown>[]).map(mapInquiryRow);
  const contactKey = buildCustomerMatchKey(contact);
  if (!contactKey) return direct;
  const { data: unlinked } = await supabase
    .from("catalog_inquiries")
    .select("*")
    .is("customer_id", null)
    .neq("customer_contact", "")
    .order("created_at", { ascending: false })
    .limit(200);
  if (!unlinked?.length) return direct;
  const seen = new Set(direct.map((x) => x.id));
  const extra = (unlinked as Record<string, unknown>[])
    .filter((row) => !seen.has(String(row.id)) && buildCustomerMatchKey(String(row.customer_contact ?? "")) === contactKey)
    .map(mapInquiryRow);
  return [...direct, ...extra]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function getCustomerWorkspace(id: string) {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseAdminClient().rpc("customer_workspace", { p_id: id });
  if (error && !["PGRST202", "42883"].includes(error.code)) throw new Error("读取客户资料失败，请重试");
  if (!error) {
    if (!data?.customer) return null;
    const { customerShareSummaries } = await import("@/lib/catalog/catalogShareRepository");
    const customer = hydrateCustomerLiveMetrics(data.customer as Customer);
    const customerResult = emptyResult<Customer>(customer);
    const ordersResult = emptyResult<Order[]>(data.orders ?? []);
    const followupsResult: Awaited<ReturnType<typeof getCustomerFollowups>> = emptyResult<CustomerFollowup[]>(data.followups ?? []);
    const inquiries = Array.isArray(data.inquiries)
      ? (data.inquiries as Record<string, unknown>[]).map(mapInquiryRow)
      : await getCustomerInquiries(customer.id, customer.contact);
    const samples: CustomerSample[] = Array.isArray(data.samples)
      ? (data.samples as CustomerSample[])
      : await getCustomerSamples(customer.id);
    const payments: OrderPayment[] = Array.isArray(data.payments)
      ? (data.payments as OrderPayment[])
      : [];
    const panoramic = formatCustomerHistory(
      customerResult.data,
      ordersResult.data,
      data.documents ?? [],
      data.items ?? [],
      customerShareSummaries(data.shares ?? [], data.events ?? []),
      inquiries,
      samples,
      payments,
    );
    return { customerResult, ordersResult, followupsResult, panoramic };
  }
  const customerResult = await getCustomerById(id);
  if (!customerResult.data) return null;
  const [ordersResult, followupsResult] = await Promise.all([
    getOrdersForCustomer(customerResult.data), getCustomerFollowups(id),
  ]);
  const panoramic = await getCustomerPanoramicData(customerResult.data, ordersResult.data);
  return { customerResult, ordersResult, followupsResult, panoramic };
}

async function getCustomerPanoramicData(customer: Customer, orders: Order[]): Promise<CustomerPanoramicData> {
  if (!isSupabaseConfigured()) {
    return { tradeDocuments: [], quoteHistory: [], purchasedSkus: [], shareLinks: [], inquiries: [], samples: [], payments: [] };
  }
  const supabase = getSupabaseAdminClient();
  const orderIds = orders.map((o) => o.id);
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const contactKey = buildCustomerMatchKey(customer.contact);

  const [matchedDocs, orderItems, sharesRaw, inquiries, samples, payments] = await Promise.all([
    readAllPages<TradeDocument>((from, to) => supabase.rpc("find_customer_trade_documents", { p_customer_id: customer.id }, { count: "exact" })
      .select("*").order("document_date", { ascending: false }).order("id").range(from, to))
      .catch(async error => {
        if (!/find_customer_trade_documents.*(does not exist|schema cache)|Could not find the function.*find_customer_trade_documents/i.test(error.message)) throw error;
        const docs = await readAllPages<TradeDocument>((from, to) => supabase.from("trade_documents")
          .select("*", { count: "exact" }).order("document_date", { ascending: false }).order("id").range(from, to)).catch(() => []);
        const piIds = new Set(orders.map(order => order.source_pi_id).filter(Boolean));
        return docs.filter(doc => {
          if (doc.customer_id) return doc.customer_id === customer.id;
          if (doc.order_id) return orderById.has(doc.order_id);
          if (piIds.has(doc.id)) return true;
          return Boolean(contactKey && [doc.data?.buyer?.phone, doc.data?.buyer?.contact]
            .some(value => buildCustomerMatchKey(value) === contactKey));
        });
      }),
    Promise.all(Array.from({ length: Math.ceil(orderIds.length / 50) }, (_, index) =>
      readAllPages<OrderItem>((from, to) => supabase.from("order_items").select("*", { count: "exact" })
        .in("order_id", orderIds.slice(index * 50, (index + 1) * 50))
        .order("sort_order").order("id").range(from, to)),
    )).then(values => values.flat()).catch(() => []),
    import("@/lib/catalog/catalogShareRepository")
      .then(mod => mod.listCatalogSharesForCustomer(customer.id, contactKey ?? ""))
      .catch(() => []),
    getCustomerInquiries(customer.id, customer.contact).catch(() => []),
    getCustomerSamples(customer.id).catch(() => []),
    orderIds.length > 0
      ? supabase
          .from("order_payments")
          .select("*")
          .in("order_id", orderIds.slice(0, 50))
          .order("payment_date", { ascending: false })
          .limit(100)
          .then((res) => ((res.data ?? []) as OrderPayment[]), () => [] as OrderPayment[])
      : Promise.resolve([] as OrderPayment[]),
  ]);

  return formatCustomerHistory(customer, orders, matchedDocs, orderItems, sharesRaw, inquiries, samples, payments);
}

function formatCustomerHistory(
  customer: Customer,
  orders: Order[],
  matchedDocs: TradeDocument[],
  orderItems: OrderItem[],
  sharesRaw: Awaited<ReturnType<typeof import("@/lib/catalog/catalogShareRepository").listCatalogSharesForCustomer>>,
  inquiries: CustomerInquiryRecord[] = [],
  samples: CustomerSample[] = [],
  payments: OrderPayment[] = [],
): CustomerPanoramicData {
  const orderById = new Map(orders.map(o => [o.id, o]));
  const contactKey = buildCustomerMatchKey(customer.contact);
  const quoteHistory: CustomerQuoteRecord[] = [];
  for (const doc of matchedDocs) {
    if (doc.document_type === "packing" || doc.status === "void") continue;
    const currency = doc.data?.currency || "USD";
    const items = Array.isArray(doc.data?.items) ? doc.data.items : [];
    for (const item of items) {
      const unitPrice = String(item.unit_price ?? "").trim();
      if (!unitPrice && !item.catalog_snapshot) continue;
      quoteHistory.push({
        id: `doc-${doc.id}-${item.id}`,
        date: doc.document_date,
        source: doc.document_type === "pi" ? "PI" : "CI",
        sourceNo: doc.document_no,
        sourceHref: `/trade-documents/${doc.id}`,
        skuOrModel: item.catalog_snapshot?.orderCode || item.model || "-",
        description: item.description || item.chinese_name || item.catalog_snapshot?.title || "-",
        quantity: item.quantity ? `${item.quantity} ${item.unit || "pcs"}` : "-",
        unitPriceText: unitPrice ? `${currency} ${unitPrice}` : "未填单价",
        referenceCny: item.catalog_snapshot?.referenceCny ?? null,
        status: doc.status === "issued" ? `已出具 v${doc.current_version}` : "草稿",
      });
    }
  }

  const skuMap = new Map<string, CustomerPurchasedSku>();
  const countedSkuOrders = new Set<string>();

  for (const item of orderItems) {
    const order = orderById.get(item.order_id);
    if (!order || order.is_refund_or_cancelled) continue;
    const snap = item.catalog_snapshot;
    if (snap) {
      const avgRmb = item.quantity > 0 ? roundRmb(Number(item.sales_amount_rmb ?? 0) / item.quantity) : 0;
      quoteHistory.push({
        id: `ord-${item.id}`,
        date: order.order_date,
        source: "订单",
        sourceNo: order.order_no,
        sourceHref: `/orders/${order.id}/edit`,
        skuOrModel: snap.orderCode,
        description: snap.title || snap.category || item.product_line,
        quantity: `${item.quantity} 件`,
        unitPriceText: avgRmb > 0 ? `折均 ¥${avgRmb}` : `小计 ¥${item.sales_amount_rmb}`,
        referenceCny: snap.referenceCny ?? null,
        status: order.payment_status,
      });

      const key = snap.orderCode;
      const purchase = JSON.stringify([key, order.id]);
      const firstInOrder = !countedSkuOrders.has(purchase);
      countedSkuOrders.add(purchase);
      const prev = skuMap.get(key);
      if (prev) {
        prev.totalQty += Number(item.quantity ?? 0);
        prev.totalSalesRmb = roundRmb(prev.totalSalesRmb + Number(item.sales_amount_rmb ?? 0));
        if (firstInOrder) prev.orderCount += 1;
        if (order.order_date > prev.lastOrderDate) prev.lastOrderDate = order.order_date;
      } else {
        skuMap.set(key, {
          orderCode: snap.orderCode,
          catalogSku: snap.catalogSku,
          title: snap.title || snap.category,
          specification: snap.specification || "",
          referenceCny: snap.referenceCny ?? null,
          totalQty: Number(item.quantity ?? 0),
          totalSalesRmb: roundRmb(Number(item.sales_amount_rmb ?? 0)),
          lastOrderDate: order.order_date,
          orderCount: 1,
        });
      }
    }
  }

  quoteHistory.sort((a, b) => b.date.localeCompare(a.date));
  const purchasedSkus = Array.from(skuMap.values()).sort((a, b) => b.totalQty - a.totalQty);

  const shareLinks: CustomerShareRecord[] = (Array.isArray(sharesRaw) ? sharesRaw : [])
    .filter((share: { customerId?: string | null; customerContact?: string }) =>
      share.customerId ? share.customerId === customer.id
        : Boolean(contactKey && buildCustomerMatchKey(share.customerContact) === contactKey),
    )
    .map((share: {
      id: string;
      token: string;
      shortCode: string;
      title: string;
      customerLabel: string;
      status: string;
      viewCount: number;
      lastViewedAt: string | null;
      createdAt: string;
      stats?: { topClickedSkus?: Array<{ sku: string; count: number }> };
    }) => ({
      id: share.id,
      token: share.token,
      shortCode: share.shortCode,
      title: share.title,
      customerLabel: share.customerLabel,
      status: share.status,
      viewCount: Number(share.viewCount ?? 0),
      lastViewedAt: share.lastViewedAt ?? null,
      createdAt: share.createdAt,
      topClickedSkus: share.stats?.topClickedSkus ?? [],
    }));

  return {
    tradeDocuments: matchedDocs,
    quoteHistory: quoteHistory.slice(0, 60),
    purchasedSkus,
    shareLinks,
    inquiries,
    samples,
    payments,
  };
}

export async function getCustomerFilterOptions(): Promise<DataResult<CustomerFilterOptions>> {
  const fallback: CustomerFilterOptions = {
    followPriorities: [],
    valueLevels: [],
    countries: [],
    pipelineStages: [],
    leadSources: [],
    waChannels: [],
    tags: [],
  };
  if (!isSupabaseConfigured()) return emptyResult(fallback);

  const supabase = getSupabaseAdminClient();
  let data;
  try {
    data = await readAllPages((from, to) => supabase.from("customers")
      .select("follow_priority,customer_value_level,country", { count: "exact" }).order("id").range(from, to));
  } catch (error) {
    return emptyResult(fallback, error instanceof Error ? error.message : "读取客户筛选选项失败");
  }

  const followPriorities = new Set<string>();
  const valueLevels = new Set<string>();
  const countries = new Set<string>();

  for (const customer of data ?? []) {
    if (customer.follow_priority) followPriorities.add(customer.follow_priority);
    if (customer.customer_value_level) valueLevels.add(customer.customer_value_level);
    if (customer.country) countries.add(customer.country);
  }

  return emptyResult({
    followPriorities: Array.from(followPriorities).sort(),
    valueLevels: Array.from(valueLevels).sort(),
    countries: Array.from(countries).sort(),
    pipelineStages: [],
    leadSources: [],
    waChannels: [],
    tags: [],
  });
}

export async function getRecentFollowedCustomers(limit = 10): Promise<DataResult<Customer[]>> {
  if (!isSupabaseConfigured()) return emptyResult([]);

  const today = hongKongToday();
  const startDate = addDays(today, -4);
  const supabase = getSupabaseAdminClient();
  let { data, error } = await supabase
    .from("customers_live")
    .select("*")
    .not("last_follow_date", "is", null)
    .gte("last_follow_date", startDate)
    .lte("last_follow_date", today)
    .order("last_follow_date", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error && isMissingLiveView(error.message)) {
    ({ data, error } = await supabase
      .from("customers")
      .select("*")
      .not("last_follow_date", "is", null)
      .gte("last_follow_date", startDate)
      .lte("last_follow_date", today)
      .order("last_follow_date", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(limit));
  }

  if (error) return emptyResult([], error.message);
  return emptyResult(((data ?? []) as Customer[]).map((row) => hydrateCustomerLiveMetrics(row)));
}

export async function getCustomerById(id: string): Promise<DataResult<Customer | null>> {
  if (!isSupabaseConfigured()) return emptyResult(null);

  const supabase = getSupabaseAdminClient();
  let { data, error } = await supabase.from("customers_live").select("*").eq("id", id).single();
  if (error && isMissingLiveView(error.message)) {
    ({ data, error } = await supabase.from("customers").select("*").eq("id", id).single());
  }

  if (error) return emptyResult(null, error.message);
  return emptyResult(hydrateCustomerLiveMetrics(data as Customer));
}

export type TradeCustomerOption = {
  id: string;
  name: string;
  contact: string | null;
  country: string | null;
  default_buyer_name: string | null;
  default_buyer_address: string | null;
  default_currency: string | null;
  default_incoterm: string | null;
  default_payment_terms: string | null;
};

export async function getCustomerOptions(): Promise<{ data: TradeCustomerOption[] }> {
  if (!isSupabaseConfigured()) return { data: [] };
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("customers")
    .select(
      "id,name,contact,country,default_buyer_name,default_buyer_address,default_currency,default_incoterm,default_payment_terms",
    )
    .order("total_sales_rmb", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(300);
  if (error) return { data: [] };
  return { data: (data ?? []) as TradeCustomerOption[] };
}

export async function getOrdersForCustomer(customer: Customer, limit?: number): Promise<DataResult<Order[]>> {
  if (!isSupabaseConfigured()) return emptyResult([]);

  const maxRows = typeof limit === "number" && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : null;
  const supabase = getSupabaseAdminClient();
  const queryLinked = () => supabase.rpc("find_customer_orders", { p_customer_id: customer.id }, { count: "exact" })
    .select("*").order("order_date", { ascending: false }).order("id");
  const linked = await queryLinked().range(0, maxRows ? maxRows - 1 : 249);
  if (!linked.error) {
    if (maxRows) return emptyResult(((linked.data ?? []) as Order[]).slice(0, maxRows));
    try {
      const orders = await readAllPages<Order>((from, to) => from === 0 ? Promise.resolve(linked) :
        queryLinked().range(from, to));
      return emptyResult(orders);
    } catch (error) {
      return emptyResult([], error instanceof Error ? error.message : "读取客户历史订单失败");
    }
  }
  if (linked.error.code !== "PGRST202" && linked.error.code !== "42883") return emptyResult([], linked.error.message);
  let query = supabase
    .from("orders")
    .select("*")
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (customer.contact?.trim()) {
    query = query.eq("contact", customer.contact);
  } else {
    query = query.eq("customer_name", customer.name);
    if (customer.country?.trim()) query = query.eq("country", customer.country);
  }

  if (maxRows) query = query.limit(maxRows);
  const { data, error } = await query;
  if (error) return emptyResult([], error.message);
  return emptyResult((data ?? []) as Order[]);
}

export type DashboardData = {
  dueTodayCount: number;
  period: DashboardPeriodConfig;
  totalSalesRmb: number;
  totalOrders: number;
  totalQuantity: number;
  averageOrderAmountRmb: number;
  monthlySales: Array<{ month: string; sales: number; quantity: number }>;
  countrySales: Array<{ country: string; sales: number; quantity: number }>;
  followCustomers: Pick<
    Customer,
    "id" | "name" | "country" | "total_sales_rmb" | "last_order_date" | "days_since_last_order" | "follow_priority" | "follow_suggestion" | "next_follow_date" | "repurchase_status"
  >[];
  dueFollowCustomers: Pick<
    Customer,
    "id" | "name" | "contact" | "country" | "total_sales_rmb" | "repurchase_status" | "next_follow_date" | "last_follow_date" | "last_follow_result" | "remark"
  >[];
  buyerIntentRadar: BuyerIntentSignal[];
  pendingShipping: {
    count: number;
    readyCount: number;
    salesTotal: number;
    quantityTotal: number;
    orders: Pick<
      Order,
      | "id"
      | "order_no"
      | "order_date"
      | "customer_name"
      | "country"
      | "product_line"
      | "quantity"
      | "sales_amount_rmb"
      | "sales_amount_effective_rmb"
      | "payment_status"
      | "deposit_amount_rmb"
      | "received_amount_rmb"
      | "waived_amount_rmb"
      | "updated_at"
      | "payment_currency"
      | "rmb_payment_method"
      | "shipping_status"
      | "shipping_method"
      | "shipping_company"
      | "tracking_no"
      | "shipping_date"
      | "shipping_remark"
    >[];
  };
  pendingBalance: {
    count: number;
    shippedUnpaidCount: number;
    salesTotal: number;
    depositTotal: number;
    balanceTotal: number;
    orders: Pick<
      Order,
      | "id"
      | "order_no"
      | "order_date"
      | "customer_name"
      | "country"
      | "product_line"
      | "quantity"
      | "sales_amount_rmb"
      | "sales_amount_effective_rmb"
      | "payment_status"
      | "deposit_amount_rmb"
      | "received_amount_rmb"
      | "waived_amount_rmb"
      | "updated_at"
      | "payment_currency"
      | "rmb_payment_method"
      | "payment_remark"
      | "shipping_status"
    >[];
  };
};

export type DashboardPeriod = "default_12m" | "this_month" | "last_30d" | "last_90d" | "this_year" | "custom";
export type DashboardGrain = "day" | "month";

export type DashboardPeriodConfig = {
  period: DashboardPeriod;
  startDate: string;
  endDate: string;
  grain: DashboardGrain;
  label: string;
  detail: string;
  salesChartTitle: string;
  quantityChartTitle: string;
  error?: string;
};

export type DashboardPeriodInput = {
  period?: DashboardPeriod;
  startDate?: string;
  endDate?: string;
};

export async function getDashboardData(periodInput: DashboardPeriodInput = {}): Promise<DataResult<DashboardData>> {
  const period = resolveDashboardPeriod(periodInput);
  const fallback: DashboardData = {
    period,
    totalSalesRmb: 0,
    totalOrders: 0,
    totalQuantity: 0,
    averageOrderAmountRmb: 0,
    monthlySales: [],
    countrySales: [],
    followCustomers: [],
    dueFollowCustomers: [],
    buyerIntentRadar: [],
    dueTodayCount: 0,
    pendingShipping: {
      count: 0,
      readyCount: 0,
      salesTotal: 0,
      quantityTotal: 0,
      orders: [],
    },
    pendingBalance: {
      count: 0,
      shippedUnpaidCount: 0,
      salesTotal: 0,
      depositTotal: 0,
      balanceTotal: 0,
      orders: [],
    },
  };

  if (!isSupabaseConfigured()) return emptyResult(fallback);

    const supabase = getSupabaseAdminClient();
  const today = hongKongToday();
  const dueCutoff = addDays(today, 7);
  const shipping = () => supabase.from("orders").select("*")
    .eq("is_refund_or_cancelled", false).in("shipping_status", [...PENDING_SHIPPING_STATUSES])
    .order("order_date").order("id");
  const balanceQuery = () => supabase.from("orders").select("*")
    .eq("is_refund_or_cancelled", false).eq("payment_status", "定金").order("order_date").order("id");
  const riskStates = ["部分发货", "已发货"];

  const loadFollowCustomers = async () => {
    const res = await supabase.from("customers_live")
      .select("id,name,country,total_orders,total_sales_rmb,last_order_date,days_since_last_order,follow_priority,follow_suggestion,next_follow_date,repurchase_status,last_follow_result")
      .in("follow_priority", ["优先跟进", "可跟进", "意向跟进"])
      .order("total_sales_rmb", { ascending: false }).limit(12);
    if (!res.error || !isMissingLiveView(res.error.message)) return res;
    return supabase.from("customers")
      .select("id,name,country,total_orders,total_sales_rmb,last_order_date,days_since_last_order,follow_priority,follow_suggestion,next_follow_date,repurchase_status,last_follow_result")
      .in("follow_priority", ["优先跟进", "可跟进", "意向跟进"])
      .order("total_sales_rmb", { ascending: false }).limit(12);
  };
  const loadDueCustomers = async () => {
    const res = await supabase.from("customers_live")
      .select("id,name,contact,country,total_sales_rmb,repurchase_status,next_follow_date,last_follow_date,last_follow_result,remark,follow_priority")
      .lte("next_follow_date", dueCutoff)
      .neq("follow_priority", "不再跟进")
      .order("next_follow_date").order("id").limit(10);
    if (!res.error || !isMissingLiveView(res.error.message)) return res;
    return supabase.from("customers")
      .select("id,name,contact,country,total_sales_rmb,repurchase_status,next_follow_date,last_follow_date,last_follow_result,remark,follow_priority")
      .lte("next_follow_date", dueCutoff).order("next_follow_date").order("id").limit(10);
  };

  const [summaryResult, customersResult, dueFollowResult, shippingRows, riskRows, otherRows, radarResult] = await Promise.all([
    supabase.rpc("business_dashboard_summary", {
      p_from: period.startDate, p_to: period.endDate, p_grain: period.grain, p_today: today,
    }),
    loadFollowCustomers(),
    loadDueCustomers(),
    shipping().limit(10),
    balanceQuery().in("shipping_status", riskStates).limit(10),
    balanceQuery().in("shipping_status", ["未发货", "备货中", "无需发货"]).limit(10),
    getBuyerIntentRadar(72, 6),
  ]);
  const missingAggregate = summaryResult.error?.code === "PGRST202" || summaryResult.error?.code === "42883";
  const error = shippingRows.error ?? riskRows.error ?? otherRows.error ?? customersResult.error ?? dueFollowResult.error ?? (missingAggregate ? null : summaryResult.error);
  if (error) return emptyResult(fallback, error.message);

  type Summary = {
    totalSalesRmb: number;
    totalOrders: number;
    totalQuantity: number;
    monthlySales: DashboardData["monthlySales"];
    countrySales: DashboardData["countrySales"];
    shipping: { count: number; sales: number; quantity: number; ready: number };
    balances: { count: number; shipped: number; sales: number; paid: number; balance: number };
    dueToday: number;
  };

  const summary = summaryResult.data as Summary | null;
  try {
    const [pendingOrders, pendingBalances, salesRows] = await Promise.all([
      summary
        ? (shippingRows.data ?? []) as Order[]
        : readAllPages<Order>((from, to) => shipping().range(from, to)),
      summary
        ? [...(riskRows.data ?? []), ...(otherRows.data ?? [])] as Order[]
        : readAllPages<Order>((from, to) => balanceQuery().range(from, to)),
      summary ? [] : readAllPages<Pick<Order, "order_date" | "country" | "quantity" | "sales_amount_effective_rmb">>((from, to) =>
        supabase.from("orders").select("order_date,country,quantity,sales_amount_effective_rmb", { count: "exact" })
          .eq("is_refund_or_cancelled", false).gte("order_date", period.startDate).lte("order_date", period.endDate)
          .order("id").range(from, to)),
    ]);
    const balanceOrders = pendingBalances.filter(order => computeOrderBalance(order).isPendingBalance).sort((a, b) =>
      Number(computeOrderBalance(b).isShippedUnpaid) - Number(computeOrderBalance(a).isShippedUnpaid) ||
      a.order_date.localeCompare(b.order_date),
    );
    const monthlyMap = buildTrendBucketMap(period.startDate, period.endDate, period.grain);
    const countries = new Map<string, DashboardData["countrySales"][number]>();
    if (summary) {
      for (const row of summary.monthlySales) monthlyMap.set(row.month, row);
      for (const row of summary.countrySales) countries.set(row.country, row);
    } else {
      for (const order of salesRows) {
        const sales = Number(order.sales_amount_effective_rmb);
        const quantity = Number(order.quantity);
        const month = trendKey(order.order_date, period.grain);
        const country = order.country || "未填写";
        monthlyMap.set(month, { month, sales: (monthlyMap.get(month)?.sales ?? 0) + sales, quantity: (monthlyMap.get(month)?.quantity ?? 0) + quantity });
        countries.set(country, { country, sales: (countries.get(country)?.sales ?? 0) + sales, quantity: (countries.get(country)?.quantity ?? 0) + quantity });
      }
    }

    const totalOrders = summary?.totalOrders ?? salesRows.length;
    const totalSalesRmb = summary?.totalSalesRmb ?? salesRows.reduce((sum, order) => sum + Number(order.sales_amount_effective_rmb), 0);
    const dueFollowCustomers = ((dueFollowResult.data ?? []) as Array<
      DashboardData["dueFollowCustomers"][number] & { follow_priority?: string }
    >)
      .filter((c) => String(c.last_follow_result ?? "").trim() !== "不再跟进" && c.follow_priority !== "不再跟进");
    const followCustomers = ((customersResult.data ?? []) as Array<
      DashboardData["followCustomers"][number] & { total_orders?: number; last_follow_result?: string | null }
    >)
      .map((c) => hydrateCustomerLiveMetrics(c, today))
      .filter((c) => ["优先跟进", "可跟进", "意向跟进"].includes(c.follow_priority));
    return emptyResult({
      period,
      totalSalesRmb,
      totalOrders,
      totalQuantity: summary?.totalQuantity ?? salesRows.reduce((sum, order) => sum + Number(order.quantity), 0),
      averageOrderAmountRmb: totalOrders > 0 ? totalSalesRmb / totalOrders : 0,
      monthlySales: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
      countrySales: [...countries.values()].sort((a, b) => b.sales - a.sales),
      followCustomers,
      dueFollowCustomers,
      buyerIntentRadar: radarResult.data,
      dueTodayCount: summary?.dueToday ?? dueFollowCustomers.filter(c => c.next_follow_date && c.next_follow_date <= today).length,
      pendingShipping: {
        count: summary?.shipping.count ?? pendingOrders.length,
        readyCount: summary?.shipping.ready ?? pendingOrders.filter(order => !computeOrderBalance(order).isPendingBalance).length,
        salesTotal: summary?.shipping.sales ?? pendingOrders.reduce((sum, order) => sum + Number(order.sales_amount_effective_rmb), 0),
        quantityTotal: summary?.shipping.quantity ?? pendingOrders.reduce((sum, order) => sum + Number(order.quantity), 0),
        orders: pendingOrders.slice(0, 10),
      },
      pendingBalance: {
        count: summary?.balances.count ?? balanceOrders.length,
        shippedUnpaidCount: summary?.balances.shipped ?? balanceOrders.filter(order => computeOrderBalance(order).isShippedUnpaid).length,
        salesTotal: summary?.balances.sales ?? roundRmb(balanceOrders.reduce((sum, order) => sum + computeOrderBalance(order).effectiveSales, 0)),
        depositTotal: summary?.balances.paid ?? roundRmb(balanceOrders.reduce((sum, order) => sum + computeOrderBalance(order).paidRmb, 0)),
        balanceTotal: summary?.balances.balance ?? roundRmb(balanceOrders.reduce((sum, order) => sum + computeOrderBalance(order).balanceRmb, 0)),
        orders: balanceOrders.slice(0, 10),
      },
    });
  } catch (error) {
    return emptyResult(fallback, error instanceof Error ? error.message : "看板数据加载失败");
  }
}

export type DataCheckData = {
  orders: Array<{ label: string; value: number; severity: "ok" | "warn" | "error" }>;
  customers: Array<{ label: string; value: number; severity: "ok" | "warn" | "error" }>;
  shipping: Array<{ label: string; value: number; severity: "ok" | "warn" | "error"; kind?: "number" | "money" }>;
  duplicateCustomers: DuplicateCustomerGroup[];
  importReview: ImportReviewData;
};

export async function getDataCheckData(): Promise<DataResult<DataCheckData>> {
  const fallback: DataCheckData = { orders: [], customers: [], shipping: [], duplicateCustomers: [], importReview: emptyImportReviewData() };
  if (!isSupabaseConfigured()) return emptyResult(fallback);

  const supabase = getSupabaseAdminClient();
  type DataCheckOrder = {
    order_no: string | null; order_date: string | null; country: string | null; product_line: string | null;
    sales_amount_rmb: number | null; sales_amount_effective_rmb: number | null; quantity: number | null;
    customer_name: string | null; contact: string | null; is_refund_or_cancelled: boolean;
    shipping_status: string | null; shipping_method: string | null; shipping_company: string | null;
    tracking_no: string | null; shipping_date: string | null;
  };
  type DataCheckCustomer = {
    id: string; name: string | null; contact: string | null; country: string | null;
    total_orders: number | null; total_sales_rmb: number | null; repurchase_status: string | null;
    repurchase_potential: string | null; follow_priority: string | null; last_order_date: string | null;
    last_follow_result?: string | null;
  };
  let orders: DataCheckOrder[];
  let customers: DataCheckCustomer[];
  try {
    [orders, customers] = await Promise.all([
      readAllPages<DataCheckOrder>((from, to) => supabase.from("orders").select("order_no,order_date,country,product_line,sales_amount_rmb,sales_amount_effective_rmb,quantity,customer_name,contact,is_refund_or_cancelled,shipping_status,shipping_method,shipping_company,tracking_no,shipping_date", { count: "exact" }).order("id").range(from, to)),
      readAllPages<DataCheckCustomer>((from, to) => supabase.from("customers_live").select("id,name,contact,country,total_orders,total_sales_rmb,repurchase_status,repurchase_potential,follow_priority,last_order_date,last_follow_result", { count: "exact" }).order("id").range(from, to))
        .catch(async (err) => {
          if (!isMissingLiveView(err instanceof Error ? err.message : String(err))) throw err;
          const raw = await readAllPages<DataCheckCustomer>((from, to) => supabase.from("customers").select("id,name,contact,country,total_orders,total_sales_rmb,repurchase_status,repurchase_potential,follow_priority,last_order_date,last_follow_result", { count: "exact" }).order("id").range(from, to));
          return raw.map((c) => ({ ...c, follow_priority: hydrateCustomerLiveMetrics({ ...c, follow_priority: c.follow_priority ?? undefined }).follow_priority ?? c.follow_priority }));
        }),
    ]);
  } catch (error) {
    return emptyResult(fallback, error instanceof Error ? error.message : "数据检查读取失败");
  }
  const validOrders = orders.filter((order) => !order.is_refund_or_cancelled);
  const pendingShippingOrders = validOrders.filter(
    (order) => PENDING_SHIPPING_STATUSES.includes((order.shipping_status ?? "未发货") as (typeof PENDING_SHIPPING_STATUSES)[number]),
  );
  const shippedOrders = validOrders.filter((order) => order.shipping_status === "已发货");
  const duplicateCustomers = findSuspectedDuplicateCustomers(
    customers.map((c) => ({
      id: String(c.id),
      name: String(c.name ?? ""),
      contact: c.contact ?? null,
      country: c.country ?? null,
      total_orders: Number(c.total_orders ?? 0),
      total_sales_rmb: Number(c.total_sales_rmb ?? 0),
      last_order_date: c.last_order_date ?? null,
    })),
  );
  const topCustomers = [...customers]
    .sort((a, b) => Number(b.total_sales_rmb ?? 0) - Number(a.total_sales_rmb ?? 0))
    .slice(0, 10)
    .map((customer) => ({
      id: customer.id,
      name: customer.name ?? "未命名客户",
      contact: customer.contact ?? "",
      country: customer.country ?? "",
      totalSalesRmb: Number(customer.total_sales_rmb ?? 0),
    }));

  return emptyResult({
    orders: [
      metric("缺少订单日期的订单数量", orders.filter((order) => !order.order_date).length, "error"),
      metric("订单编号重复数量", duplicateCount(orders.map((order) => order.order_no).filter((v): v is string => Boolean(v))), "error"),
      metric("缺少国家/渠道的订单数量", orders.filter((order) => !order.country).length, "error"),
      metric("缺少产品线的订单数量", orders.filter((order) => !order.product_line).length, "error"),
      metric("销售额为空或小于等于 0 的订单数量", orders.filter((order) => order.sales_amount_rmb === null || Number(order.sales_amount_rmb) <= 0).length, "error"),
      metric("数量为空或小于等于 0 的订单数量", orders.filter((order) => order.quantity === null || Number(order.quantity) <= 0).length, "error"),
      metric(
        "有销售额但没有客户名和联系方式的订单数量",
        orders.filter((order) => Number(order.sales_amount_rmb ?? 0) > 0 && !order.customer_name && !order.contact).length,
        "error",
      ),
    ],
    customers: [
      metric("客户总数", customers.length, "ok"),
      metric("已复购客户数", customers.filter((customer) => customer.repurchase_status === "已复购").length, "ok"),
      metric("优先跟进客户数", customers.filter((customer) => customer.follow_priority === "优先跟进").length, "warn"),
      metric("可跟进客户数", customers.filter((customer) => customer.follow_priority === "可跟进").length, "warn"),
      metric("最近下单日期为空的客户数", customers.filter((customer) => !customer.last_order_date).length, "warn"),
      metric("疑似重复建档客户组数（号码格式/同名差异）", duplicateCustomers.length, "warn"),
    ],
    duplicateCustomers,
    shipping: [
      { label: "待发货订单数量", value: pendingShippingOrders.length, kind: "number", severity: pendingShippingOrders.length > 0 ? "warn" : "ok" },
      {
        label: "待发货订单总金额",
        value: pendingShippingOrders.reduce((sum, order) => sum + Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0), 0),
        kind: "money",
        severity: pendingShippingOrders.length > 0 ? "warn" : "ok",
      },
      {
        label: "已发货但没有物流单号的订单数量",
        value: shippedOrders.filter((order) => !order.tracking_no).length,
        kind: "number",
        severity: shippedOrders.some((order) => !order.tracking_no) ? "warn" : "ok",
      },
      {
        label: "已发货但没有发货日期的订单数量",
        value: shippedOrders.filter((order) => !order.shipping_date).length,
        kind: "number",
        severity: shippedOrders.some((order) => !order.shipping_date) ? "warn" : "ok",
      },
      {
        label: "部分发货订单数量",
        value: validOrders.filter((order) => order.shipping_status === "部分发货").length,
        kind: "number",
        severity: validOrders.some((order) => order.shipping_status === "部分发货") ? "warn" : "ok",
      },
      {
        label: "备货中订单数量",
        value: validOrders.filter((order) => order.shipping_status === "备货中").length,
        kind: "number",
        severity: validOrders.some((order) => order.shipping_status === "备货中") ? "warn" : "ok",
      },
    ],
    importReview: {
      orderSummary: [
        { label: "订单总数", value: orders.length, kind: "number" },
        { label: "有效订单数", value: validOrders.length, kind: "number" },
        { label: "取消/退款订单数", value: orders.length - validOrders.length, kind: "number" },
        {
          label: "销售额合计",
          value: validOrders.reduce((sum, order) => sum + Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0), 0),
          kind: "money",
        },
        { label: "数量合计", value: validOrders.reduce((sum, order) => sum + Number(order.quantity ?? 0), 0), kind: "number" },
        { label: "国家数量", value: new Set(orders.map((order) => order.country).filter(Boolean)).size, kind: "number" },
        { label: "客户名或联系方式缺失的订单数量", value: orders.filter((order) => !order.customer_name || !order.contact).length, kind: "number" },
        { label: "国家/渠道缺失数量", value: orders.filter((order) => !order.country).length, kind: "number" },
        { label: "产品线缺失数量", value: orders.filter((order) => !order.product_line).length, kind: "number" },
      ],
      customerSummary: [
        { label: "客户总数", value: customers.length, kind: "number" },
        { label: "已复购客户数", value: customers.filter((customer) => customer.repurchase_status === "已复购").length, kind: "number" },
        { label: "高潜力客户数", value: customers.filter((customer) => customer.repurchase_potential === "高潜力").length, kind: "number" },
        { label: "优先跟进客户数", value: customers.filter((customer) => customer.follow_priority === "优先跟进").length, kind: "number" },
        { label: "可跟进客户数", value: customers.filter((customer) => customer.follow_priority === "可跟进").length, kind: "number" },
      ],
      topCustomers,
    },
  });
}

export type ImportReviewMetric = {
  label: string;
  value: number;
  kind: "number" | "money";
};

export type ImportReviewData = {
  orderSummary: ImportReviewMetric[];
  customerSummary: ImportReviewMetric[];
  topCustomers: Array<{ id?: string; name: string; contact: string; country: string; totalSalesRmb: number }>;
};

export type DataCleanupPreview = {
  testOrders: Pick<Order, "id" | "order_no" | "order_date" | "customer_name" | "contact" | "country" | "sales_amount_rmb" | "remark">[];
  affectedCustomerCount: number;
};

export async function getDataCleanupPreview(): Promise<DataResult<DataCleanupPreview>> {
  const fallback: DataCleanupPreview = { testOrders: [], affectedCustomerCount: 0 };
  if (!isSupabaseConfigured()) return emptyResult(fallback);

  const supabase = getSupabaseAdminClient();
  const ordersResult = await supabase
    .from("orders")
    .select("id,order_no,order_date,customer_name,contact,country,sales_amount_rmb,remark")
    .or("order_no.like.TEST-%,order_no.like.IMPORT-%,customer_name.ilike.%Test%,remark.ilike.%测试%")
    .order("order_date", { ascending: false })
    .limit(200);

  if (ordersResult.error) return emptyResult(fallback, ordersResult.error.message);

  const testOrders = (ordersResult.data ?? []) as DataCleanupPreview["testOrders"];
  const customerKeys = new Set(
    testOrders
      .map((order) => order.contact?.trim() || `${order.customer_name ?? ""}|${order.country ?? ""}`)
      .filter((value) => value.trim() !== "|"),
  );

  return emptyResult({ testOrders, affectedCustomerCount: customerKeys.size });
}

function nextMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber, 1));
  return date.toISOString().slice(0, 10);
}

function escapeLike(value: string) {
  return value.replace(/[%_]/g, (match) => `\\${match}`);
}

function resolveDashboardPeriod(input: DashboardPeriodInput): DashboardPeriodConfig {
  const today = hongKongToday();
  const requested = input.period ?? "default_12m";

  if (requested === "this_month") {
    return periodConfig({
      period: "this_month",
      startDate: monthStart(today),
      endDate: today,
      grain: "day",
      label: "本月",
      detail: "本月 · 按天",
    });
  }

  if (requested === "last_30d") {
    return periodConfig({
      period: "last_30d",
      startDate: addDays(today, -29),
      endDate: today,
      grain: "day",
      label: "最近30天",
      detail: "最近30天 · 按天",
    });
  }

  if (requested === "last_90d") {
    return periodConfig({
      period: "last_90d",
      startDate: addDays(today, -89),
      endDate: today,
      grain: "day",
      label: "最近90天",
      detail: "最近90天 · 按天",
    });
  }

  if (requested === "this_year") {
    return periodConfig({
      period: "this_year",
      startDate: yearStart(today),
      endDate: today,
      grain: "month",
      label: "今年",
      detail: "今年 · 按月",
    });
  }

  if (requested === "custom") {
    const startDate = normalizeDateInput(input.startDate);
    const endDate = normalizeDateInput(input.endDate);

    if (!startDate || !endDate) {
      return { ...defaultDashboardPeriod(today), error: "请选择开始日期和结束日期后再应用自定义范围。" };
    }

    if (startDate > endDate) {
      return { ...defaultDashboardPeriod(today), error: "开始日期不能晚于结束日期，请修正后再应用。" };
    }

    const grain: DashboardGrain = daysBetween(startDate, endDate) <= 90 ? "day" : "month";
    return periodConfig({
      period: "custom",
      startDate,
      endDate,
      grain,
      label: "自定义",
      detail: `${startDate} 至 ${endDate} · 按${grain === "day" ? "天" : "月"}`,
    });
  }

  return defaultDashboardPeriod(today);
}

function defaultDashboardPeriod(today: string): DashboardPeriodConfig {
  return periodConfig({
    period: "default_12m",
    startDate: addMonths(monthStart(today), -11),
    endDate: today,
    grain: "month",
    label: "默认",
    detail: "最近12个月 · 按月",
  });
}

function periodConfig(config: Omit<DashboardPeriodConfig, "salesChartTitle" | "quantityChartTitle">): DashboardPeriodConfig {
  const isDay = config.grain === "day";
  return {
    ...config,
    salesChartTitle: isDay ? "日销售趋势" : "月度销售趋势",
    quantityChartTitle: isDay ? "日销售数量趋势" : "月度销售数量趋势",
  };
}

function buildTrendBucketMap(startDate: string, endDate: string, grain: DashboardGrain) {
  const buckets = new Map<string, { month: string; sales: number; quantity: number }>();
  const cursor = grain === "month" ? monthStart(startDate) : startDate;
  const endKey = grain === "month" ? endDate.slice(0, 7) : endDate;
  let current = cursor;

  while ((grain === "month" ? current.slice(0, 7) : current) <= endKey) {
    const key = grain === "month" ? current.slice(0, 7) : current;
    buckets.set(key, { month: key, sales: 0, quantity: 0 });
    current = grain === "month" ? addMonths(current, 1) : addDays(current, 1);
  }

  return buckets;
}

function trendKey(date: string | null | undefined, grain: DashboardGrain) {
  if (!date) return "未填写";
  return grain === "month" ? date.slice(0, 7) : date;
}

function normalizeDateInput(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = dateFromYmd(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return ymd(parsed) === value ? value : undefined;
}

function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

function yearStart(date: string) {
  return `${date.slice(0, 4)}-01-01`;
}

function addDays(date: string, days: number) {
  const value = dateFromYmd(date);
  value.setUTCDate(value.getUTCDate() + days);
  return ymd(value);
}

function addMonths(date: string, months: number) {
  const value = dateFromYmd(monthStart(date));
  value.setUTCMonth(value.getUTCMonth() + months);
  return ymd(value);
}

function daysBetween(startDate: string, endDate: string) {
  return Math.floor((dateFromYmd(endDate).getTime() - dateFromYmd(startDate).getTime()) / 86_400_000) + 1;
}

function dateFromYmd(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function ymd(date: Date) {
  return date.toISOString().slice(0, 10);
}

function metric(label: string, value: number, warningSeverity: "ok" | "warn" | "error") {
  return {
    label,
    value,
    severity: value === 0 && warningSeverity !== "ok" ? "ok" : warningSeverity,
  };
}

function duplicateCount(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts.values()).filter((count) => count > 1).length;
}

function emptyImportReviewData(): ImportReviewData {
  return {
    orderSummary: [],
    customerSummary: [],
    topCustomers: [],
  };
}
