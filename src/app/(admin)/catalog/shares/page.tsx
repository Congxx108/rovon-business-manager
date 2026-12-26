import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import {
  cachedAnalyticsSettings,
  cachedCatalogInquiries,
  cachedCatalogPresets,
  cachedCatalogShares,
  cachedFactoryOrder,
  cachedFactoryProducts,
  cachedFactorySettings,
  cachedPresetPublications,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
import { catalogPublicOrigin } from "@/lib/catalog/public-origin";
import { isItemId } from "@/lib/catalog/sales-selection";
import { getCustomerById } from "@/lib/data";
import { CatalogSharesClient } from "./CatalogSharesClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "在线画册与分享 — ROVON" };

export default async function CatalogSharesPage({
  searchParams,
}: {
  searchParams: Promise<{ customer?: string; source?: string; line?: string }>;
}) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const customerId = typeof query.customer === "string" ? query.customer : "";

  const [customerRes, products, rawSettings, taxonomy, order, presets, shares, publications, inquiries, analytics] = await Promise.all([
    customerId && isItemId(customerId) ? getCustomerById(customerId) : Promise.resolve({ data: null }),
    cachedFactoryProducts(),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
    cachedFactoryOrder(),
    cachedCatalogPresets(),
    cachedCatalogShares(),
    cachedPresetPublications(),
    cachedCatalogInquiries(80),
    cachedAnalyticsSettings(),
  ]);

  const publicationByPreset = new Map(
    publications.map((pub: { publishedPresetId?: string }) => [pub.publishedPresetId, pub]),
  );
  const presetsWithPublication = presets.map((preset: { id: string }) => ({
    ...preset,
    publication: publicationByPreset.get(preset.id) || null,
  }));
  const customer = customerRes.data;

  return (
    <CatalogSharesClient
      userId={user.id}
      publicOrigin={catalogPublicOrigin()}
      shareCustomer={
        customer
          ? {
              id: customer.id,
              name: customer.name,
              contact: customer.contact,
              waChannel: customer.wa_channel ?? null,
              country: customer.country ?? null,
            }
          : null
      }
      initialSource={query.source === "selected" ? "selected" : "filters"}
      initialBusinessLine={query.line === "clearance" ? "clearance" : "factory"}
      initialProducts={products}
      initialRawSettings={rawSettings}
      initialTaxonomy={taxonomy}
      initialOrder={order}
      initialPresets={presetsWithPublication}
      initialShares={shares}
      initialInquiries={inquiries}
      initialPriceBands={analytics?.priceBands ?? null}
    />
  );
}
