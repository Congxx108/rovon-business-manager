import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { readAnalyticsSettings } from "@/lib/catalog/factoryAnalyticsRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { readFactoryOrder } from "@/lib/catalog/factoryOrderRepository";
import { FactoryProductsClient } from "./FactoryProductsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "工厂产品库 — ROVON" };

export default async function CatalogProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ pick?: string }>;
}) {
  const [user, query, products, rawSettings, taxonomy, order, analytics] = await Promise.all([
    requireUser(),
    searchParams,
    readFactoryProducts(),
    readFactorySettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
    readFactoryOrder().catch(() => null),
    readAnalyticsSettings().catch(() => null),
  ]);

  return (
    <FactoryProductsClient
      userId={user.id}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialOrder={order}
      initialPriceBands={analytics?.priceBands ?? null}
      initialPicking={query.pick === "1"}
    />
  );
}
