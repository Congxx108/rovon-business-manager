import { pickerData } from "@/lib/catalog/sales-selection-server";
import { authErrorResponse } from "@/lib/catalog/auth";

export async function GET() {
  try {
    return Response.json(await pickerData(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
