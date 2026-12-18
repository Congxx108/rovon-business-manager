import "server-only";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type TradeDocument,
  type TradeSettings,
  type TradeVersion,
} from "./model";
import type { LinkedTradeDocSummary } from "./order-linkage";
export const TRADE_BUCKET = "trade-document-files";
export const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function requireUuid(id: unknown) {
  if (typeof id !== "string" || !UUID.test(id))
    throw new Error("记录标识不正确");
  return id;
}
export function revision(value: unknown) {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new Error("版本号不正确");
  return Number(value);
}
export async function readSettings(): Promise<{
  data: TradeSettings;
  revision: number;
}> {
  const { data, error } = await getSupabaseAdminClient()
    .from("trade_document_settings")
    .select("data,revision")
    .eq("id", "default")
    .single();
  if (error) throw new Error(`单据设置读取失败：${error.message}`);
  return {
    data: normalizeSettings(data?.data ?? DEFAULT_SETTINGS),
    revision: data.revision,
  };
}
export async function readDocument(id: string): Promise<TradeDocument> {
  const { data, error } = await getSupabaseAdminClient()
    .from("trade_documents")
    .select("*")
    .eq("id", requireUuid(id))
    .single();
  if (error || !data) throw new Error("单据不存在或读取失败");
  return data as TradeDocument;
}
export async function readConvertedPiOrder(id: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from("orders")
    .select("id,order_no,source_pi_version,is_refund_or_cancelled")
    .eq("source_pi_id", requireUuid(id))
    .maybeSingle();
  if (error && error.code !== "42703" && error.code !== "PGRST204") {
    throw new Error(`PI 转单关系读取失败：${error.message}`);
  }
  return data;
}
export async function readVersions(id: string, version?: number) {
  let query = getSupabaseAdminClient()
    .from("trade_document_versions")
    .select("id,version,document_id,document_no,created_at,document_type,pdf_path")
    .eq("document_id", requireUuid(id))
    .order("version", { ascending: false });
  if (version !== undefined) query = query.eq("version", version).limit(1);
  const { data, error } = await query;
  if (error) throw new Error(`单据历史读取失败：${error.message}`);
  return data as Pick<TradeVersion, "id" | "version" | "document_id" | "document_no" | "created_at" | "document_type" | "pdf_path">[];
}

export async function readTradeDocsForOrders(
  orders: Array<{ id: string; source_pi_id?: string | null }>,
): Promise<Map<string, LinkedTradeDocSummary[]>> {
  const map = new Map<string, LinkedTradeDocSummary[]>();
  if (!orders.length || !isSupabaseConfigured()) return map;

  const orderIds = Array.from(new Set(orders.map((o) => o.id).filter((id) => UUID.test(id))));
  const sourcePiIds = Array.from(
    new Set(
      orders
        .map((o) => o.source_pi_id)
        .filter((id): id is string => typeof id === "string" && UUID.test(id)),
    ),
  );
  if (!orderIds.length && !sourcePiIds.length) return map;

  const filters: string[] = [];
  if (orderIds.length) filters.push(`order_id.in.(${orderIds.join(",")})`);
  if (sourcePiIds.length) filters.push(`id.in.(${sourcePiIds.join(",")})`);

  const { data, error } = await getSupabaseAdminClient()
    .from("trade_documents")
    .select("id,document_type,document_no,document_date,status,current_version,order_id")
    .or(filters.join(","))
    .order("document_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error || !data) return map;

  const docs = data as LinkedTradeDocSummary[];
  const sourcePiOwner = new Map<string, string[]>();
  for (const order of orders) {
    if (order.source_pi_id) {
      const existing = sourcePiOwner.get(order.source_pi_id) ?? [];
      existing.push(order.id);
      sourcePiOwner.set(order.source_pi_id, existing);
    }
  }

  const pushUnique = (orderId: string, doc: LinkedTradeDocSummary) => {
    const list = map.get(orderId) ?? [];
    if (!list.some((item) => item.id === doc.id)) {
      list.push(doc);
      map.set(orderId, list);
    }
  };

  for (const doc of docs) {
    if (doc.order_id && orderIds.includes(doc.order_id)) {
      pushUnique(doc.order_id, doc);
    }
    const owners = sourcePiOwner.get(doc.id);
    if (owners) {
      for (const ownerId of owners) {
        pushUnique(ownerId, doc);
      }
    }
  }

  return map;
}

export async function readTradeDocsForOrder(order: {
  id: string;
  source_pi_id?: string | null;
}): Promise<LinkedTradeDocSummary[]> {
  const map = await readTradeDocsForOrders([order]);
  return map.get(order.id) ?? [];
}

export type LinkedOrderSummary = {
  id: string;
  order_no: string;
  customer_name: string;
  is_refund_or_cancelled: boolean;
};

export async function readLinkedOrdersForDocs(
  docs: Array<{ id: string; order_id: string | null }>,
): Promise<Map<string, LinkedOrderSummary>> {
  const map = new Map<string, LinkedOrderSummary>();
  if (!docs.length || !isSupabaseConfigured()) return map;

  const docIds = Array.from(new Set(docs.map((d) => d.id).filter((id) => UUID.test(id))));
  const directOrderIds = Array.from(
    new Set(docs.map((d) => d.order_id).filter((id): id is string => typeof id === "string" && UUID.test(id))),
  );

  const client = getSupabaseAdminClient();
  const [directRes, convertedRes] = await Promise.all([
    directOrderIds.length
      ? client
          .from("orders")
          .select("id,order_no,customer_name,is_refund_or_cancelled")
          .in("id", directOrderIds)
      : Promise.resolve({ data: null, error: null }),
    docIds.length
      ? client
          .from("orders")
          .select("id,order_no,customer_name,is_refund_or_cancelled,source_pi_id")
          .in("source_pi_id", docIds)
      : Promise.resolve({ data: null, error: null }),
  ]);

  const byOrderId = new Map<string, LinkedOrderSummary>();
  for (const row of (directRes.data ?? []) as LinkedOrderSummary[]) {
    byOrderId.set(row.id, row);
  }

  const bySourcePiId = new Map<string, LinkedOrderSummary>();
  for (const row of (convertedRes.data ?? []) as Array<LinkedOrderSummary & { source_pi_id?: string | null }>) {
    if (row.source_pi_id) {
      bySourcePiId.set(row.source_pi_id, {
        id: row.id,
        order_no: row.order_no,
        customer_name: row.customer_name,
        is_refund_or_cancelled: row.is_refund_or_cancelled,
      });
    }
  }

  for (const doc of docs) {
    const direct = doc.order_id ? byOrderId.get(doc.order_id) : undefined;
    const converted = bySourcePiId.get(doc.id);
    const resolved = direct ?? converted;
    if (resolved) {
      map.set(doc.id, resolved);
    }
  }

  return map;
}
