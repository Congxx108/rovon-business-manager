import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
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
  const [user, query, products, rawSettings, taxonomy, order] = await Promise.all([
    requireUser(),
    searchParams,
    readFactoryProducts().catch(() => []),
    readFactorySettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
    readFactoryOrder().catch(() => null),
  ]);

  return (
    <FactoryProductsClient
      userId={user.id}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialOrder={order}
      initialPicking={query.pick === "1"}
    />
  );
}
