import { unstable_cache } from "next/cache";
import { cache } from "react";
import "server-only";
import { escapeLike } from "./format";
import { getSupabaseAdminClient, isSupabaseConfigured } from "./supabase/admin";
import type { Sample } from "./samples";

export const SAMPLE_TABS = ["全部", "进行中", "待寄出", "寄出待反馈", "需修改", "待收样费", "可抵扣余额"] as const;
export type SampleTab = (typeof SAMPLE_TABS)[number];
export const SAMPLE_LOCAL_LIMIT = 500;

export const fulfillmentEnabled = cache(async () => {
  if (!isSupabaseConfigured()) return false;
  const { error } = await getSupabaseAdminClient()
    .from("staff_roles")
    .select("role", { head: true })
    .limit(1);
  return !error;
});

function createSampleQuery(tab: string) {
  let query = getSupabaseAdminClient().from("sample_workspace").select("*", { count: "exact" });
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
      query = query.eq("fee_status", "待收样费").neq("status", "已取消");
      break;
    case "可抵扣余额":
      query = query.gt("available", 0);
      break;
  }
  return query;
}

async function fetchSamplesLive(customer?: string, id?: string, page = 0, tab = "全部", search = "") {
  let query = createSampleQuery(tab);
  if (customer) query = query.eq("customer_id", customer);
  if (id) query = query.eq("id", id);
  const trimmed = search.trim();
  if (trimmed) {
    const quoted = `"%${escapeLike(trimmed).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`;
    query = query.or(
      `sample_no.ilike.${quoted},customer_name.ilike.${quoted},country.ilike.${quoted},sku_summary.ilike.${quoted},owner_email.ilike.${quoted}`,
    );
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

const getCachedSampleListPage = unstable_cache(
  async (tab: string, page: number) => fetchSamplesLive(undefined, undefined, page, tab, ""),
  ["sample-list-page"],
  { revalidate: 30, tags: ["samples", "customers", "orders"] },
);

export async function readSamples(customer?: string, id?: string, page = 0, tab = "全部", search = "") {
  if (!customer && !id && !search.trim()) {
    return getCachedSampleListPage(tab, page).catch(() => fetchSamplesLive(undefined, undefined, page, tab, ""));
  }
  return fetchSamplesLive(customer, id, page, tab, search);
}

async function fetchSampleDatasetLive() {
  const result = await getSupabaseAdminClient()
    .from("sample_workspace")
    .select("*", { count: "exact" })
    .order("updated_at", { ascending: false })
    .order("id")
    .range(0, SAMPLE_LOCAL_LIMIT - 1);
  if (result.error) {
    if (["PGRST205", "42P01"].includes(result.error.code)) return null;
    throw new Error(result.error.message);
  }
  const rows = (result.data ?? []) as Sample[];
  const total = result.count ?? rows.length;
  return {
    rows,
    total,
    truncated: total > SAMPLE_LOCAL_LIMIT,
  };
}

const getCachedSampleDataset = unstable_cache(
  async () => fetchSampleDatasetLive(),
  ["sample-client-dataset"],
  { revalidate: 30, tags: ["samples", "customers", "orders"] },
);

export async function readSampleClientDataset() {
  if (!isSupabaseConfigured()) return null;
  return getCachedSampleDataset().catch(() => fetchSampleDatasetLive());
}

type SampleCountRow = {
  status: string | null;
  fee_status: string | null;
  available: number | null;
  revisions: Array<{ completed_date?: string | null; customer_feedback?: string | null }> | null;
};

const getCachedSampleTabCounts = unstable_cache(
  async (): Promise<Record<SampleTab, number> | null> => {
    const { data, error } = await getSupabaseAdminClient()
      .from("sample_workspace")
      .select("status,fee_status,available,revisions")
      .limit(2000);
    if (error) {
      if (["PGRST205", "42P01"].includes(error.code ?? "")) return null;
      return null;
    }
    const counts: Record<SampleTab, number> = {
      全部: 0,
      进行中: 0,
      待寄出: 0,
      寄出待反馈: 0,
      需修改: 0,
      待收样费: 0,
      可抵扣余额: 0,
    };
    for (const row of (data ?? []) as SampleCountRow[]) {
      const latest = Array.isArray(row.revisions) ? row.revisions[0] : null;
      counts.全部 += 1;
      if (row.status && ["准备中", "已寄出", "客户已收", "需修改"].includes(row.status)) {
        counts.进行中 += 1;
      }
      if (row.status === "准备中" && latest?.completed_date) {
        counts.待寄出 += 1;
      }
      if ((row.status === "已寄出" || row.status === "客户已收") && !latest?.customer_feedback) {
        counts.寄出待反馈 += 1;
      }
      if (row.status === "需修改") {
        counts.需修改 += 1;
      }
      if (row.fee_status === "待收样费" && row.status !== "已取消") {
        counts.待收样费 += 1;
      }
      if (Number(row.available ?? 0) > 0) {
        counts.可抵扣余额 += 1;
      }
    }
    return counts;
  },
  ["sample-tab-counts"],
  { revalidate: 30, tags: ["samples", "customers", "orders"] },
);

export async function readSampleTabCounts(): Promise<Record<SampleTab, number> | null> {
  if (!isSupabaseConfigured()) return null;
  return getCachedSampleTabCounts().catch(() => null);
}

const getCachedFulfillmentNavBadges = unstable_cache(
  async (): Promise<{
    samplePendingCount: number | null;
    productionBlockedCount: number | null;
    newInquiryCount: number | null;
  }> => {
    const db = getSupabaseAdminClient();
    const [samplesRes, productionRes, inquiryRes] = await Promise.all([
      db.from("sample_workspace").select("id", { count: "exact", head: true }).in("status", ["准备中", "需修改"]),
      db.from("production_board").select("order_id", { count: "exact", head: true }).eq("blocked", true),
      db.from("catalog_inquiries").select("id", { count: "exact", head: true }).eq("status", "new"),
    ]);
    return {
      samplePendingCount: samplesRes.error ? null : (samplesRes.count ?? 0),
      productionBlockedCount: productionRes.error ? null : (productionRes.count ?? 0),
      newInquiryCount: inquiryRes.error ? null : (inquiryRes.count ?? 0),
    };
  },
  ["fulfillment-nav-badges"],
  { revalidate: 30, tags: ["samples", "production", "orders"] },
);

export async function getFulfillmentNavBadges(): Promise<{
  samplePendingCount: number | null;
  productionBlockedCount: number | null;
  newInquiryCount: number | null;
}> {
  if (!isSupabaseConfigured()) {
    return { samplePendingCount: null, productionBlockedCount: null, newInquiryCount: null };
  }
  return getCachedFulfillmentNavBadges().catch(() => ({
    samplePendingCount: null,
    productionBlockedCount: null,
    newInquiryCount: null,
  }));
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
