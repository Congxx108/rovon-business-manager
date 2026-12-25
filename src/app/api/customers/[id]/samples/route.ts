import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import { SAMPLE_FEE_STATUSES, SAMPLE_STATUSES, SAMPLE_TYPES } from "@/lib/crm-timeline";
import { getCustomerSamples } from "@/lib/data";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pickEnum<T extends readonly string[]>(raw: unknown, allowed: T, fallback: T[number]): T[number] {
  const value = typeof raw === "string" ? raw.trim() : "";
  return (allowed as readonly string[]).includes(value) ? (value as T[number]) : fallback;
}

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

  const samples = await getCustomerSamples(id);
  return NextResponse.json({ samples }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "客户标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "数据库未配置" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }

  const skuSummary = typeof body.sku_summary === "string" ? body.sku_summary.trim() : "";
  if (!skuSummary) {
    return NextResponse.json({ error: "请填写样品款号或打样说明" }, { status: 400 });
  }

  const quantity = Math.max(1, Math.min(100000, Math.round(Number(body.quantity ?? 1) || 1)));
  const sampleFee = Math.max(0, Number(body.sample_fee_rmb ?? 0) || 0);
  const sampleType = pickEnum(body.sample_type, SAMPLE_TYPES, "现货样");
  const feeStatus = pickEnum(body.fee_status, SAMPLE_FEE_STATUSES, sampleFee > 0 ? "待收样费" : "免费样");
  const status = pickEnum(body.status, SAMPLE_STATUSES, "准备中");
  const courier = typeof body.courier === "string" ? body.courier.trim().slice(0, 60) : null;
  const trackingNo = typeof body.tracking_no === "string" ? body.tracking_no.trim().slice(0, 100) : null;
  const shippedDate = typeof body.shipped_date === "string" && DATE_RE.test(body.shipped_date) ? body.shipped_date : null;
  const receivedDate = typeof body.received_date === "string" && DATE_RE.test(body.received_date) ? body.received_date : null;
  const linkedPiId = typeof body.linked_pi_id === "string" && UUID_RE.test(body.linked_pi_id) ? body.linked_pi_id : null;
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : null;
  const autoReminderDays =
    body.auto_reminder_days === 0 || body.auto_reminder_days === false
      ? 0
      : Math.max(0, Math.min(60, Math.round(Number(body.auto_reminder_days ?? 7) || 0)));

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.rpc("save_customer_sample", {
      p_customer_id: id,
      p_sample_id: null,
      p_sample_type: sampleType,
      p_sku_summary: skuSummary.slice(0, 200),
      p_quantity: quantity,
      p_sample_fee_rmb: sampleFee,
      p_fee_status: feeStatus,
      p_status: status,
      p_courier: courier || null,
      p_tracking_no: trackingNo || null,
      p_shipped_date: shippedDate,
      p_received_date: receivedDate,
      p_linked_pi_id: linkedPiId,
      p_notes: notes || null,
      p_auto_reminder_days: autoReminderDays,
    });

    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: "数据库尚未执行 CRM Step 3 样品追踪迁移" },
          { status: 503 },
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");

    return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存样品记录失败" },
      { status: 500 },
    );
  }
}
