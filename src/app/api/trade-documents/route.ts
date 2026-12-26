import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { tradeApi, readBody } from "@/lib/trade-documents/http";
import {
  isDocumentType,
  normalizeTradeData,
  validDate,
} from "@/lib/trade-documents/model";
import { readDocument, requireUuid, revision } from "@/lib/trade-documents/server";
import { catalogChoiceKey, type CatalogLine } from "@/lib/catalog/sales-selection";
export async function POST(request: Request) {
  return tradeApi(request, async () => {
    const body = await readBody(request);
    if (!isDocumentType(body.document_type)) throw new Error("单据类型不正确");
    const no =
      typeof body.document_no === "string" ? body.document_no.trim() : "";
    if (no.length > 100 || /[\r\n\u0000]/.test(no))
      throw new Error("单据编号不正确");
    const id = body.id ? requireUuid(body.id) : null;
    const orderId = body.order_id ? requireUuid(body.order_id) : null;
    const sourceId = body.source_document_id ? requireUuid(body.source_document_id) : null;
    const sourceInquiryId = body.source_inquiry_id ? requireUuid(body.source_inquiry_id) : null;
    const customerId = body.customer_id ? requireUuid(body.customer_id) : null;
    const draft = normalizeTradeData(body.data);
    if (draft.document_purpose==="sample" && orderId) throw new Error("样品 PI 不能关联正式订单");
    let sampleSnapshot: CatalogLine | null = null;
    if (draft.source_sample_id && !id && body.document_type==="pi") {
      const {confirmedSample}=await import("@/lib/sample-server");
      const source=await confirmedSample(draft.source_sample_id,customerId??undefined);
      sampleSnapshot=source.sample.catalog_snapshot;
      if (draft.source_sample_revision!==source.fields.source_sample_revision) throw new Error("样品已改版，请重新生成大货 PI");
    }
    const choices = draft.items.map(item => item.catalog_snapshot ?? null);
    if (choices.some(Boolean)) {
      const retained = new Map<string, CatalogLine[]>();
      function retain(itemId: string, snapshot?: CatalogLine) {
        if (snapshot) retained.set(itemId, [...(retained.get(itemId) ?? []), snapshot]);
      }
      if (sampleSnapshot && draft.items[0]) retain(draft.items[0].id,sampleSnapshot);
      const sources = await Promise.all([...new Set([id, sourceId])].filter((key): key is string => Boolean(key)).map(readDocument));
      for (const source of sources) source.data.items.forEach(item => retain(item.id, item.catalog_snapshot));
      if (orderId && draft.items.some(item => item.catalog_snapshot && !retained.has(item.id))) {
        const { data: orderItems, error: orderError } = await getSupabaseAdminClient()
          .from("order_items").select("id,catalog_snapshot").eq("order_id", orderId);
        if (orderError) throw new Error("关联订单的商品明细读取失败");
        for (const item of orderItems ?? []) retain(item.id, item.catalog_snapshot);
      }
      const { catalogSnapshots } = await import("@/lib/catalog/sales-selection-server");
      const snapshots = await catalogSnapshots(choices, draft.items.map(item => {
        const choice = item.catalog_snapshot;
        return choice ? retained.get(item.id)?.find(value => catalogChoiceKey(value) === catalogChoiceKey(choice)) ?? null : null;
      }));
      draft.items.forEach((item, index) => {
        const saved = snapshots[index];
        if (saved) item.catalog_snapshot = saved;
      });
    }
    const args = {
        p_id: id,
        p_revision: revision(body.revision ?? 0),
        p_type: body.document_type,
        p_no: no,
        p_date: validDate(body.document_date, "单据日期"),
        p_order_id: orderId,
        p_source_id: sourceId,
        p_data: draft,
    };
    const client = getSupabaseAdminClient();
    const { data, error } = sourceInquiryId && body.document_type === "pi"
      ? await client.rpc("save_inquiry_pi", { ...args, p_customer_id: customerId, p_inquiry_id: sourceInquiryId })
      : customerId
        ? await client.rpc("save_trade_document_for_customer", { ...args, p_customer_id: customerId })
        : await client.rpc("save_trade_document", args);
    if (error)
      throw new Error(
        error.code === "23505"
          ? "该类型的单据编号已存在，请使用其他编号"
          : error.message,
      );
    return NextResponse.json({ document: data });
  });
}
