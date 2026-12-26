import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getOrders, getOrderStatusTabCounts, getRepeatOrderIds } from "@/lib/data";
import { hongKongToday } from "@/lib/followups";
import type { LinkedTradeDocSummary } from "@/lib/trade-documents/order-linkage";
import { readTradeDocsForOrders } from "@/lib/trade-documents/server";

export async function GET(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const params = new URL(request.url).searchParams;
  const pageSize = 50;
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const offset = (page - 1) * pageSize;

  const filters = {
    country: params.get("country") || undefined,
    productLine: params.get("productLine") || undefined,
    month: params.get("month") || undefined,
    shippingStatus: params.get("shippingStatus") || undefined,
    pendingShipping: params.get("pendingShipping") || undefined,
    pendingBalance: params.get("pendingBalance") || undefined,
    ready: params.get("ready") || undefined,
    shippedUnpaid: params.get("shippedUnpaid") || undefined,
    search: params.get("search") || undefined,
  };

  try {
    const ordersPromise = getOrders(filters, pageSize, offset);
    const [result, tabCounts, repeatOrderIds, docsMap] = await Promise.all([
      ordersPromise,
      getOrderStatusTabCounts(),
      ordersPromise.then((res) => res.repeatIds ?? getRepeatOrderIds(res.data)),
      ordersPromise.then((res) => readTradeDocsForOrders(res.data)),
    ]);

    const docsByOrder: Record<string, LinkedTradeDocSummary[]> = {};
    for (const [orderId, docs] of docsMap.entries()) {
      docsByOrder[orderId] = docs;
    }

    return Response.json(
      {
        orders: result.data,
        count: result.count,
        page,
        pageSize,
        configured: result.configured,
        error: result.error ?? null,
        repeatOrderIds: Array.from(repeatOrderIds),
        docsByOrder,
        tabCounts,
        today: hongKongToday(),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "读取订单列表失败" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
