import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type TradeDocument,
  type TradeSettings,
  type TradeVersion,
} from "./model";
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
    .select("id,order_no,source_pi_version")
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
