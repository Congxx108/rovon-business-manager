import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { authorizeCatalogUser } from "@/lib/catalog/auth";
import { catalogEnabled, getDataSource } from "@/lib/catalog/dataSource";
import CatalogWorkspace from "./CatalogWorkspace";
import SessionRecovery from "./SessionRecovery";
import "./catalog.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ROVON 产品手册工作台" };

export default async function CatalogPage() {
  if (!catalogEnabled()) notFound();
  const user = await requireUser();

  try {
    await authorizeCatalogUser(user);
  } catch (error) {
    const message = error instanceof Error ? error.message : "暂时无法连接产品手册。";
    return (
      <main className="catalog-workspace p-6">
        <h1 className="text-xl font-semibold">产品手册工作台</h1>
        <p className="my-4" role="alert">{message}</p>
        <Link className="f-button" href="/dashboard">返回经营管理</Link>
      </main>
    );
  }

  return (
    <div className="catalog-workspace">
      <CatalogWorkspace userId={user.id} directTemplateUpload={getDataSource() === "unified"} />
      <SessionRecovery userId={user.id} email={user.email ?? ""} />
    </div>
  );
}
