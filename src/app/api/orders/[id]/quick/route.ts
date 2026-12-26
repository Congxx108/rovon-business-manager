import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import {
  getOrderById,
  getOrderItemsByOrderId,
  getOrderPaymentsByOrderId,
} from "@/lib/data";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { readTradeDocsForOrder } from "@/lib/trade-documents/server";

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
    const supabase = getSupabaseAdminClient();
    const [orderRes, paymentsRes, attachmentsRes] = await Promise.all([
      getOrderById(id),
      getOrderPaymentsByOrderId(id),
      supabase
        .from("order_attachments")
        .select("id", { count: "exact", head: true })
        .eq("order_id", id),
    ]);
    if (!orderRes.data) {
      return NextResponse.json({ error: "订单不存在" }, { status: 404 });
    }
    const order = orderRes.data;

    const [itemsRes, tradeDocs, shipmentsRes] = await Promise.all([
      getOrderItemsByOrderId(order),
      readTradeDocsForOrder(order),
      supabase
        .from("order_shipments")
        .select("id,batch_no,shipped_date,shipping_method,tracking_no,cartons,cbm,status,shipment_items(style_code,shipped_qty)")
        .eq("order_id", id)
        .eq("status", "confirmed")
        .order("confirmed_at", { ascending: false }),
    ]);

    return NextResponse.json(
      {
        order,
        items: itemsRes.data ?? [],
        payments: paymentsRes.data ?? [],
        tradeDocs,
        shipments: shipmentsRes.error ? [] : (shipmentsRes.data ?? []),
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
