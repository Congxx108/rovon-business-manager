import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { CatalogNavigationProvider } from "@/components/catalog-navigation";
import { requireUser } from "@/lib/auth";
import { authorizeCatalogUser } from "@/lib/catalog/auth";
import { catalogEnabled, getDataSource } from "@/lib/catalog/dataSource";
import { catalogModule } from "@/lib/catalog/navigation";
import { getCustomerById } from "@/lib/data";
import { isItemId } from "@/lib/catalog/sales-selection";
import CatalogWorkspace from "./CatalogWorkspace";
import SessionRecovery from "./SessionRecovery";
import "./catalog.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ROVON 产品手册工作台" };

function catalogPublicOrigin() {
  try {
    const url = new URL(process.env.CATALOG_PUBLIC_ORIGIN || "");
    if (url.protocol === "https:" && url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash) {
      return url.origin;
    }
  } catch {
    return "";
  }
  return "";
}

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
  const { data: customer } = customerId && isItemId(customerId) ? await getCustomerById(customerId) : { data: null };
  return (
    <CatalogNavigationProvider initialModule={catalogModule(query.module)}>
      <AppShell catalogAccess>
        <div className="catalog-workspace">
          <CatalogWorkspace userId={user.id} directTemplateUpload={getDataSource() === "unified"} publicOrigin={catalogPublicOrigin()}
            shareCustomer={customer ? { id: customer.id, name: customer.name, contact: customer.contact } : null} />
          <SessionRecovery userId={user.id} email={user.email ?? ""} />
        </div>
      </AppShell>
    </CatalogNavigationProvider>
  );
}
