import { readTemplateImages, uploadTemplateImage } from "@/lib/catalog/templateRepository";
import { authErrorResponse, requireAuthorizedUser } from "@/lib/catalog/auth";
import { normalizeCatalogKey } from "@/lib/catalog/settingsRepository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  try {
    await requireAuthorizedUser(request);
    const templateImages = await readTemplateImages(getCatalogKeyFromRequest(request));
    return Response.json(templateImages);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }

  try {
    const formData = await request.formData();
    const slot = String(formData.get("slot") || "");
    const image = formData.get("image");
    const catalogKey = normalizeCatalogKey(formData.get("catalogKey"));
    const result = await uploadTemplateImage(slot, image, catalogKey);
    return Response.json(result);
  } catch (error) {
    const isTooLarge = /too large|entity too large|body exceeded/i.test(error.message || "");
    return Response.json(
      { error: error.message || "模板上传失败。" },
      { status: error.status || (isTooLarge ? 413 : 400) }
    );
  }
}

function getCatalogKeyFromRequest(request) {
  const url = new URL(request.url);
  return normalizeCatalogKey(url.searchParams.get("catalogKey"));
}
