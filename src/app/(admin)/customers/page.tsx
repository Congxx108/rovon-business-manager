import { CustomersWorkspace } from "@/components/customers-workspace";
import { NewProspectForm } from "@/components/new-prospect-form";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Button } from "@/components/ui";
import { countryOptionsWithCurrent } from "@/lib/countries";
import {
  getBuyerIntentRadar,
  getCustomerOverviewStats,
  getCustomers,
  getPipelineProspects,
} from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{
    recent?: string;
    refreshed?: string;
    error?: string;
    followPriority?: string;
    valueLevel?: string;
    country?: string;
    search?: string;
    stage?: string;
    dueOnly?: string;
    sort?: string;
    pipelineStage?: string;
    leadSource?: string;
    waChannel?: string;
    tag?: string;
    riskOnly?: string;
    view?: string;
    page?: string;
  }>;
}) {
  const { recent, refreshed, error, view, page: pageParam, ...rawFilters } = await searchParams;
  // Backward compatibility for legacy ?recent=1 bookmarks -> sort by last_follow_desc
  const filters = recent === "1" && !rawFilters.sort ? { ...rawFilters, sort: "last_follow_desc" } : rawFilters;
  const viewMode = view === "board" ? "board" : "list";
  const pageSize = 60;
  const requestedPage = Number(pageParam);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;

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
  const prospectCountries = countryOptionsWithCurrent(null);

  return (
    <>
      <PageHeader
        title="客户管理"
        description="支持成交客户与意向客户统一管理、商机漏斗推进、画册看款意图雷达及客户尾款风险监控。"
        actions={
          <>
            <NewProspectForm countries={prospectCountries} />
            <Button href="/api/customers/export" variant="secondary">导出客户 CSV</Button>
            <Button href="/data-check#duplicate-customers" variant="ghost">重复客户排查</Button>
          </>
        }
      />
      <StatusNote configured={result.configured} error={result.error ?? overview.error} />
      {error ? (
        <div className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}
      {refreshed ? (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          客户统计已根据订单重新汇总。
        </div>
      ) : null}

      <CustomersWorkspace
        allCustomers={result.data}
        filterOptions={overview.data.filterOptions}
        intentRadar={radar.data}
        pipelineProspects={boardProspects.data}
        counts={overview.data.counts}
        page={page}
        total={result.count}
        pageSize={pageSize}
        initialFilters={{ ...filters, view: viewMode }}
        refreshToken={`${refreshed ?? ""}:${result.count}:${overview.data.counts.all}:${result.data[0]?.id ?? ""}`}
      />
    </>
  );
}
