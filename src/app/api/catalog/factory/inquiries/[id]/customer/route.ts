import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { withCatalogAuth } from "@/lib/catalog/auth";
import { getCatalogInquiryById, updateCatalogInquiry } from "@/lib/catalog/catalogInquiryRepository";
import { invalidateDataTags } from "@/lib/cache-tags";
import { buildCustomerMatchKey, hongKongToday } from "@/lib/followups";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const POST = withCatalogAuth(
  async (request: Request, context: RouteContext) => {
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "当前数据源未连接经营客户库，无法关联客户" }, { status: 400 });
    }

    const { id } = await context.params;
    const inquiry = await getCatalogInquiryById(id);
    if (!inquiry) {
      return NextResponse.json({ error: "询盘记录不存在" }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const mode = body?.mode === "create" ? "create" : "link";
    const supabase = getSupabaseAdminClient();

    if (mode === "link") {
      const customerId = typeof body?.customerId === "string" ? body.customerId.trim() : "";
      if (!UUID_RE.test(customerId)) {
        return NextResponse.json({ error: "请选择有效的客户档案" }, { status: 400 });
      }
      const { data: customer, error } = await supabase
        .from("customers")
        .select("id, name, contact, country")
        .eq("id", customerId)
        .single();
      if (error || !customer) {
        return NextResponse.json({ error: "所选客户不存在" }, { status: 404 });
      }

      const updatedInquiry = await updateCatalogInquiry(inquiry.id, {
        customerId: customer.id,
        customerLabel: customer.name,
        customerContact: customer.contact ?? "",
      });

      invalidateDataTags("customers");
      revalidatePath("/customers");
      revalidatePath(`/customers/${customer.id}`);
      return { ok: true, existed: true, customer, inquiry: updatedInquiry };
    }

    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
    const contact = typeof body?.contact === "string" ? body.contact.trim().slice(0, 80) : "";
    const country = typeof body?.country === "string" ? body.country.trim().slice(0, 60) : "";
    const remark = typeof body?.remark === "string" ? body.remark.trim().slice(0, 500) : "";
    const nextFollowDate =
      typeof body?.nextFollowDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.nextFollowDate)
        ? body.nextFollowDate
        : null;

    if (!name) {
      return NextResponse.json({ error: "请填写客户名或公司名" }, { status: 400 });
    }

    const customerKey = buildCustomerMatchKey(contact || null, name, country || null);
    let customer: { id: string; name: string; contact: string | null; country: string | null } | null = null;
    let existed = false;

    if (customerKey) {
      const { data: existing } = await supabase
        .from("customers")
        .select("id, name, contact, country")
        .eq("customer_key", customerKey)
        .maybeSingle();
      if (existing?.id) {
        customer = existing;
        existed = true;
      }
    }

    const today = hongKongToday();
    const estText =
      inquiry.estPrimaryTotal !== null
        ? `${inquiry.currencyPrimary} ${Number(inquiry.estPrimaryTotal).toLocaleString("en-US")}`
        : inquiry.estCnyTotal !== null
          ? `¥${Math.round(Number(inquiry.estCnyTotal)).toLocaleString("en-US")}`
          : "待核价";
    const skuList = Array.isArray(inquiry.items)
      ? inquiry.items
          .slice(0, 6)
          .map((it: { orderCode?: string; qty?: number }) => `#${it.orderCode}×${it.qty}`)
          .join("、")
      : "";
    const summaryText = `展厅选品询盘 #${inquiry.shortCode}：${inquiry.totalStyles} 款 ${inquiry.totalPcs} 件（参考 ${estText}）${skuList ? `；选款：${skuList}` : ""}${inquiry.destination ? `；目的地：${inquiry.destination}` : ""}${remark ? `；备注：${remark}` : ""}`.slice(0, 950);

    if (!customer) {
      const baseInsert = {
        customer_key: customerKey,
        name,
        contact: contact || null,
        country: country || null,
        total_orders: 0,
        total_quantity: 0,
        total_sales_rmb: 0,
        last_follow_date: today,
        last_follow_result: "已联系-有兴趣",
        next_follow_date: nextFollowDate,
        remark: remark || null,
      };
      let { data: created, error: createError } = await supabase
        .from("customers")
        .insert({
          ...baseInsert,
          pipeline_stage: "已发画册",
          lead_source: "官网/展厅询盘",
        })
        .select("id, name, contact, country")
        .single();
      if (createError && /pipeline_stage|lead_source/i.test(createError.message)) {
        ({ data: created, error: createError } = await supabase
          .from("customers")
          .insert(baseInsert)
          .select("id, name, contact, country")
          .single());
      }

      if (createError || !created) {
        return NextResponse.json(
          { error: `创建意向客户失败：${createError?.message ?? "未知错误"}` },
          { status: 500 },
        );
      }
      customer = created;

      const { error: followError } = await supabase.from("customer_followups").insert({
        customer_id: customer.id,
        follow_date: today,
        channel: "WhatsApp",
        action_type: "发产品手册",
        result: "已联系-有兴趣",
        summary: summaryText,
        next_follow_date: nextFollowDate,
      });
      if (followError) {
        console.error("Failed to record initial inquiry followup:", followError.message);
      }
    }

    const updatedInquiry = await updateCatalogInquiry(inquiry.id, {
      customerId: customer.id,
      customerLabel: customer.name,
      customerContact: customer.contact ?? "",
    });

    invalidateDataTags("customers");
    revalidatePath("/customers");
    revalidatePath(`/customers/${customer.id}`);
    revalidatePath("/dashboard");

    return { ok: true, existed, customer, inquiry: updatedInquiry };
  },
  { defaultStatus: 500, fallbackError: "关联或建档客户失败", noStore: true },
);
