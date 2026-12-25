import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import {
  normalizeCustomerTags,
  normalizeLeadSource,
  normalizePipelineStage,
  normalizeWaChannel,
} from "@/lib/crm";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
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
    return NextResponse.json({ error: "请求体格式无效" }, { status: 400 });
  }

  const hasPipeline = "pipeline_stage" in body || "lost_reason" in body;
  const hasMeta = "lead_source" in body || "wa_channel" in body || "tags" in body;
  if (!hasPipeline && !hasMeta) {
    return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 });
  }

  let pipelineStage: string | null = null;
  if (hasPipeline && body.pipeline_stage !== undefined && body.pipeline_stage !== null && String(body.pipeline_stage).trim() !== "") {
    const parsed = normalizePipelineStage(String(body.pipeline_stage));
    if (!parsed) {
      return NextResponse.json({ error: "商机阶段无效" }, { status: 400 });
    }
    pipelineStage = parsed;
  }

  const lostReason =
    typeof body.lost_reason === "string" && body.lost_reason.trim()
      ? body.lost_reason.trim().slice(0, 80)
      : null;

  const leadSource = hasMeta && "lead_source" in body ? normalizeLeadSource(body.lead_source as string | null) : null;
  const waChannel = hasMeta && "wa_channel" in body ? normalizeWaChannel(body.wa_channel as string | null) : null;
  const tags = hasMeta && "tags" in body ? normalizeCustomerTags(body.tags) : null;

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.rpc("update_customer_crm_fields", {
      p_customer_id: id,
      p_pipeline_stage: pipelineStage,
      p_lost_reason: lostReason,
      p_lead_source: leadSource,
      p_wa_channel: waChannel,
      p_tags: tags,
      p_update_pipeline: hasPipeline,
      p_update_meta: hasMeta,
    });

    if (error) {
      const missingRpc = error.code === "PGRST202" || error.code === "42883";
      return NextResponse.json(
        { error: missingRpc ? "数据库尚未执行 CRM 第二步迁移" : error.message },
        { status: missingRpc ? 503 : 400 },
      );
    }

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath(`/customers/${id}/edit`);
    revalidatePath("/dashboard");

    return NextResponse.json({ ok: true, customer: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "更新客户商机信息失败" },
      { status: 500 },
    );
  }
}
