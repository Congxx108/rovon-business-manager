import type { Metadata } from "next";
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
  const query = await searchParams;
  const customerId = typeof query.customer === "string" ? query.customer : "";
  const customerRes = customerId && isItemId(customerId) ? await getCustomerById(customerId) : { data: null };
  const customer = customerRes.data;

  return (
    <CatalogSharesClient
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
    />
  );
}
