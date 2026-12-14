import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { FactoryTaxonomyClient } from "./FactoryTaxonomyClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品类与材质管理 — ROVON" };

export default async function CatalogTaxonomyPage() {
  const [user, products, rawSettings, taxonomy] = await Promise.all([
    requireUser(),
    readFactoryProducts().catch(() => []),
    readFactorySettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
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
