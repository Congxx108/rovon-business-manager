import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import { SAMPLE_FEE_STATUSES, SAMPLE_STATUSES, SAMPLE_TYPES } from "@/lib/crm-timeline";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pickEnum<T extends readonly string[]>(raw: unknown, allowed: T, fallback: T[number]): T[number] {
  const value = typeof raw === "string" ? raw.trim() : "";
  return (allowed as readonly string[]).includes(value) ? (value as T[number]) : fallback;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; sampleId: string }> },
) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id, sampleId } = await context.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(sampleId)) {
    return NextResponse.json({ error: "标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "数据库未配置" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("customer_samples")
      .select("*")
      .eq("id", sampleId)
      .eq("customer_id", id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "样品记录不存在" }, { status: 404 });
    }

    if (existing.current_revision_no) return NextResponse.json({ error: "请刷新后从样品管理编辑当前版本" }, { status: 409 });
    const skuSummary =
      typeof body.sku_summary === "string" && body.sku_summary.trim()
        ? body.sku_summary.trim()
        : String(existing.sku_summary);
    const quantity =
      body.quantity !== undefined
        ? Math.max(1, Math.min(100000, Math.round(Number(body.quantity) || 1)))
        : Number(existing.quantity);
    const sampleFee =
      body.sample_fee_rmb !== undefined
        ? Math.max(0, Number(body.sample_fee_rmb) || 0)
        : Number(existing.sample_fee_rmb ?? 0);
    const sampleType =
      body.sample_type !== undefined
        ? pickEnum(body.sample_type, SAMPLE_TYPES, existing.sample_type)
        : existing.sample_type;
    const feeStatus =
      body.fee_status !== undefined
        ? pickEnum(body.fee_status, SAMPLE_FEE_STATUSES, existing.fee_status)
        : existing.fee_status;
    const status =
      body.status !== undefined
        ? pickEnum(body.status, SAMPLE_STATUSES, existing.status)
        : existing.status;
    const courier =
      body.courier !== undefined
        ? (typeof body.courier === "string" ? body.courier.trim().slice(0, 60) : null)
        : existing.courier;
    const trackingNo =
      body.tracking_no !== undefined
        ? (typeof body.tracking_no === "string" ? body.tracking_no.trim().slice(0, 100) : null)
        : existing.tracking_no;
    const shippedDate =
      body.shipped_date !== undefined
        ? (typeof body.shipped_date === "string" && DATE_RE.test(body.shipped_date) ? body.shipped_date : null)
        : existing.shipped_date;
    const receivedDate =
      body.received_date !== undefined
        ? (typeof body.received_date === "string" && DATE_RE.test(body.received_date) ? body.received_date : null)
        : existing.received_date;
    const linkedPiId =
      body.linked_pi_id !== undefined
        ? (typeof body.linked_pi_id === "string" && UUID_RE.test(body.linked_pi_id) ? body.linked_pi_id : null)
        : existing.linked_pi_id;
    const notes =
      body.notes !== undefined
        ? (typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : null)
        : existing.notes;
    const autoReminderDays =
      body.auto_reminder_days === 0 || body.auto_reminder_days === false
        ? 0
        : Math.max(0, Math.min(60, Math.round(Number(body.auto_reminder_days ?? 7) || 0)));

    const { data, error } = await supabase.rpc("save_customer_sample", {
      p_customer_id: id,
      p_sample_id: sampleId,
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
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");

    return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "更新样品记录失败" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; sampleId: string }> },
) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();

  const { id, sampleId } = await context.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(sampleId)) {
    return NextResponse.json({ error: "标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "数据库未配置" }, { status: 503 });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase
      .from("customer_samples")
      .delete()
      .eq("id", sampleId)
      .eq("customer_id", id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "删除样品记录失败" },
      { status: 500 },
    );
  }
}
