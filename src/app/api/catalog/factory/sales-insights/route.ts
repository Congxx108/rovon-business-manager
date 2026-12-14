import { NextResponse } from "next/server";
import { requireAuthorizedUser } from "@/lib/catalog/auth";
import { readShowroomSkuDemand } from "@/lib/catalog/catalogInquiryRepository";
import { getDataSource } from "@/lib/catalog/dataSource";
import { readFactoryProducts } from "@/lib/catalog/factoryRepository";
import { buildCustomerMatchKey, hongKongToday } from "@/lib/followups";
import {
  buildFactorySalesInsights,
  buildShowroomConversionInsights,
  type SkuOrderItemInput,
  type TopSkuInsight,
} from "@/lib/sku-analytics";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { readAllPages } from "@/lib/supabase/read-pages";
import type { CatalogLine } from "@/lib/catalog/sales-selection";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAuthorizedUser(request);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 401;
    return NextResponse.json({ error: err instanceof Error ? err.message : "未授权" }, { status });
  }

  const url = new URL(request.url);
  const daysRaw = Number.parseInt(url.searchParams.get("slowDays") ?? "60", 10);
  const slowDaysThreshold = Number.isFinite(daysRaw) && daysRaw >= 7 && daysRaw <= 365 ? daysRaw : 60;

  try {
    const [products, demand] = await Promise.all([
      readFactoryProducts().catch(() => []),
      readShowroomSkuDemand().catch(() => ({ totalInquiries: 0, totalProductClicks: 0, items: [] })),
    ]);

    if (getDataSource() === "unified" && isSupabaseConfigured()) {
      const result = await getSupabaseAdminClient().rpc("factory_sales_insights_summary", {
        p_today: hongKongToday(),
        p_slow_days: slowDaysThreshold,
      });
      if (!result.error && result.data) {
        const base = result.data as { topSkus?: TopSkuInsight[] };
        const showroom = buildShowroomConversionInsights({
          products,
          topSkus: Array.isArray(base.topSkus) ? base.topSkus : [],
          demandItems: demand.items,
          totalInquiries: demand.totalInquiries,
          totalProductClicks: demand.totalProductClicks,
        });
        return NextResponse.json({ ok: true, insights: { ...result.data, ...showroom } });
      }
      if (result.error && result.error.code !== "PGRST202" && result.error.code !== "42883") {
        throw new Error(result.error.message);
      }
    }
    const orderItemsInput: SkuOrderItemInput[] = [];

    let eligibleItems = 0;
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseAdminClient();
      const [rows, counted] = await Promise.all([
        readAllPages((from, to) => supabase.from("order_items")
          .select("id, order_id, quantity, sales_amount_rmb, catalog_snapshot, orders!inner(order_date,customer_name,contact,country)", { count: "exact" })
          .eq("orders.is_refund_or_cancelled", false)
          .not("catalog_snapshot", "is", null)
          .order("id").range(from, to)),
        supabase.from("order_items").select("id,orders!inner(id)", { count: "exact", head: true })
          .eq("orders.is_refund_or_cancelled", false),
      ]);
      if (counted.error) throw new Error(counted.error.message);
      eligibleItems = counted.count ?? 0;
      for (const item of rows) {
        const order = Array.isArray(item.orders) ? item.orders[0] : item.orders;
        if (!order) continue;
        orderItemsInput.push({
          order_id: item.order_id,
          order_date: order.order_date,
          customer_key: buildCustomerMatchKey(order.contact, order.customer_name, order.country) ?? "",
          quantity: Number(item.quantity),
          sales_amount_rmb: Number(item.sales_amount_rmb),
          catalog_snapshot: (item.catalog_snapshot ?? null) as CatalogLine | null,
        });
      }
    }

    const insights = buildFactorySalesInsights({
      items: orderItemsInput,
      products,
      todayYmd: hongKongToday(),
      slowDaysThreshold,
    });
    const showroom = buildShowroomConversionInsights({
      products,
      topSkus: insights.topSkus,
      demandItems: demand.items,
      totalInquiries: demand.totalInquiries,
      totalProductClicks: demand.totalProductClicks,
    });

    return NextResponse.json({ ok: true, insights: { ...insights, ...showroom, eligibleItems } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "动销分析加载失败" },
      { status: 500 },
    );
  }
}
