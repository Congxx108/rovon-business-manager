import type { Metadata } from "next";
import { availableFactoryFonts } from "@/lib/catalog/factoryFonts";
import { FactorySettingsClient } from "./FactorySettingsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品牌与模板设置 — ROVON" };

export default async function CatalogSettingsPage() {
  const fonts = await availableFactoryFonts().catch(() => []);
  return <FactorySettingsClient initialFonts={fonts} />;
}
