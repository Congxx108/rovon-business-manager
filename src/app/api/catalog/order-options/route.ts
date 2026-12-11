import { catalogSalesOptions } from "@/lib/catalog/sales-selection-server";
import { authErrorResponse } from "@/lib/catalog/auth";

export async function GET() {
  try {
    return Response.json({ options: await catalogSalesOptions() }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
