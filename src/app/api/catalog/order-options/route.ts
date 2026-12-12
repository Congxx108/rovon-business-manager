import { catalogSalesCurrencies, catalogSalesOptions } from "@/lib/catalog/sales-selection-server";
import { authErrorResponse } from "@/lib/catalog/auth";

export async function GET() {
  try {
    const [options, currencies] = await Promise.all([
      catalogSalesOptions(),
      catalogSalesCurrencies().catch(() => []),
    ]);
    return Response.json({ options, currencies }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
