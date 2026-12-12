import { AppShell } from "@/components/app-shell";
import { CustomersWorkspace } from "@/components/customers-workspace";
import { NewProspectForm } from "@/components/new-prospect-form";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Button } from "@/components/ui";
import { refreshCustomerStatsAction } from "@/app/customers/actions";
import { countryOptionsWithCurrent } from "@/lib/countries";
import { getCustomerCounts, getCustomerFilterOptions, getCustomers, getDueFollowCustomers, getRecentFollowedCustomers } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{
    refreshed?: string;
    error?: string;
    followPriority?: string;
    valueLevel?: string;
    country?: string;
    search?: string;
    stage?: string;
    dueOnly?: string;
    page?: string;
  }>;
}) {
  const { refreshed, error, page: pageParam, ...filters } = await searchParams;
  const pageSize = 60;
  const requestedPage = Number(pageParam);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const [result, options, recent, due, counts] = await Promise.all([
    getCustomers(filters, pageSize, (page - 1) * pageSize),
    getCustomerFilterOptions(),
    getRecentFollowedCustomers(),
    getDueFollowCustomers(),
    getCustomerCounts(),
  ]);
  const prospectCountries = countryOptionsWithCurrent(null);

  return (
    <AppShell wide>
      <PageHeader
        title="客户管理"
        description="支持成交客户与意向客户（未成单）统一管理；意向客户下首单时按联系方式自动合并转正。"
        actions={
          <>
            <NewProspectForm countries={prospectCountries} />
            <Button href="/api/customers/export" variant="secondary">导出客户 CSV</Button>
            <form action={refreshCustomerStatsAction}>
              <Button type="submit">刷新客户统计</Button>
            </form>
          </>
        }
      />
      <StatusNote configured={result.configured} error={result.error ?? options.error ?? recent.error ?? due.error ?? counts.error} />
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
        key={JSON.stringify(filters)}
        allCustomers={result.data}
        filterOptions={options.data}
        recentFollowed={recent.data}
        dueFollow={due.data}
        counts={counts.data}
        page={page}
        total={result.count}
        pageSize={pageSize}
        initialFilters={filters}
      />
    </AppShell>
  );
}
