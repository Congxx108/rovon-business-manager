import { unstable_cache } from "next/cache";
import "server-only";
import { isSupabaseMode } from "@/lib/catalog/dataSource";
import { listCatalogInquiries } from "@/lib/catalog/catalogInquiryRepository";
import { listCatalogPresets } from "@/lib/catalog/catalogPresetRepository";
import { listCatalogShares, listPresetPublications } from "@/lib/catalog/catalogShareRepository";
import { readAnalyticsSettings } from "@/lib/catalog/factoryAnalyticsRepository";
import { readFactoryOrder } from "@/lib/catalog/factoryOrderRepository";
import {
  readFactoryProducts,
  readFactorySettings,
  readProductCategories,
} from "@/lib/catalog/factoryRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";

const getProductsCached = unstable_cache(
  async (line: "all" | "factory" | "clearance") => readFactoryProducts(line),
  ["catalog-factory-products"],
  { revalidate: 60, tags: ["catalog"] },
);

const getProductCategoriesCached = unstable_cache(
  async () => readProductCategories(),
  ["catalog-product-categories"],
  { revalidate: 60, tags: ["catalog"] },
);

const getFactorySettingsCached = unstable_cache(
  async () => readFactorySettings().catch(() => null),
  ["catalog-factory-settings"],
  { revalidate: 60, tags: ["catalog"] },
);

const getTaxonomySettingsCached = unstable_cache(
  async () => readTaxonomySettings().catch(() => null),
  ["catalog-taxonomy-settings"],
  { revalidate: 60, tags: ["catalog"] },
);

const getFactoryOrderCached = unstable_cache(
  async () => readFactoryOrder().catch(() => null),
  ["catalog-factory-order"],
  { revalidate: 60, tags: ["catalog"] },
);

const getAnalyticsSettingsCached = unstable_cache(
  async () => readAnalyticsSettings().catch(() => null),
  ["catalog-analytics-settings"],
  { revalidate: 60, tags: ["catalog"] },
);

const getPresetsCached = unstable_cache(
  async () => listCatalogPresets().catch(() => []),
  ["catalog-presets"],
  { revalidate: 60, tags: ["catalog"] },
);

const getSharesCached = unstable_cache(
  async () => listCatalogShares().catch(() => []),
  ["catalog-shares"],
  { revalidate: 15, tags: ["catalog"] },
);

const getPublicationsCached = unstable_cache(
  async () => listPresetPublications().catch(() => []),
  ["catalog-preset-publications"],
  { revalidate: 30, tags: ["catalog"] },
);

const getInquiriesCached = unstable_cache(
  async (limit: number) => listCatalogInquiries({ limit }).catch(() => []),
  ["catalog-inquiries"],
  { revalidate: 15, tags: ["catalog", "orders", "customers"] },
);

export async function cachedFactoryProducts(line: "all" | "factory" | "clearance" = "all") {
  if (!isSupabaseMode()) return readFactoryProducts(line);
  return getProductsCached(line).catch(() => readFactoryProducts(line));
}

export async function cachedProductCategories() {
  if (!isSupabaseMode()) return readProductCategories();
  return getProductCategoriesCached().catch(() => readProductCategories());
}

export async function cachedFactorySettings() {
  if (!isSupabaseMode()) return readFactorySettings().catch(() => null);
  return getFactorySettingsCached().catch(() => readFactorySettings().catch(() => null));
}

export async function cachedTaxonomySettings() {
  if (!isSupabaseMode()) return readTaxonomySettings().catch(() => null);
  return getTaxonomySettingsCached().catch(() => readTaxonomySettings().catch(() => null));
}

export async function cachedFactoryOrder() {
  if (!isSupabaseMode()) return readFactoryOrder().catch(() => null);
  return getFactoryOrderCached().catch(() => readFactoryOrder().catch(() => null));
}

export async function cachedAnalyticsSettings() {
  if (!isSupabaseMode()) return readAnalyticsSettings().catch(() => null);
  return getAnalyticsSettingsCached().catch(() => readAnalyticsSettings().catch(() => null));
}

export async function cachedCatalogPresets() {
  if (!isSupabaseMode()) return listCatalogPresets().catch(() => []);
  return getPresetsCached().catch(() => listCatalogPresets().catch(() => []));
}

export async function cachedCatalogShares() {
  if (!isSupabaseMode()) return listCatalogShares().catch(() => []);
  return getSharesCached().catch(() => listCatalogShares().catch(() => []));
}

export async function cachedPresetPublications() {
  if (!isSupabaseMode()) return listPresetPublications().catch(() => []);
  return getPublicationsCached().catch(() => listPresetPublications().catch(() => []));
}

export async function cachedCatalogInquiries(limit = 80) {
  if (!isSupabaseMode()) return listCatalogInquiries({ limit }).catch(() => []);
  return getInquiriesCached(limit).catch(() => listCatalogInquiries({ limit }).catch(() => []));
}
