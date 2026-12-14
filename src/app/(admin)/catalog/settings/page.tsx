import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getDataSource } from "@/lib/catalog/dataSource";
import { availableFactoryFonts } from "@/lib/catalog/factoryFonts";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { FactorySettingsClient } from "./FactorySettingsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品牌与模板设置 — ROVON" };

export default async function CatalogSettingsPage() {
  const [user, products, rawSettings, taxonomy, fonts] = await Promise.all([
    requireUser(),
    readFactoryProducts().catch(() => []),
    readFactorySettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
    availableFactoryFonts().catch(() => []),
  ]);

  return (
    <FactorySettingsClient
      userId={user.id}
      directTemplateUpload={getDataSource() === "unified"}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialFonts={fonts}
    />
  );
}
