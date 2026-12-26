import { cache } from "react";
import "server-only";
import { getSupabaseAdminClient, isSupabaseConfigured } from "./supabase/admin";
import type { Sample } from "./samples";

export const fulfillmentEnabled = cache(async () => {
  if (!isSupabaseConfigured()) return false;
  const { error } = await getSupabaseAdminClient()
    .from("staff_roles")
    .select("role", { head: true })
    .limit(1);
  return !error;
});

export async function readSamples(customer?: string, id?: string, page = 0, tab = "全部") {
  let query = getSupabaseAdminClient().from("sample_workspace").select("*", { count: "exact" });
  if (customer) query = query.eq("customer_id", customer);
  if (id) query = query.eq("id", id);
  switch (tab) {
    case "进行中":
      query = query.in("status", ["准备中", "已寄出", "客户已收", "需修改"]);
      break;
    case "待寄出":
      query = query.eq("status", "准备中").not("revisions->0->>completed_date", "is", null);
      break;
    case "寄出待反馈":
      query = query.in("status", ["已寄出", "客户已收"]).is("revisions->0->>customer_feedback", null);
      break;
    case "需修改":
      query = query.eq("status", "需修改");
      break;
    case "待收样费":
      query = query.eq("fee_status", "待收样费");
      break;
    case "可抵扣余额":
      query = query.gt("available", 0);
      break;
  }
  const result = await query
    .order("updated_at", { ascending: false })
    .order("id")
    .range(page * 25, page * 25 + (customer ? 999 : 24));
  if (result.error) {
    if (["PGRST205", "42P01"].includes(result.error.code)) return null;
    throw new Error(result.error.message);
  }
  return { rows: result.data as Sample[], total: result.count ?? 0 };
}

export async function confirmedSample(id: string, customer: string | undefined) {
  const sample = (await readSamples(customer, id))?.rows[0];
  const revision = sample?.revisions[0];
  if (
    !sample ||
    !revision ||
    revision.status !== "确认满意" ||
    sample.status !== "确认满意" ||
    sample.customer_id !== customer
  )
    throw new Error("请先确认当前样品版本与所属客户");
  return {
    sample,
    fields: {
      source_sample_id: id,
      source_sample_revision: revision.revision_no,
      customization_notes: [sample.sku_summary, revision.changes_summary, sample.notes]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 1000),
      sample_confirmation: [sample.sample_no, "V" + revision.revision_no, revision.confirmed_evidence]
        .join(" · ")
        .slice(0, 600),
    },
    notice:
      sample.sample_no +
      " · V" +
      revision.revision_no +
      "　可抵样费 ¥" +
      sample.available +
      "，请核对大货数量和价格，保存订单后登记抵扣。",
  };
}
