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

export type ShowroomSkuDemandInput = {
  productId: string;
  inquiryCount: number;
  inquiryPcs: number;
  productClicks: number;
  lastInquiryAt?: string;
};

export type ShowroomConversionSignal =
  | "high_inquiry_zero_order"
  | "low_conversion"
  | "high_clicks_no_inquiry"
  | "converting";

export type HighInquiryLowConversionInsight = {
  productId: string;
  sku: string;
  title: string;
  category: string;
  material: string;
  minPriceCny: number | null;
  productClicks: number;
  inquiryCount: number;
  inquiryPcs: number;
  orderCount: number;
  soldQty: number;
  conversionPct: number | null;
  signal: ShowroomConversionSignal;
  signalLabel: string;
  lastInquiryDate: string;
};

export type ShowroomConversionSummary = {
  totalInquiries: number;
  totalProductClicks: number;
  zeroOrderInquiredCount: number;
};

export type FactorySalesInsightsResult = {
  linkedOrderItemCount: number;
  linkedOrderCount: number;
  linkedSalesRmb: number;
  avgRealizationPct: number | null;
  topSkus: TopSkuInsight[];
  slowMovingSkus: SlowMovingSkuInsight[];
  slowDaysThreshold: number;
  showroomSummary?: ShowroomConversionSummary;
  highInquiryLowConversionSkus?: HighInquiryLowConversionInsight[];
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

type ProductSales = Pick<TopSkuInsight, "productId" | "orderCount" | "totalQty"> & Partial<Pick<TopSkuInsight, "catalogSku" | "orderCode">>;

export function salesByProduct(items: SkuOrderItemInput[]): ProductSales[] {
  const grouped = new Map<string, { productId: string; catalogSku: string; ids: Set<string>; totalQty: number }>();
  for (const item of items) {
    const line = item.catalog_snapshot;
    if (!line || !(item.quantity > 0 || item.sales_amount_rmb > 0)) continue;
    const key = line.productId || line.catalogSku;
    const group = grouped.get(key) ?? { productId: line.productId, catalogSku: line.catalogSku, ids: new Set<string>(), totalQty: 0 };
    group.ids.add(item.order_id);
    group.totalQty += Number(item.quantity);
    grouped.set(key, group);
  }
  return Array.from(grouped.values(), ({ ids, ...row }) => ({ ...row, orderCount: ids.size }));
}

export function buildShowroomConversionInsights(params: {
  products: FactoryProductSummaryInput[];
  sales: ProductSales[];
  demandItems: ShowroomSkuDemandInput[];
  totalInquiries: number;
  totalProductClicks: number;
}): {
  showroomSummary: ShowroomConversionSummary;
  highInquiryLowConversionSkus: HighInquiryLowConversionInsight[];
} {
  const { products, sales, demandItems, totalInquiries, totalProductClicks } = params;
  const salesByProductId = new Map<string, { orderCount: number; soldQty: number }>();
  const salesBySku = new Map<string, { orderCount: number; soldQty: number }>();

  for (const row of sales) {
    if (row.productId) {
      const prev = salesByProductId.get(row.productId) ?? { orderCount: 0, soldQty: 0 };
      prev.orderCount += Number(row.orderCount || 0);
      prev.soldQty += Number(row.totalQty || 0);
      salesByProductId.set(row.productId, prev);
    }
    const skuKey = String(row.catalogSku || row.orderCode || "").trim().toUpperCase();
    if (!row.productId && skuKey) {
      const prev = salesBySku.get(skuKey) ?? { orderCount: 0, soldQty: 0 };
      prev.orderCount += Number(row.orderCount || 0);
      prev.soldQty += Number(row.totalQty || 0);
      salesBySku.set(skuKey, prev);
    }
  }

  const productById = new Map((products || []).map((p) => [p.id, p]));
  const rows: HighInquiryLowConversionInsight[] = [];
  let zeroOrderInquiredCount = 0;

  for (const d of demandItems || []) {
    const product = productById.get(d.productId);
    if (!product || product.deletionPending) continue;
    if (typeof product.listed === "boolean" && !product.listed) continue;
    if (product.status && product.status !== "listed") continue;

    const inquiryCount = Number(d.inquiryCount || 0);
    const inquiryPcs = Number(d.inquiryPcs || 0);
    const productClicks = Number(d.productClicks || 0);
    if (inquiryCount <= 0 && productClicks < 2) continue;

    const skuUpper = String(product.sku ?? "").trim().toUpperCase();
    const sold =
      salesByProductId.get(product.id) ??
      (skuUpper ? salesBySku.get(skuUpper) : undefined) ?? { orderCount: 0, soldQty: 0 };

    const conversionPct =
      inquiryCount > 0 ? round((sold.orderCount / inquiryCount) * 100, 1) : null;

    let signal: ShowroomConversionSignal;
    let signalLabel: string;
    if (inquiryCount > 0 && sold.orderCount === 0) {
      zeroOrderInquiredCount += 1;
      signal = "high_inquiry_zero_order";
      signalLabel = "有询盘、无关联成交 · 核查报价/MOQ";
    } else if (inquiryCount >= 2 && sold.orderCount / inquiryCount < 0.35) {
      signal = "low_conversion";
      signalLabel = "询盘转化偏低 · 关注谈单阻力";
    } else if (inquiryCount === 0 && productClicks >= 2 && sold.orderCount === 0) {
      signal = "high_clicks_no_inquiry";
      signalLabel = "高浏览未询盘 · 优化主图/定价";
    } else {
      signal = "converting";
      signalLabel = "有询盘且有成交";
    }

    rows.push({
      productId: product.id,
      sku: String(product.sku ?? "").trim() || "未编号",
      title: String(product.title ?? "").trim() || "-",
      category: String(product.category ?? ""),
      material: String(product.material ?? ""),
      minPriceCny: minVariantPrice(product.variants),
      productClicks,
      inquiryCount,
      inquiryPcs,
      orderCount: sold.orderCount,
      soldQty: sold.soldQty,
      conversionPct,
      signal,
      signalLabel,
      lastInquiryDate: String(d.lastInquiryAt || "").slice(0, 10),
    });
  }

  const priority = (s: ShowroomConversionSignal) =>
    s === "high_inquiry_zero_order"
      ? 0
      : s === "low_conversion"
        ? 1
        : s === "high_clicks_no_inquiry"
          ? 2
          : 3;

  rows.sort(
    (a, b) =>
      priority(a.signal) - priority(b.signal) ||
      b.inquiryCount - a.inquiryCount ||
      b.inquiryPcs - a.inquiryPcs ||
      b.productClicks - a.productClicks,
  );

  return {
    showroomSummary: {
      totalInquiries,
      totalProductClicks,
      zeroOrderInquiredCount,
    },
    highInquiryLowConversionSkus: rows.slice(0, 40),
  };
}
