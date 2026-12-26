import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import {
  getBuyerIntentRadar,
  getCustomerOverviewStats,
  getCustomers,
  getPipelineProspects,
} from "@/lib/data";

export async function GET(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const params = new URL(request.url).searchParams;
  const recent = params.get("recent") || undefined;
  const rawSort = params.get("sort") || undefined;
  const viewMode = params.get("view") === "board" ? "board" : "list";
  const pageSize = 60;
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;

  const filters = {
    followPriority: params.get("followPriority") || undefined,
    valueLevel: params.get("valueLevel") || undefined,
    country: params.get("country") || undefined,
    search: params.get("search") || undefined,
    stage: params.get("stage") || undefined,
    dueOnly: params.get("dueOnly") || undefined,
    sort: recent === "1" && !rawSort ? "last_follow_desc" : rawSort,
    pipelineStage: params.get("pipelineStage") || undefined,
    leadSource: params.get("leadSource") || undefined,
    waChannel: params.get("waChannel") || undefined,
    tag: params.get("tag") || undefined,
    riskOnly: params.get("riskOnly") || undefined,
  };

  try {
    const [result, overview, radar, boardProspects] = await Promise.all([
      getCustomers(filters, pageSize, (page - 1) * pageSize),
      getCustomerOverviewStats(),
      getBuyerIntentRadar(72, 8),
      viewMode === "board"
        ? getPipelineProspects({
            search: filters.search,
            country: filters.country,
            leadSource: filters.leadSource,
            waChannel: filters.waChannel,
            tag: filters.tag,
          })
        : Promise.resolve({ data: [], configured: true }),
    ]);

    return Response.json(
      {
        customers: result.data,
        count: result.count,
        page,
        pageSize,
        configured: result.configured,
        error: result.error ?? overview.error ?? null,
        counts: overview.data.counts,
        filterOptions: overview.data.filterOptions,
        intentRadar: radar.data,
        pipelineProspects: boardProspects.data,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "读取客户列表失败" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
