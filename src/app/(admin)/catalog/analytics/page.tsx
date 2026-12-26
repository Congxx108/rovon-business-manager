import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import {
  cachedAnalyticsSettings,
  cachedFactoryProducts,
  cachedFactorySettings,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
import { FactoryAnalyticsClient } from "./FactoryAnalyticsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "产品结构与动销 — ROVON" };

export default async function CatalogAnalyticsPage() {
  const [user, products, rawSettings, taxonomy, analytics] = await Promise.all([
    requireUser(),
    cachedFactoryProducts("factory"),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
    cachedAnalyticsSettings(),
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
