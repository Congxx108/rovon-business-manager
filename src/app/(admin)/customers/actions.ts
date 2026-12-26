"use server";

import { revalidatePath } from "next/cache";
import { invalidateDataTags } from "@/lib/cache-tags";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { refreshCustomersFromOrders } from "@/lib/customers";
import {
  FOLLOWUP_ACTION_TYPES,
  FOLLOWUP_CHANNELS,
  buildCustomerMatchKey,
  hongKongToday,
  normalizeSecondaryContacts,
} from "@/lib/followups";
import {
  normalizeCustomerTags,
  normalizeLeadSource,
  normalizePipelineStage,
  normalizeWaChannel,
} from "@/lib/crm";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function refreshCustomerStatsAction(formData?: FormData) {
  await requireUser();
  await refreshCustomersFromOrders();

  invalidateDataTags("customers");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  revalidatePath("/settings");
  const returnTo = formData instanceof FormData && typeof formData.get("return_to") === "string"
    ? String(formData.get("return_to"))
    : "/settings";
  const safeReturn = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/settings";
  redirect(`${safeReturn}${safeReturn.includes("?") ? "&" : "?"}refreshed=1`);
}

export type MergeCustomersResult = {
  ok: boolean;
  error?: string;
  mergedOrders?: number;
  mergedDocs?: number;
  mergedFollowups?: number;
  mergedShares?: number;
  mergedInquiries?: number;
  mergedSamples?: number;
};

const UUID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function mergeCustomersAction(sourceId: string, targetId: string): Promise<MergeCustomersResult> {
  await requireUser();
  if (!UUID_PATTERN.test(sourceId) || !UUID_PATTERN.test(targetId) || sourceId === targetId) {
    return { ok: false, error: "客户标识无效，无法合并。" };
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc("merge_customers", {
    p_source_id: sourceId,
    p_target_id: targetId,
  });
  if (error) {
    const missingRpc = error.code === "PGRST202" || error.code === "42883";
    return {
      ok: false,
      error: missingRpc
        ? "数据库尚未执行客户合并迁移，请先在 Supabase 执行最新迁移 SQL。"
        : `合并失败：${error.message}`,
    };
  }
  invalidateDataTags("customers", "orders");
  revalidatePath("/customers");
  revalidatePath(`/customers/${targetId}`);
  revalidatePath("/orders");
  revalidatePath("/dashboard");
  revalidatePath("/data-check");
  revalidatePath("/settings");
  const payload = (data ?? {}) as {
    mergedOrders?: number;
    mergedDocs?: number;
    mergedFollowups?: number;
    mergedShares?: number;
    mergedInquiries?: number;
    mergedSamples?: number;
  };
  return {
    ok: true,
    mergedOrders: Number(payload.mergedOrders ?? 0),
    mergedDocs: Number(payload.mergedDocs ?? 0),
    mergedFollowups: Number(payload.mergedFollowups ?? 0),
    mergedShares: Number(payload.mergedShares ?? 0),
    mergedInquiries: Number(payload.mergedInquiries ?? 0),
    mergedSamples: Number(payload.mergedSamples ?? 0),
  };
}

function textValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isMissingFollowupsTable(message?: string | null) {
  return Boolean(message && /customer_followups/i.test(message) && /does not exist|schema cache|Could not find/i.test(message));
}

function isMissingDefaultTradeCol(message?: string | null) {
  return Boolean(message && /default_buyer_|default_currency|default_incoterm|default_payment_terms/i.test(message));
}

function isMissingCrmStep2Col(message?: string | null) {
  return Boolean(message && /pipeline_stage|lost_reason|lead_source|wa_channel|tags/i.test(message));
}

function inferProspectStageFromAction(action: string | null): string {
  switch (action) {
    case "发产品手册":
      return "已发画册";
    case "报价/PI":
      return "报价/已发PI";
    case "寄样/确认":
      return "寄样/确认细节";
    case "催定金/尾款":
      return "待付定金";
    default:
      return "新线索";
  }
}

export async function createProspectCustomer(formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const name = textValue(formData, "name");
  const contact = textValue(formData, "contact");
  const country = textValue(formData, "country");
  const remark = textValue(formData, "remark");
  const nextFollowDate = textValue(formData, "next_follow_date");
  const firstSummary = textValue(formData, "first_summary");
  const channelRaw = textValue(formData, "channel");
  const actionRaw = textValue(formData, "action_type");
  const leadSource = normalizeLeadSource(textValue(formData, "lead_source"));
  const waChannel = normalizeWaChannel(textValue(formData, "wa_channel"));
  const requestedStage = normalizePipelineStage(textValue(formData, "pipeline_stage"));
  const pipelineStage =
    requestedStage && requestedStage !== "已成交"
      ? requestedStage
      : firstSummary
        ? inferProspectStageFromAction(actionRaw)
        : "新线索";

  if (!name) {
    redirect(`/customers?error=${encodeURIComponent("新增意向客户失败：客户名不能为空")}`);
  }

  const customerKey = buildCustomerMatchKey(contact, name, country);
  if (customerKey) {
    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .eq("customer_key", customerKey)
      .maybeSingle();
    if (existing?.id) {
      redirect(`/customers/${existing.id}?exists=1`);
    }
  }

  const today = hongKongToday();
  const baseInsert = {
    customer_key: customerKey,
    name,
    contact,
    country,
    total_orders: 0,
    total_quantity: 0,
    total_sales_rmb: 0,
    last_follow_date: firstSummary ? today : null,
    last_follow_result: firstSummary ? "已联系-有兴趣" : null,
    next_follow_date: nextFollowDate,
    remark,
  };

  let { data: created, error } = await supabase
    .from("customers")
    .insert({
      ...baseInsert,
      pipeline_stage: pipelineStage,
      lead_source: leadSource,
      wa_channel: waChannel,
    })
    .select("id")
    .single();

  if (error && isMissingCrmStep2Col(error.message)) {
    ({ data: created, error } = await supabase
      .from("customers")
      .insert(baseInsert)
      .select("id")
      .single());
  }

  if (error || !created?.id) {
    redirect(`/customers?error=${encodeURIComponent(`新增意向客户失败：${error?.message ?? "未知错误"}`)}`);
  }

  if (firstSummary) {
    const channel = channelRaw && (FOLLOWUP_CHANNELS as readonly string[]).includes(channelRaw) ? channelRaw : "WhatsApp";
    const actionType = actionRaw && (FOLLOWUP_ACTION_TYPES as readonly string[]).includes(actionRaw) ? actionRaw : "发产品手册";
    const { error: followError } = await supabase.from("customer_followups").insert({
      customer_id: created.id,
      follow_date: today,
      channel,
      action_type: actionType,
      result: "已联系-有兴趣",
      summary: firstSummary,
      next_follow_date: nextFollowDate,
    });
    if (followError && !isMissingFollowupsTable(followError.message)) {
      console.error("Failed to insert initial prospect followup:", followError.message);
    }
  }

  invalidateDataTags("customers");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  redirect(`/customers/${created.id}?created=1`);
}

export async function addCustomerFollowup(customerId: string, formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const followDate = textValue(formData, "follow_date") ?? hongKongToday();
  const channelRaw = textValue(formData, "channel");
  const channel = channelRaw && (FOLLOWUP_CHANNELS as readonly string[]).includes(channelRaw) ? channelRaw : "WhatsApp";
  const actionRaw = textValue(formData, "action_type");
  const actionType = actionRaw && (FOLLOWUP_ACTION_TYPES as readonly string[]).includes(actionRaw) ? actionRaw : "常规跟进";
  const result = textValue(formData, "result") ?? "";
  const summary = textValue(formData, "summary");
  const nextFollowDate = textValue(formData, "next_follow_date");

  if (!summary) {
    redirect(`/customers/${customerId}?error=${encodeURIComponent("请填写本次跟进内容摘要")}`);
  }

  const { error: insertError } = await supabase.rpc("save_customer_followup", {
    p_customer_id: customerId,
    p_date: followDate,
    p_channel: channel,
    p_action: actionType,
    p_result: result,
    p_summary: summary,
    p_next_date: nextFollowDate,
    p_clear_reminder: formData.get("clear_reminder") === "on",
  });
  if (insertError) {
    const message = insertError.code === "PGRST202" ? "数据库尚未执行跟进校验迁移" : insertError.message;
    redirect("/customers/" + customerId + "?error=" + encodeURIComponent("保存跟进失败：" + message));
  }

  invalidateDataTags("customers");
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath(`/customers/${customerId}/edit`);
  revalidatePath("/dashboard");
  redirect(`/customers/${customerId}?followupSaved=1`);
}

export async function deleteCustomerFollowup(customerId: string, followupId: string) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.rpc("remove_customer_followup", {
    p_customer_id: customerId,
    p_followup_id: followupId,
  });
  if (error) {
    redirect("/customers/" + customerId + "?error=" + encodeURIComponent("删除跟进失败：" + error.message));
  }

  invalidateDataTags("customers");
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/dashboard");
  redirect(`/customers/${customerId}?followupSaved=1`);
}

export async function updateCustomerFollowFields(id: string, formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const name = textValue(formData, "name");
  if (!name) {
    redirect(`/customers/${id}/edit?error=${encodeURIComponent("保存失败：客户名不能为空")}`);
  }

  const contact = textValue(formData, "contact");
  const country = textValue(formData, "country");
  const lastFollowDate = textValue(formData, "last_follow_date");
  const lastFollowResult = textValue(formData, "last_follow_result");
  const nextFollowDate = textValue(formData, "next_follow_date");
  const remark = textValue(formData, "remark");
  const defaultBuyerName = textValue(formData, "default_buyer_name");
  const defaultBuyerAddress = textValue(formData, "default_buyer_address");
  const defaultCurrency = textValue(formData, "default_currency");
  const defaultIncoterm = textValue(formData, "default_incoterm");
  const defaultPaymentTerms = textValue(formData, "default_payment_terms");
  const shippingWarehouse = textValue(formData, "shipping_warehouse");
  const pipelineStage = normalizePipelineStage(textValue(formData, "pipeline_stage"));
  const lostReason = textValue(formData, "lost_reason");
  const leadSource = normalizeLeadSource(textValue(formData, "lead_source"));
  const waChannel = normalizeWaChannel(textValue(formData, "wa_channel"));

  let tags: string[] | null = null;
  const rawTags = formData.get("tags_json");
  if (typeof rawTags === "string") {
    try {
      tags = normalizeCustomerTags(rawTags.trim() ? JSON.parse(rawTags) : []);
    } catch {
      tags = normalizeCustomerTags(rawTags);
    }
  }

  let secondaryContacts = [] as ReturnType<typeof normalizeSecondaryContacts>;
  const rawContacts = formData.get("secondary_contacts_json");
  if (typeof rawContacts === "string" && rawContacts.trim()) {
    try {
      secondaryContacts = normalizeSecondaryContacts(JSON.parse(rawContacts));
    } catch {
      redirect(`/customers/${id}/edit?error=${encodeURIComponent("保存失败：副联系人数据格式异常")}`);
    }
  }

  const { error: rpcError } = await supabase.rpc("update_customer_profile", {
    p_customer_id: id,
    p_name: name,
    p_contact: contact,
    p_country: country,
    p_last_follow_date: lastFollowDate,
    p_last_follow_result: lastFollowResult,
    p_next_follow_date: nextFollowDate,
    p_remark: remark,
    p_default_buyer_name: defaultBuyerName,
    p_default_buyer_address: defaultBuyerAddress,
    p_default_currency: defaultCurrency,
    p_default_incoterm: defaultIncoterm,
    p_default_payment_terms: defaultPaymentTerms,
    p_secondary_contacts: secondaryContacts,
    p_shipping_warehouse: shippingWarehouse,
  });

  if (rpcError) {
    const missingRpc = rpcError.code === "PGRST202" || rpcError.code === "42883";
    if (!missingRpc) {
      redirect(`/customers/${id}/edit?error=${encodeURIComponent(`保存失败：${rpcError.message}`)}`);
    }

    const basePayload = {
      name,
      country,
      last_follow_date: lastFollowDate,
      last_follow_result: lastFollowResult,
      next_follow_date: nextFollowDate,
      remark,
    };

    const extendedPayload = {
      ...basePayload,
      default_buyer_name: defaultBuyerName,
      default_buyer_address: defaultBuyerAddress,
      default_currency: defaultCurrency,
      default_incoterm: defaultIncoterm,
      default_payment_terms: defaultPaymentTerms,
    };

    let { error } = await supabase
      .from("customers")
      .update(extendedPayload)
      .eq("id", id);

    if (error && isMissingDefaultTradeCol(error.message)) {
      ({ error } = await supabase.from("customers").update(basePayload).eq("id", id));
    }

    if (error) {
      redirect(`/customers/${id}/edit?error=${encodeURIComponent(`保存失败：${error.message}`)}`);
    }
  }

  // Persist Step 2 CRM metadata (pipeline stage, lost reason, lead source, WA channel, tags) atomically when available.
  const hasStep2Form =
    formData.has("pipeline_stage") ||
    formData.has("lead_source") ||
    formData.has("wa_channel") ||
    formData.has("tags_json");

  if (hasStep2Form) {
    const { error: crmError } = await supabase.rpc("update_customer_crm_fields", {
      p_customer_id: id,
      p_pipeline_stage: pipelineStage,
      p_lost_reason: lostReason,
      p_lead_source: leadSource,
      p_wa_channel: waChannel,
      p_tags: tags,
      p_update_pipeline: formData.has("pipeline_stage"),
      p_update_meta: formData.has("lead_source") || formData.has("wa_channel") || formData.has("tags_json"),
    });
    if (crmError && !["PGRST202", "42883"].includes(crmError.code ?? "")) {
      redirect(`/customers/${id}/edit?error=${encodeURIComponent(`基础资料已保存，但商机/标签保存失败：${crmError.message}`)}`);
    }
  }

  invalidateDataTags("customers");
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  revalidatePath(`/customers/${id}/edit`);
  revalidatePath("/dashboard");
  revalidatePath("/data-check");
  redirect(`/customers/${id}/edit?saved=1`);
}
