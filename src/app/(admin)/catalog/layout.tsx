import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import {
  cachedAnalyticsSettings,
  cachedFactoryOrder,
  cachedFactoryProducts,
  cachedFactorySettings,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
import { catalogEnabled, getDataSource } from "@/lib/catalog/dataSource";
import { catalogPublicOrigin } from "@/lib/catalog/public-origin";
import { CatalogDataProvider } from "./CatalogDataProvider";
import "./catalog.css";

export default async function CatalogLayout({ children }: { children: React.ReactNode }) {
  if (!catalogEnabled()) notFound();
  const [user, products, rawSettings, taxonomy, order, analytics] = await Promise.all([
    requireUser(),
    cachedFactoryProducts("all"),
    cachedFactorySettings(),
    cachedTaxonomySettings(),
    cachedFactoryOrder(),
    cachedAnalyticsSettings(),
  ]);

  return (
    <div className="catalog-workspace">
      <CatalogDataProvider
        userId={user.id}
        publicOrigin={catalogPublicOrigin()}
        directTemplateUpload={getDataSource() === "unified"}
        initialCore={{ products, rawSettings, taxonomy, order, analytics }}
      >
        {children}
      </CatalogDataProvider>
    </div>
  );
}
