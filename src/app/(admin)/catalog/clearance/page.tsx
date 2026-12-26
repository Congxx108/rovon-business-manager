import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { cachedFactoryProducts, cachedFactorySettings } from "@/lib/catalog/cached-reads";
import { ClearanceRouteClient } from "./ClearanceRouteClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "尾货专区 — ROVON" };

export default async function CatalogClearancePage() {
  const [user, products, settings] = await Promise.all([
    requireUser(),
    cachedFactoryProducts("clearance"),
    cachedFactorySettings(),
  ]);

  return <ClearanceRouteClient userId={user.id} initialProducts={products} initialSettings={settings} />;
}
