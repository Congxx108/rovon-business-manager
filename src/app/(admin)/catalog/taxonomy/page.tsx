import type { Metadata } from "next";
import { FactoryTaxonomyClient } from "./FactoryTaxonomyClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品类与材质管理 — ROVON" };

export default function CatalogTaxonomyPage() {
  return <FactoryTaxonomyClient />;
}
