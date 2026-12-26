import type { Metadata } from "next";
import { FactoryProductsClient } from "./FactoryProductsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "工厂产品库 — ROVON" };

export default async function CatalogProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ pick?: string }>;
}) {
  const query = await searchParams;
  return <FactoryProductsClient initialPicking={query.pick === "1"} />;
}
