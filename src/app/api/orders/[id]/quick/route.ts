import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import {
  getOrderById,
  getOrderItemsByOrderId,
  getOrderPaymentsByOrderId,
} from "@/lib/data";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "订单标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "数据库未配置" }, { status: 503 });
  }

  try {
    const orderRes = await getOrderById(id);
    if (!orderRes.data) {
      return NextResponse.json({ error: "订单不存在" }, { status: 404 });
    }
    const order = orderRes.data;
    const supabase = getSupabaseAdminClient();

    const [itemsRes, paymentsRes, docsRes, attachmentsRes] = await Promise.all([
      getOrderItemsByOrderId(order),
      getOrderPaymentsByOrderId(order.id),
      supabase
        .from("trade_documents")
        .select("id, document_no, document_type, document_date, status")
        .eq("order_id", order.id)
        .order("document_date", { ascending: false })
        .limit(10),
      supabase
        .from("order_attachments")
        .select("id", { count: "exact", head: true })
        .eq("order_id", order.id),
    ]);

    return NextResponse.json(
      {
        order,
        items: itemsRes.data ?? [],
        payments: paymentsRes.data ?? [],
        tradeDocs: docsRes.data ?? [],
        attachmentCount: attachmentsRes.count ?? 0,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "加载订单速览失败" },
      { status: 500 },
    );
  }
}
