import { redirect } from "next/navigation";
import { catalogHref, catalogModule } from "@/lib/catalog/navigation";

export const dynamic = "force-dynamic";

export default async function CatalogIndexRedirect({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; customer?: string }>;
}) {
  const query = await searchParams;
  const target = catalogHref(catalogModule(query.module));
  if (target === "/catalog/shares" && typeof query.customer === "string" && query.customer) {
    redirect(`${target}?customer=${encodeURIComponent(query.customer)}`);
  }
  redirect(target);
}
