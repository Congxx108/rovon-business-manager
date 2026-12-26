import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { tradeApi } from "@/lib/trade-documents/http";
import { readDocument, requireUuid } from "@/lib/trade-documents/server";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return tradeApi(request, async () => {
    const { id } = await params;
    const docId = requireUuid(id);
    const doc = await readDocument(docId);
    if (doc.status !== "draft" || doc.current_version > 0) {
      throw new Error("仅未出具过的草稿单据可删除，已出具单据请使用作废");
    }

    const db = getSupabaseAdminClient();
    const { error } = await db.rpc("delete_draft_trade_document", { p_id: docId });
    if (error) {
      const missingRpc = error.code === "PGRST202" || error.code === "42883";
      if (!missingRpc) throw new Error(error.message);
      // Graceful fallback before migration
      await db.from("catalog_inquiries").update({ linked_pi_id: null }).eq("linked_pi_id", docId);
      await db.from("customer_samples").update({ linked_pi_id: null }).eq("linked_pi_id", docId);
      const del = await db.from("trade_documents").delete().eq("id", docId).eq("status", "draft").eq("current_version", 0);
      if (del.error) throw new Error(del.error.message);
    }

    revalidatePath("/trade-documents");
    if (doc.customer_id) revalidatePath(`/customers/${doc.customer_id}`);
    if (doc.order_id) revalidatePath(`/orders/${doc.order_id}/edit`);
    return NextResponse.json({ ok: true, id: docId });
  });
}
