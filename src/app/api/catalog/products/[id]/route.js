import { deleteProduct } from "@/lib/catalog/productsRepository";
import { authErrorResponse, requireAuthorizedUser } from "@/lib/catalog/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(request, context) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }

  const { id } = await context.params;
  const url = new URL(request.url);
  const productId = decodeURIComponent(id);
  const catalogKey = url.searchParams.get("catalogKey") || "";
  let deleted;
  try { deleted = await deleteProduct(productId, catalogKey); } catch (error) { return Response.json({ error: error.message }, { status: error.status || 400 }); }

  if (!deleted) {
    return Response.json({ error: "产品不存在或不属于当前类目。" }, { status: 404 });
  }

  return Response.json({ ok: true });
}
