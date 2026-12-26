import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import {
  cachedAnalyticsSettings,
  cachedFactoryOrder,
  cachedFactoryProducts,
  cachedFactorySettings,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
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
    cachedFactoryProducts(),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
    cachedFactoryOrder(),
    cachedAnalyticsSettings(),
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
