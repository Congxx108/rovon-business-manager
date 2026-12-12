import type { CatalogLine } from "./catalog/sales-selection";

export type SkuOrderItemInput = {
  order_id: string;
  order_date: string;
  customer_key: string;
  quantity: number;
  sales_amount_rmb: number;
  catalog_snapshot: CatalogLine | null;
};

export type FactoryProductSummaryInput = {
  id: string;
  sku?: string | null;
  title?: string | null;
  category?: string | null;
  material?: string | null;
  listed?: boolean | null;
  deletionPending?: boolean | null;
  status?: string | null;
  mainImage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  variants?: Array<{ priceCny?: number | string | null; sizeLabel?: string | null }> | null;
};

export type TopSkuInsight = {
  key: string;
  productId: string;
  orderCode: string;
  catalogSku: string;
  title: string;
  category: string;
  specification: string;
  totalQty: number;
  totalSalesRmb: number;
  orderCount: number;
  buyerCount: number;
  repeatBuyerCount: number;
  avgDealPriceRmb: number;
  referenceCny: number | null;
  discountPct: number | null;
  lastOrderDate: string;
};

export type SlowMovingSkuInsight = {
  productId: string;
  sku: string;
  title: string;
  category: string;
  material: string;
  mainImage: string | null;
  minPriceCny: number | null;
  listedDays: number;
  createdDate: string;
};

export type FactorySalesInsightsResult = {
  linkedOrderItemCount: number;
  linkedOrderCount: number;
  linkedSalesRmb: number;
  avgRealizationPct: number | null;
  topSkus: TopSkuInsight[];
  slowMovingSkus: SlowMovingSkuInsight[];
  slowDaysThreshold: number;
};

function round(value: number, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function minVariantPrice(variants?: Array<{ priceCny?: number | string | null }> | null): number | null {
  if (!Array.isArray(variants)) return null;
  const valid = variants
    .map((v) => Number(v.priceCny))
    .filter((n) => Number.isFinite(n) && n > 0);
  return valid.length ? Math.min(...valid) : null;
}

export function buildFactorySalesInsights(params: {
  items: SkuOrderItemInput[];
  products: FactoryProductSummaryInput[];
  todayYmd: string;
  slowDaysThreshold?: number;
}): FactorySalesInsightsResult {
  const { items, products, todayYmd, slowDaysThreshold = 60 } = params;
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);

  type Bucket = {
    key: string;
    productId: string;
    orderCode: string;
    catalogSku: string;
    title: string;
    category: string;
    specification: string;
    totalQty: number;
    totalSalesRmb: number;
    orderIds: Set<string>;
    buyerOrderCounts: Map<string, Set<string>>;
    referenceCny: number | null;
    lastOrderDate: string;
  };

  const buckets = new Map<string, Bucket>();
  const soldProductIds = new Set<string>();
  const soldSkuCodes = new Set<string>();
  const linkedOrders = new Set<string>();
  let linkedSalesRmb = 0;

  let weightedRefTotal = 0;
  let weightedDealTotal = 0;

  for (const row of items) {
    const snap = row.catalog_snapshot;
    if (!snap) continue;
    const qty = Number(row.quantity || 0);
    const sales = Number(row.sales_amount_rmb || 0);
    if (qty <= 0 && sales <= 0) continue;

    linkedOrders.add(row.order_id);
    linkedSalesRmb += sales;

    if (snap.productId) soldProductIds.add(snap.productId);
    if (snap.catalogSku) soldSkuCodes.add(snap.catalogSku.trim().toUpperCase());
    if (snap.orderCode) soldSkuCodes.add(snap.orderCode.trim().toUpperCase());

    const key = snap.orderCode || snap.catalogSku || snap.productId;
    const existing = buckets.get(key) ?? {
      key,
      productId: snap.productId || "",
      orderCode: snap.orderCode || snap.catalogSku || key,
      catalogSku: snap.catalogSku || snap.orderCode || key,
      title: snap.title || "",
      category: snap.category || "",
      specification: snap.specification || "",
      totalQty: 0,
      totalSalesRmb: 0,
      orderIds: new Set<string>(),
      buyerOrderCounts: new Map<string, Set<string>>(),
      referenceCny: snap.referenceCny ?? null,
      lastOrderDate: row.order_date,
    };

    existing.totalQty += qty;
    existing.totalSalesRmb += sales;
    existing.orderIds.add(row.order_id);
    if (row.customer_key) {
      const ordersForBuyer = existing.buyerOrderCounts.get(row.customer_key) ?? new Set<string>();
      ordersForBuyer.add(row.order_id);
      existing.buyerOrderCounts.set(row.customer_key, ordersForBuyer);
    }
    if (row.order_date > existing.lastOrderDate) existing.lastOrderDate = row.order_date;
    if (existing.referenceCny === null && snap.referenceCny !== null && snap.referenceCny > 0) {
      existing.referenceCny = snap.referenceCny;
    }

    if (snap.referenceCny !== null && snap.referenceCny > 0 && qty > 0 && sales > 0) {
      weightedRefTotal += snap.referenceCny * qty;
      weightedDealTotal += sales;
    }

    buckets.set(key, existing);
  }

  const topSkus: TopSkuInsight[] = Array.from(buckets.values())
    .map((b) => {
      const avgDealPriceRmb = b.totalQty > 0 ? round(b.totalSalesRmb / b.totalQty, 2) : 0;
      const discountPct =
        b.referenceCny && b.referenceCny > 0 && avgDealPriceRmb > 0
          ? round(((avgDealPriceRmb - b.referenceCny) / b.referenceCny) * 100, 1)
          : null;
      let repeatBuyerCount = 0;
      for (const orderSet of b.buyerOrderCounts.values()) {
        if (orderSet.size >= 2) repeatBuyerCount++;
      }
      return {
        key: b.key,
        productId: b.productId,
        orderCode: b.orderCode,
        catalogSku: b.catalogSku,
        title: b.title,
        category: b.category,
        specification: b.specification,
        totalQty: b.totalQty,
        totalSalesRmb: round(b.totalSalesRmb, 2),
        orderCount: b.orderIds.size,
        buyerCount: b.buyerOrderCounts.size,
        repeatBuyerCount,
        avgDealPriceRmb,
        referenceCny: b.referenceCny,
        discountPct,
        lastOrderDate: b.lastOrderDate,
      };
    })
    .sort((a, b) => b.totalSalesRmb - a.totalSalesRmb || b.totalQty - a.totalQty)
    .slice(0, 30);

  const slowMovingSkus: SlowMovingSkuInsight[] = [];
  for (const p of products) {
    if (p.deletionPending) continue;
    if (typeof p.listed === "boolean" && !p.listed) continue;
    if (p.status && p.status !== "listed") continue;
    const skuUpper = String(p.sku ?? "").trim().toUpperCase();
    if (soldProductIds.has(p.id) || (skuUpper && soldSkuCodes.has(skuUpper))) continue;
    const dateStr = String(p.createdAt || p.updatedAt || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const createdMs = Date.parse(`${dateStr}T00:00:00Z`);
    if (!Number.isFinite(createdMs) || !Number.isFinite(todayMs)) continue;
    const listedDays = Math.floor((todayMs - createdMs) / 86_400_000);
    if (listedDays < slowDaysThreshold) continue;
    slowMovingSkus.push({
      productId: p.id,
      sku: String(p.sku ?? "").trim() || "未编号",
      title: String(p.title ?? "").trim() || "-",
      category: String(p.category ?? ""),
      material: String(p.material ?? ""),
      mainImage: p.mainImage ?? null,
      minPriceCny: minVariantPrice(p.variants),
      listedDays,
      createdDate: dateStr,
    });
  }

  slowMovingSkus.sort((a, b) => b.listedDays - a.listedDays);

  const avgRealizationPct =
    weightedRefTotal > 0 ? round((weightedDealTotal / weightedRefTotal) * 100, 1) : null;

  return {
    linkedOrderItemCount: items.filter((r) => Boolean(r.catalog_snapshot)).length,
    linkedOrderCount: linkedOrders.size,
    linkedSalesRmb: round(linkedSalesRmb, 2),
    avgRealizationPct,
    topSkus,
    slowMovingSkus: slowMovingSkus.slice(0, 40),
    slowDaysThreshold,
  };
}
