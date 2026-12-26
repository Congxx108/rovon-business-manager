import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { cachedFactorySettings, cachedTaxonomySettings } from "@/lib/catalog/cached-reads";
import { getDataSource } from "@/lib/catalog/dataSource";
import { availableFactoryFonts } from "@/lib/catalog/factoryFonts";
import { FactorySettingsClient } from "./FactorySettingsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品牌与模板设置 — ROVON" };

export default async function CatalogSettingsPage() {
  const [user, rawSettings, taxonomy, fonts] = await Promise.all([
    requireUser(),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
    availableFactoryFonts().catch(() => []),
  ]);

  return (
    <FactorySettingsClient
      userId={user.id}
      directTemplateUpload={getDataSource() === "unified"}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialFonts={fonts}
    />
  );
}
