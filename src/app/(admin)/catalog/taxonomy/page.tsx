import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import {
  cachedFactorySettings,
  cachedProductCategories,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
import { FactoryTaxonomyClient } from "./FactoryTaxonomyClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品类与材质管理 — ROVON" };

export default async function CatalogTaxonomyPage() {
  const [user, products, rawSettings, taxonomy] = await Promise.all([
    requireUser(),
    cachedProductCategories(),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
  ]);

  return (
    <FactoryTaxonomyClient
      userId={user.id}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
    />
  );
}
