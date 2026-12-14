import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import "./catalog.css";

export default async function CatalogLayout({ children }: { children: React.ReactNode }) {
  if (!catalogEnabled()) notFound();
  await requireUser();
  return <div className="catalog-workspace">{children}</div>;
}
