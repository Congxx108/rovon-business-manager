import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { ClearanceRouteClient } from "./ClearanceRouteClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "尾货专区 — ROVON" };

export default async function CatalogClearancePage() {
  const [user, products, settings] = await Promise.all([
    requireUser(),
    readFactoryProducts().catch(() => []),
    readFactorySettings().catch(() => null),
  ]);

  return <ClearanceRouteClient userId={user.id} initialProducts={products} initialSettings={settings} />;
}
