import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { CatalogNavigationProvider } from "@/components/catalog-navigation";
import { requireUser } from "@/lib/auth";
import { authorizeCatalogUser } from "@/lib/catalog/auth";
import { catalogEnabled, getDataSource } from "@/lib/catalog/dataSource";
import { catalogModule } from "@/lib/catalog/navigation";
import { catalogPublicOrigin } from "@/lib/catalog/public-origin";
import { getCustomerById } from "@/lib/data";
import { isItemId } from "@/lib/catalog/sales-selection";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { availableFactoryFonts } from "@/lib/catalog/factoryFonts";
import { readAnalyticsSettings } from "@/lib/catalog/factoryAnalyticsRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { readFactoryOrder } from "@/lib/catalog/factoryOrderRepository";
import { listCatalogPresets } from "@/lib/catalog/catalogPresetRepository";
import { listCatalogShares, listPresetPublications } from "@/lib/catalog/catalogShareRepository";
import CatalogWorkspace from "./CatalogWorkspace";
import SessionRecovery from "./SessionRecovery";
import "./catalog.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ROVON 产品手册工作台" };

export default async function CatalogPage({ searchParams }: PageProps<"/catalog">) {
  if (!catalogEnabled()) notFound();
  const user = await requireUser();

  try {
    await authorizeCatalogUser(user);
  } catch (error) {
    const message = error instanceof Error ? error.message : "暂时无法连接产品手册。";
    return (
      <AppShell catalogAccess={false}>
        <div className="catalog-workspace">
          <h1 className="text-xl font-semibold">产品手册</h1>
          <p className="my-4" role="alert">{message}</p>
          <Link className="f-button" href="/dashboard">返回经营管理</Link>
        </div>
      </AppShell>
    );
  }

  const query = await searchParams;
  const customerId = typeof query.customer === "string" ? query.customer : "";
  const [customerRes, products, rawSettings, fonts, analytics, taxonomy, order, presets, shares, publications] = await Promise.all([
    customerId && isItemId(customerId) ? getCustomerById(customerId) : Promise.resolve({ data: null }),
    readFactoryProducts().catch(() => null),
    readFactorySettings().catch(() => null),
    availableFactoryFonts().catch(() => null),
    readAnalyticsSettings().catch(() => null),
    readTaxonomySettings().catch(() => null),
    readFactoryOrder().catch(() => null),
    listCatalogPresets().catch(() => []),
    listCatalogShares().catch(() => []),
    listPresetPublications().catch(() => []),
  ]);
  const customer = customerRes.data;
  const publicationByPreset = new Map(publications.map((pub: { publishedPresetId?: string }) => [pub.publishedPresetId, pub]));
  const presetsWithPublication = presets.map((preset: { id: string }) => ({
    ...preset,
    publication: publicationByPreset.get(preset.id) || null,
  }));
  const initialData = products && rawSettings && fonts && analytics && taxonomy && order
    ? {
        products,
        rawSettings,
        fonts,
        analytics,
        taxonomy,
        order,
        presets: presetsWithPublication,
        shares,
      }
    : null;
  return (
    <CatalogNavigationProvider initialModule={catalogModule(query.module)}>
      <AppShell catalogAccess>
        <div className="catalog-workspace">
          <CatalogWorkspace
            userId={user.id}
            directTemplateUpload={getDataSource() === "unified"}
            publicOrigin={catalogPublicOrigin()}
            shareCustomer={customer ? { id: customer.id, name: customer.name, contact: customer.contact } : null}
            initialData={initialData}
          />
          <SessionRecovery userId={user.id} email={user.email ?? ""} />
        </div>
      </AppShell>
    </CatalogNavigationProvider>
  );
}
