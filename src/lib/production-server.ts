import { unstable_cache } from "next/cache";
import "server-only";
import { getSupabaseAdminClient, isSupabaseConfigured } from "./supabase/admin";

export type ProductionView = "all" | "unscheduled" | "active" | "blocked" | "urgent" | "done";
export const PRODUCTION_LOCAL_LIMIT = 500;

export type BoardLine = {
  code: string;
  allocated: number;
  passed: number;
  repair: number;
  colors: string;
};

export type ProductionBoardRow = {
  order_id: string;
  order_no: string;
  promised_delivery_date: string | null;
  task_id: string | null;
  task_no: string | null;
  factory_type: string | null;
  factory_name: string | null;
  owner_email: string | null;
  stage: string;
  planned_finish_date: string | null;
  blocker_note: string | null;
  material_checks: Record<string, string> | null;
  current_sheet_version: number | null;
  blocked: boolean | null;
  lines: BoardLine[] | null;
  payment_status?: string | null;
  shipping_status?: string | null;
  production_stage?: string | null;
  partial_ready?: boolean | null;
};

export type ProductionBoardFilters = {
  view: ProductionView;
  soonDate: string;
  factory?: string;
  owner?: string;
  type?: string;
  stage?: string;
  page: number;
};

function createProductionQuery(view: ProductionView, soonDate: string) {
  let query = getSupabaseAdminClient().from("production_board").select("*", { count: "exact" });
  switch (view) {
    case "unscheduled":
      query = query.eq("stage", "待排产");
      break;
    case "active":
      query = query.in("stage", ["备料/产前样", "生产中", "验货/返工"]);
      break;
    case "blocked":
      query = query.eq("blocked", true);
      break;
    case "urgent":
      query = query.lte("promised_delivery_date", soonDate).neq("stage", "已完工");
      break;
    case "done":
      query = query.eq("stage", "已完工");
      break;
  }
  return query;
}

async function fetchProductionBoardLive(filters: ProductionBoardFilters) {
  let query = createProductionQuery(filters.view, filters.soonDate)
    .order("promised_delivery_date", { nullsFirst: false })
    .order("order_id")
    .order("task_no")
    .range(filters.page * 40, filters.page * 40 + 39);

  if (filters.factory?.trim()) query = query.ilike("factory_name", "%" + filters.factory.trim() + "%");
  if (filters.owner?.trim()) query = query.ilike("owner_email", "%" + filters.owner.trim() + "%");
  if (filters.type) query = query.eq("factory_type", filters.type);
  if (filters.stage) query = query.eq("stage", filters.stage);

  const { data, error, count } = await query;
  if (error) {
    return {
      rows: [] as ProductionBoardRow[],
      count: 0,
      errorCode: error.code ?? "UNKNOWN",
    };
  }
  return {
    rows: (data ?? []) as ProductionBoardRow[],
    count: count ?? 0,
    errorCode: null as string | null,
  };
}

const getCachedProductionBoardPage = unstable_cache(
  async (view: ProductionView, soonDate: string, page: number) =>
    fetchProductionBoardLive({ view, soonDate, page }),
  ["production-board-page"],
  { revalidate: 30, tags: ["production", "orders"] },
);

export async function readProductionBoard(filters: ProductionBoardFilters) {
  const hasSearch = Boolean(
    filters.factory?.trim() || filters.owner?.trim() || filters.type || filters.stage,
  );
  if (!hasSearch) {
    return getCachedProductionBoardPage(filters.view, filters.soonDate, filters.page).catch(() =>
      fetchProductionBoardLive(filters),
    );
  }
  return fetchProductionBoardLive(filters);
}

async function fetchProductionDatasetLive() {
  const { data, error, count } = await getSupabaseAdminClient()
    .from("production_board")
    .select("*", { count: "exact" })
    .order("promised_delivery_date", { nullsFirst: false })
    .order("order_id")
    .order("task_no")
    .range(0, PRODUCTION_LOCAL_LIMIT - 1);
  if (error) {
    return {
      rows: [] as ProductionBoardRow[],
      total: 0,
      truncated: false,
      errorCode: error.code ?? "UNKNOWN",
    };
  }
  const rows = (data ?? []) as ProductionBoardRow[];
  const total = count ?? rows.length;
  return {
    rows,
    total,
    truncated: total > PRODUCTION_LOCAL_LIMIT,
    errorCode: null as string | null,
  };
}

const getCachedProductionDataset = unstable_cache(
  async () => fetchProductionDatasetLive(),
  ["production-client-dataset"],
  { revalidate: 30, tags: ["production", "orders"] },
);

export async function readProductionClientDataset() {
  if (!isSupabaseConfigured()) {
    return { rows: [] as ProductionBoardRow[], total: 0, truncated: false, errorCode: "PGRST205" };
  }
  return getCachedProductionDataset().catch(() => fetchProductionDatasetLive());
}

type ProductionCountRow = {
  stage: string | null;
  blocked: boolean | null;
  promised_delivery_date: string | null;
};

const getCachedProductionTabCounts = unstable_cache(
  async (soonDate: string): Promise<Record<ProductionView, number> | null> => {
    const { data, error } = await getSupabaseAdminClient()
      .from("production_board")
      .select("stage,blocked,promised_delivery_date")
      .limit(2000);
    if (error) return null;
    const counts: Record<ProductionView, number> = {
      all: 0,
      unscheduled: 0,
      active: 0,
      blocked: 0,
      urgent: 0,
      done: 0,
    };
    for (const row of (data ?? []) as ProductionCountRow[]) {
      counts.all += 1;
      if (row.stage === "待排产") counts.unscheduled += 1;
      if (row.stage && ["备料/产前样", "生产中", "验货/返工"].includes(row.stage)) counts.active += 1;
      if (row.blocked) counts.blocked += 1;
      if (row.promised_delivery_date && row.promised_delivery_date <= soonDate && row.stage !== "已完工") {
        counts.urgent += 1;
      }
      if (row.stage === "已完工") counts.done += 1;
    }
    return counts;
  },
  ["production-tab-counts"],
  { revalidate: 30, tags: ["production", "orders"] },
);

export async function readProductionTabCounts(
  soonDate: string,
): Promise<Record<ProductionView, number> | null> {
  if (!isSupabaseConfigured()) return null;
  return getCachedProductionTabCounts(soonDate).catch(() => null);
}
