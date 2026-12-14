import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { readAnalyticsSettings } from "@/lib/catalog/factoryAnalyticsRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { FactoryAnalyticsClient } from "./FactoryAnalyticsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "产品结构与动销 — ROVON" };

export default async function CatalogAnalyticsPage() {
  const [user, products, rawSettings, taxonomy, analytics] = await Promise.all([
    requireUser(),
    readFactoryProducts().catch(() => []),
    readFactorySettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
    readAnalyticsSettings().catch(() => null),
  ]);

  return (
    <FactoryAnalyticsClient
      userId={user.id}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialAnalytics={analytics}
    />
  );
}
