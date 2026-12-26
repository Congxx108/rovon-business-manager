import type { Metadata } from "next";
import { FactoryAnalyticsClient } from "./FactoryAnalyticsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "产品结构与动销 — ROVON" };

export default function CatalogAnalyticsPage() {
  return <FactoryAnalyticsClient />;
}
