import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { tradeApi } from "@/lib/trade-documents/http";
import { readDocument, requireUuid } from "@/lib/trade-documents/server";
import type { SendChannel, SendLogEntry } from "@/lib/trade-documents/model";

const ALLOWED_CHANNELS = new Set<SendChannel>(["whatsapp", "email", "wechat", "other"]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return tradeApi(request, async () => {
    const { id } = await params;
    const docId = requireUuid(id);
    const body = (await request.json().catch(() => ({}))) as Partial<SendLogEntry>;
    const doc = await readDocument(docId);

    const channel: SendChannel = ALLOWED_CHANNELS.has(body.channel as SendChannel)
      ? (body.channel as SendChannel)
      : "whatsapp";
    const entry: SendLogEntry = {
      id: typeof body.id === "string" && body.id.trim() ? body.id.trim().slice(0, 64) : `send-${Date.now()}`,
      sent_at: typeof body.sent_at === "string" && body.sent_at.trim() ? body.sent_at.trim().slice(0, 40) : new Date().toISOString(),
      channel,
      version: Number.isSafeInteger(body.version) && Number(body.version) >= 0 ? Number(body.version) : doc.current_version,
      recipient: String(body.recipient ?? "").trim().slice(0, 120),
      note: String(body.note ?? "").trim().slice(0, 300),
    };

    const db = getSupabaseAdminClient();
    const { data, error } = await db.rpc("append_trade_document_send_log", {
      p_id: docId,
      p_entry: entry,
    });

    if (error) {
      const missingRpc = error.code === "PGRST202" || error.code === "42883";
      if (!missingRpc) throw new Error(error.message);
      // Graceful degradation if migration 20261226060000 has not been applied yet:
      // update data.send_logs directly while explicitly preserving status & current_version.
      const prevLogs = Array.isArray(doc.data?.send_logs) ? doc.data.send_logs : [];
      const nextLogs = [entry, ...prevLogs].slice(0, 50);
      const { error: updErr } = await db
        .from("trade_documents")
        .update({ data: { ...doc.data, send_logs: nextLogs }, updated_at: new Date().toISOString() })
        .eq("id", docId);
      if (updErr) throw new Error(updErr.message);
      revalidatePath("/trade-documents");
      revalidatePath(`/trade-documents/${docId}`);
      if (doc.customer_id) revalidatePath(`/customers/${doc.customer_id}`);
      return NextResponse.json({ id: docId, status: doc.status, send_logs: nextLogs });
    }

    revalidatePath("/trade-documents");
    revalidatePath(`/trade-documents/${docId}`);
    if (doc.customer_id) revalidatePath(`/customers/${doc.customer_id}`);
    return NextResponse.json(data);
  });
}
