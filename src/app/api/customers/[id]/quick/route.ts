import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import { getCustomerById, getCustomerFollowups, getCustomerInquiries, getCustomerSamples, getOrdersForCustomer } from "@/lib/data";
import {
  FOLLOWUP_ACTION_TYPES,
  FOLLOWUP_CHANNELS,
  hongKongToday,
} from "@/lib/followups";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "客户标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "数据库未配置" }, { status: 503 });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const [custRes, followupsRes, docsRes, recentSamples, shareRes] = await Promise.all([
      getCustomerById(id),
      getCustomerFollowups(id),
      supabase
        .from("trade_documents")
        .select("id, document_no, document_type, document_date, status, current_version, data")
        .eq("customer_id", id)
        .order("document_date", { ascending: false })
        .limit(5),
      getCustomerSamples(id, 3),
      supabase
        .from("catalog_share_links")
        .select("id, token, short_code, title")
        .eq("customer_id", id)
        .is("published_preset_id", null)
        .is("revoked_at", null)
        .order("created_at", { ascending: false })
        .limit(1),
    ]);
    if (!custRes.data) {
      return NextResponse.json({ error: "客户不存在" }, { status: 404 });
    }
    const customer = custRes.data;

    const [ordersRes, recentInquiries] = await Promise.all([
      getOrdersForCustomer(customer, 5),
      getCustomerInquiries(customer.id, customer.contact, 5),
    ]);

    // Also include trade documents linked via customer's orders (not only customer_id)
    const orderIds = (ordersRes.data ?? []).map((o) => o.id).filter((oid) => UUID_RE.test(oid));
    let allDocRows = (docsRes.data ?? []) as Array<{
      id: string;
      document_no: string;
      document_type: string;
      document_date: string;
      status: string;
      current_version: number;
      data: { currency?: string } | null;
    }>;
    if (orderIds.length > 0 && allDocRows.length < 5) {
      const orderDocsRes = await supabase
        .from("trade_documents")
        .select("id, document_no, document_type, document_date, status, current_version, data")
        .in("order_id", orderIds)
        .order("document_date", { ascending: false })
        .limit(5);
      const seen = new Set(allDocRows.map((d) => d.id));
      for (const row of (orderDocsRes.data ?? []) as typeof allDocRows) {
        if (!seen.has(row.id)) {
          allDocRows.push(row);
          seen.add(row.id);
        }
      }
      allDocRows = allDocRows
        .sort((a, b) => String(b.document_date || "").localeCompare(String(a.document_date || "")))
        .slice(0, 5);
    }

    const recentDocs = allDocRows.map((doc) => ({
      id: doc.id,
      document_no: doc.document_no,
      document_type: doc.document_type,
      document_date: doc.document_date,
      status: doc.status,
      current_version: Number(doc.current_version ?? 0),
      currency: String(doc.data?.currency || ""),
    }));

    const latestShareRow = (shareRes.data ?? [])[0] as
      | { id: string; token: string; short_code: string; title: string }
      | undefined;

    return NextResponse.json(
      {
        customer,
        recentOrders: (ordersRes.data ?? []).slice(0, 5),
        recentFollowups: (followupsRes.data ?? []).slice(0, 6),
        recentDocs,
        recentInquiries,
        recentSamples,
        latestShare: latestShareRow
          ? {
              id: latestShareRow.id,
              token: latestShareRow.token,
              shortCode: latestShareRow.short_code,
              title: latestShareRow.title,
            }
          : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "加载客户速览失败" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "客户标识无效" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const summary = typeof body?.summary === "string" ? body.summary.trim() : "";
  if (!summary) {
    return NextResponse.json({ error: "请填写跟进内容摘要" }, { status: 400 });
  }

  const followDate =
    typeof body?.follow_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.follow_date)
      ? body.follow_date
      : hongKongToday();
  const channel =
    typeof body?.channel === "string" && (FOLLOWUP_CHANNELS as readonly string[]).includes(body.channel)
      ? body.channel
      : "WhatsApp";
  const actionType =
    typeof body?.action_type === "string" && (FOLLOWUP_ACTION_TYPES as readonly string[]).includes(body.action_type)
      ? body.action_type
      : "常规跟进";
  const result = typeof body?.result === "string" ? body.result.trim().slice(0, 80) : "";
  const nextDate =
    typeof body?.next_follow_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.next_follow_date)
      ? body.next_follow_date
      : null;

  try {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.rpc("save_customer_followup", {
      p_customer_id: id,
      p_date: followDate,
      p_channel: channel,
      p_action: actionType,
      p_result: result,
      p_summary: summary.slice(0, 500),
      p_next_date: nextDate,
      p_clear_reminder: Boolean(body?.clear_reminder),
    });
    if (error) {
      return NextResponse.json(
        { error: error.code === "PGRST202" ? "数据库尚未执行跟进校验迁移" : error.message },
        { status: 500 },
      );
    }

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存跟进记录失败" },
      { status: 500 },
    );
  }
}
