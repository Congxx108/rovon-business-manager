import { redirect } from "next/navigation";
import { OrderActionNotice } from "@/components/order-action-notice";
import { OrdersWorkspace } from "@/components/orders-workspace";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Button } from "@/components/ui";
import { getOrderFilterOptions, getOrderStatusTabCounts, getOrders, getRepeatOrderIds } from "@/lib/data";
import { hongKongToday } from "@/lib/followups";
import { orderListHref, orderResultHref, orderView } from "@/lib/order-navigation";
import type { LinkedTradeDocSummary } from "@/lib/trade-documents/order-linkage";
import { readTradeDocsForOrders } from "@/lib/trade-documents/server";

export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    country?: string;
    productLine?: string;
    month?: string;
    shippingStatus?: string;
    pendingShipping?: string;
    pendingBalance?: string;
    ready?: string;
    shippedUnpaid?: string;
    search?: string;
    page?: string;
    savedOrderNo?: string;
    completed?: string;
  }>;
}) {
  const { page, savedOrderNo, completed, ...filters } = await searchParams;
  const today = hongKongToday();
  const pageSize = 50;
  const requestedPage = Number(page);
  const currentPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const offset = (currentPage - 1) * pageSize;
  const activeView = orderView(filters);
  const paginationHref = (target: number) => orderListHref(activeView, filters, target);

  const orders = getOrders(filters, pageSize, offset);
  const [result, filterOptions, tabCounts, repeatOrderIds, docsMap] = await Promise.all([
    orders,
    getOrderFilterOptions(),
    getOrderStatusTabCounts(),
    orders.then((res) => res.repeatIds ?? getRepeatOrderIds(res.data)),
    orders.then((res) => readTradeDocsForOrders(res.data)),
  ]);

  const lastPage = Math.max(1, Math.ceil(result.count / pageSize));
  if (result.configured && !result.error && currentPage > lastPage) {
    redirect(orderResultHref(paginationHref(lastPage), completed));
  }

  const docsByOrder: Record<string, LinkedTradeDocSummary[]> = {};
  for (const [orderId, docs] of docsMap.entries()) {
    docsByOrder[orderId] = docs;
  }

  const refreshToken = `${savedOrderNo ?? ""}:${completed ?? ""}:${result.count}:${result.data[0]?.updated_at ?? ""}`;

  return (
    <>
      <PageHeader
        title="订单管理"
        actionHref="/orders/new"
        actionLabel="新增订单"
        secondaryActionHref="/orders/import"
        secondaryActionLabel="导入订单"
        actions={
          <>
            <Button href="/orders/costs" variant="secondary">
              盈利复盘
            </Button>
            <Button href="/api/orders/export" variant="secondary">
              导出订单 CSV
            </Button>
          </>
        }
      />
      <StatusNote configured={result.configured} error={result.error ?? filterOptions.error} />
      <OrderActionNotice />
      {savedOrderNo ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          订单 {savedOrderNo} 保存成功，已刷新客户统计。
        </div>
      ) : null}

      <OrdersWorkspace
        initialData={{
          orders: result.data,
          count: result.count,
          page: currentPage,
          pageSize,
          configured: result.configured,
          error: result.error ?? null,
          repeatOrderIds: Array.from(repeatOrderIds),
          docsByOrder,
          tabCounts,
          today,
        }}
        initialQuery={{
          view: activeView,
          country: filters.country ?? "",
          productLine: filters.productLine ?? "",
          month: filters.month ?? "",
          shippingStatus: filters.shippingStatus ?? "",
          search: filters.search ?? "",
          page: currentPage,
        }}
        filterOptions={filterOptions.data}
        refreshToken={refreshToken}
      />
    </>
  );
}
